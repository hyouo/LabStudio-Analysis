import { Review } from '../Review'
import { useEffect, useMemo, useRef, useState } from 'react'
import { loadDpcr, type Partition, type PartitionWell } from './dpcr-model'
import { computeNiceTicks } from '../niceTicks'
import { Plate, useSource } from './shared'
import { Amplitudes, PositiveRatios } from './DpcrAnalysis'

const count = (n: number) => n.toLocaleString('en-US')
const color: Record<string, string> = {
  阳性: '#b95a21',
  阴性: '#217e9e',
  已排除: '#92a0aa',
  '1': '#32958c',
  '2': '#2c6bcb',
  '3': '#bc651c',
  '4': '#8b66c2',
}

function Plot({
  well,
  index,
  pick,
  dual,
  channel,
}: {
  well: PartitionWell
  index: number
  pick: (index: number) => void
  dual: boolean
  channel: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const chart = useMemo(() => {
    let left = Infinity,
      right = -Infinity,
      bottom = Infinity,
      top = -Infinity
    const points = well.rows.flatMap((p, i) => {
      const x = dual ? p.b : i + 1,
        y = dual || channel === 1 ? p.a : p.b
      if (x === null || y === null) return []
      left = Math.min(left, x)
      right = Math.max(right, x)
      bottom = Math.min(bottom, y)
      top = Math.max(top, y)
      return [{ x, y, i, group: p.call || p.cluster }]
    })
    const ax = computeNiceTicks(left, right, {
      targetCount: 6,
      minStep: dual ? undefined : 1,
      clampMinZero: left >= 0,
    })
    const ay = computeNiceTicks(bottom, top, { clampMinZero: bottom >= 0 })
    const sx = (x: number) => 64 + (550 * (x - ax.domain[0])) / (ax.domain[1] - ax.domain[0])
    const sy = (y: number) => 292 - (255 * (y - ay.domain[0])) / (ay.domain[1] - ay.domain[0])
    return { ax, ay, sx, sy, points: points.map((p) => ({ ...p, x: sx(p.x), y: sy(p.y) })) }
  }, [well, dual, channel])
  const { points, ax, ay, sx, sy } = chart
  useEffect(() => {
    const context = ref.current!.getContext('2d')!
    context.setTransform(2, 0, 0, 2, 0, 0)
    context.clearRect(0, 0, 650, 350)
    context.globalAlpha = 0.62
    for (const p of points) {
      context.fillStyle = color[p.group] || '#5274a8'
      context.fillRect(p.x - 1, p.y - 1, 2, 2)
    }
  }, [points])
  const active = points.find((p) => p.i === index)
  return (
    <>
      <div className="pa-plot">
        <canvas
          width="1300"
          height="700"
          ref={ref}
          aria-label="分区振幅散点图"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            const x = ((e.clientX - r.left) * 650) / r.width,
              y = ((e.clientY - r.top) * 350) / r.height
            let best = 16 * 16,
              id = -1
            for (const p of points) {
              const d = (x - p.x) ** 2 + (y - p.y) ** 2
              if (d < best) {
                best = d
                id = p.i
              }
            }
            if (id >= 0) pick(id)
          }}
        />
        <svg viewBox="0 0 650 350" aria-hidden="true">
          <text x="14" y="21">
            通道 {dual ? 1 : channel} 振幅
          </text>
          {ay.ticks.map((n, i) => (
            <g key={n}>
              <line x1="64" y1={sy(n)} x2="614" y2={sy(n)} opacity=".1" stroke="currentColor" />
              <text x="55" y={sy(n) + 4} textAnchor="end">
                {ay.labels[i]}
              </text>
            </g>
          ))}
          {ax.ticks.map((n, i) => (
            <text key={n} x={sx(n)} y="313" textAnchor="middle">
              {ax.labels[i]}
            </text>
          ))}
          <text x="339" y="340" textAnchor="middle">
            {dual ? '通道 2 振幅' : '采集顺序'}
          </text>
          {active && (
            <circle cx={active.x} cy={active.y} r="6" stroke="#d97706" strokeWidth="2" fill="none" />
          )}
        </svg>
      </div>
      {points.length < well.rows.length && (
        <p className="pa-line">{count(well.rows.length - points.length)} 条记录缺少对应振幅，未绘制。</p>
      )}
    </>
  )
}

const pageSize = 50
function PartitionView({
  well,
  wells,
  open,
  mode,
  setMode,
}: {
  mode: number
  setMode: (next: number) => void
  well: PartitionWell
  wells: PartitionWell[]
  open: (id: string) => void
}) {
  const [index, pick] = useState(0)
  const [search, setSearch] = useState('')
  const labels = new Map(wells.map((w) => [w.id, (w.sample || '') + ' · ' + count(w.rows.length)]))
  const page = Math.floor(index / pageSize),
    last = Math.ceil(well.rows.length / pageSize)
  const group = (p: Partition) => p.call || p.cluster || '未分群'
  const groups = useMemo(() => {
    const totals = new Map<string, number>()
    for (const point of well.rows) totals.set(group(point), (totals.get(group(point)) || 0) + 1)
    return [...totals].sort(([a], [b]) => a.localeCompare(b))
  }, [well])
  const point = well.rows[index]
  const found = search ? well.rows.findIndex((p) => String(p.id) === search.trim()) : -1
  const table = useRef<HTMLDivElement>(null)
  function locate() {
    if (found < 0) return
    pick(found)
    requestAnimationFrame(() =>
      table.current?.querySelector('tr[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }),
    )
  }
  useEffect(() => {
    const viewport = table.current
    const row = viewport?.querySelector<HTMLTableRowElement>('tr[aria-selected=true]')
    if (!viewport || !row) return
    const header = viewport.querySelector('thead')?.offsetHeight ?? 0
    const y = row.getBoundingClientRect().top - viewport.getBoundingClientRect().top
    if (y < header || y + row.offsetHeight > viewport.clientHeight) viewport.scrollTop += y - header
  }, [index])
  return (
    <div className="work-grid pa-grid">
      <section className="panel">
        <header>
          <strong>
            {well.id} · {count(well.rows.length)} 条记录
          </strong>
          <select aria-label="振幅视图" value={mode} onChange={(e) => setMode(Number(e.target.value))}>
            {well.channels.length === 2 && <option value={0}>双通道散点图</option>}
            {well.channels.map((c) => (
              <option value={c} key={c}>
                通道 {c} · 采集顺序
              </option>
            ))}
          </select>
        </header>
        <Plot well={well} index={index} pick={pick} dual={!mode} channel={mode} />
        <div className="pa-line">
          {groups.map(([k, n]) => (
            <span key={k}>
              <i style={{ background: color[k] || '#5274a8' }} />
              {/^\d+$/.test(k) ? 'Cluster ' : ''}
              {k} · {count(n)}
            </span>
          ))}
        </div>
      </section>
      <section className="panel">
        <header>
          孔板定位
          <select value={well.id} aria-label="当前孔位" onChange={(e) => open(e.target.value)}>
            {wells.map((w) => (
              <option key={w.id} value={w.id}>
                {w.id} {w.sample}
              </option>
            ))}
          </select>
        </header>
        {well.id !== '未标注' && <Plate labels={labels} selected={well.id} onPick={open} />}
        {well.reports.size ? (
          [...well.reports].map(([ch, r]) => (
            <div className="pa-report" key={ch}>
              <strong>
                通道 {ch} · {r.target || '来源报告'}
              </strong>
              <span>{r.sample}</span>
              <p>
                阳性 {count(r.positive)}　阴性 {count(r.negative)}
              </p>
              {r.concentration != null && (
                <p title={String(r.concentration)}>
                  来源浓度{' '}
                  {typeof r.concentration === 'number'
                    ? Number(r.concentration.toPrecision(6)) + ' copies/µL'
                    : r.concentration}
                </p>
              )}
            </div>
          ))
        ) : (
          <p className="pa-line">显示来源分群与振幅，未读取到可对应的定量结果。</p>
        )}
      </section>
      <section className="panel pa-full">
        <header>
          <strong>分区明细 · {point.id}</strong>
          <div className="pa-nav">
            <input
              aria-label="记录编号"
              placeholder="记录编号"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') locate()
              }}
            />
            <button disabled={found < 0} onClick={locate}>
              定位
            </button>
            {search && found < 0 && <small>本孔无匹配</small>}
            <button disabled={!page} onClick={() => pick((page - 1) * pageSize)}>
              上一页
            </button>
            {page + 1} / {last}
            <button disabled={page + 1 === last} onClick={() => pick((page + 1) * pageSize)}>
              下一页
            </button>
          </div>
        </header>
        <div className="scroll pa-table" key={page} ref={table}>
          <table>
            <thead>
              <tr>
                {['记录编号', '通道 1 振幅', '通道 2 振幅', '来源分群', '来源判读'].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {well.rows.slice(page * pageSize, (page + 1) * pageSize).map((p, i) => (
                <tr key={i} aria-selected={p === point} onClick={() => pick(page * pageSize + i)}>
                  <td>
                    <button onClick={() => pick(page * pageSize + i)}>{p.id}</button>
                  </td>
                  <td title={String(p.a ?? '')}>{p.a?.toFixed(3) ?? '—'}</td>
                  <td title={String(p.b ?? '')}>{p.b?.toFixed(3) ?? '—'}</td>
                  <td>{p.cluster || '—'}</td>
                  <td>{p.call || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

function ReportView({
  wells,
  well,
  channel,
  choose,
}: {
  wells: PartitionWell[]
  well: PartitionWell
  channel?: number
  choose: (next: { id: string; channel?: number }) => void
}) {
  const labels = new Map(
    wells.map((w) => [
      w.id,
      [...w.reports.values()].map((r) => r.sample || r.target || '来源报告').join(' / '),
    ]),
  )
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scroll.current?.querySelector('tr[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [well, channel])
  return (
    <div className="work-grid pa-grid">
      <section className="panel">
        <header>
          <strong>报告读数</strong>
          <span>{wells.length} 个孔 · 来源浓度单位 copies/µL</span>
        </header>
        <div className="scroll pa-table pa-report-table" ref={scroll}>
          <table>
            <thead>
              <tr>
                {['孔位', '通道', '样品', '靶标', '阳性', '阴性', '浓度', '状态'].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {wells.flatMap((w) =>
                [...w.reports].map(([c, r]) => (
                  <tr
                    key={w.id + c}
                    aria-selected={w === well && (!channel || channel === c)}
                    onClick={() => choose({ id: w.id, channel: c })}
                  >
                    <td>
                      <button aria-label={w.id + ' 通道 ' + c}>{w.id}</button>
                    </td>
                    <td>{c}</td>
                    <td>{r.sample || '—'}</td>
                    <td>{r.target || '—'}</td>
                    <td>{count(r.positive)}</td>
                    <td>{count(r.negative)}</td>
                    <td>{r.concentration ?? '—'}</td>
                    <td>{r.status || '—'}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel">
        <header>
          <strong>孔板定位</strong>
          <span>{well.id}</span>
        </header>
        <Plate labels={labels} selected={well.id} onPick={(id) => choose({ id })} />
        <p className="pa-line">当前仅打开来源报告。可同时选择同板振幅表，核对相应孔位的分区和散点图。</p>
      </section>
    </div>
  )
}

export default function Dpcr({ files }: { files: File[] }) {
  const { data, error } = useSource(files, loadDpcr)
  const [{ id, channel }, choose] = useState<{ id: string; channel?: number }>({ id: '' })
  if (!data) return <p role={error ? 'alert' : 'status'}>{error || '正在读取分区…'}</p>
  const well = data.find((w) => w.id === id) ?? data[0]
  const selection = { wells: data, current: well.id, channel, choose }
  const reportOnly = !well.rows.length
  const analyses = []
  if (data.some((w) => w.reports.size))
    analyses.push({ title: '阳性比例', panel: <PositiveRatios {...selection} /> })
  if (!reportOnly) analyses.push({ title: '振幅分布', panel: <Amplitudes {...selection} /> })
  return (
    <>
      <Review
        title="分区报告"
        analyses={analyses}
        read={() => ({
          scope: data.length + (reportOnly ? ' 个孔 · 仅来源报告' : ' 个孔 · 各通道共用同一孔的分区编号'),
          columns: [
            '孔位',
            '通道',
            '样品',
            '靶标',
            reportOnly ? '接受分区' : '采集分区',
            '阳性',
            '阴性',
            '来源浓度 (copies/µL)',
            '判读来源',
            '报告状态',
          ],
          rows: data.flatMap((w) =>
            w.channels.map((c) => {
              const report = w.reports.get(c)
              return {
                cells: [
                  w.id,
                  c,
                  report?.sample || w.sample,
                  report?.target ?? (c === 1 ? w.target : undefined),
                  reportOnly && report ? report.positive + report.negative : w.rows.length,
                  report?.positive,
                  report?.negative,
                  report?.concentration,
                  report ? '来源文件' : '无对应报告',
                  report?.status,
                ],
                current: w === well && (!channel || channel === c),
                locate: () => choose({ id: w.id, channel: c }),
              }
            }),
          ),
        })}
      />
      {reportOnly ? (
        <ReportView wells={data} well={well} channel={channel} choose={choose} />
      ) : (
        <PartitionView
          key={well.id}
          well={well}
          wells={data}
          mode={channel ?? (well.channels.length === 2 ? 0 : well.channels[0])}
          setMode={(channel) => choose({ id: well.id, channel })}
          open={(id) => choose({ id })}
        />
      )}
    </>
  )
}
