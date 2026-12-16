import { Review } from '../Review'
import { CqAnalysis } from './CqAnalysis'
import { useEffect, useMemo, useRef, useState } from 'react'
import { computeNiceTicks } from '../niceTicks'
import { derivative, label, mainPeak, replicateSummary, type Point, type Run, type Trace } from './model'
import { readRdml } from './rdml'
import { readTables } from './tables'
import './qpcr.css'

const fmt = (v: number | undefined, digits = 3) => (v === undefined ? '—' : v.toFixed(digits))
const distinct = (values: string[]) => [...new Set(values)]

function Plot({
  curves,
  selected,
  onSelect,
  thermal = false,
}: {
  curves: Point[][]
  selected: number
  onSelect: (index: number) => void
  thermal?: boolean
}) {
  const [x, y] = useMemo(() => {
    let xMin = Infinity,
      xMax = -Infinity,
      yMin = Infinity,
      yMax = -Infinity
    for (const curve of curves)
      for (const [a, b] of curve) {
        xMin = Math.min(xMin, a)
        xMax = Math.max(xMax, a)
        yMin = Math.min(yMin, b)
        yMax = Math.max(yMax, b)
      }
    return [
      computeNiceTicks(xMin, xMax, { targetCount: 6, minStep: thermal ? 0 : 1, padRatio: 0 }),
      computeNiceTicks(yMin, yMax, { padRatio: 0 }),
    ]
  }, [curves, thermal])
  if (!curves.some((c) => c.length))
    return <div className="qp-empty">来源未包含{thermal ? '熔解' : '扩增'}曲线</div>
  const px = (v: number) => 60 + (415 * (v - x.domain[0])) / (x.domain[1] - x.domain[0])
  const py = (v: number) => 226 - (201 * (v - y.domain[0])) / (y.domain[1] - y.domain[0])
  const active = curves[selected]
  const peak = thermal && active ? mainPeak(active) : undefined
  const line = (curve: Point[], i: number) => {
    if (!curve.length) return null
    const color = i === selected ? 'var(--accent)' : 'var(--curve)'
    if (curve.length === 1)
      return (
        <circle
          key={i}
          cx={px(curve[0][0])}
          cy={py(curve[0][1])}
          r={3}
          fill={color}
          onClick={() => onSelect(i)}
        />
      )
    return (
      <polyline
        key={i}
        points={curve.map(([a, b]) => px(a) + ',' + py(b)).join(' ')}
        fill="none"
        stroke={color}
        strokeWidth={i === selected ? 2.5 : 1.5}
        opacity={i === selected ? 1 : 0.36}
        onClick={() => onSelect(i)}
      />
    )
  }
  return (
    <svg
      className="qp-plot"
      role="img"
      aria-label={thermal ? '熔解负导数' : '扩增曲线'}
      viewBox="0 0 500 275"
    >
      <text x={10} y={14}>
        {thermal ? '−dRFU/dT' : 'RFU'}
      </text>
      {y.ticks.map((v, i) => (
        <g key={i}>
          <line x1={60} x2={475} y1={py(v)} y2={py(v)} stroke="currentColor" opacity=".13" />
          <text x={52} y={py(v) + 4} textAnchor="end">
            {y.labels[i]}
          </text>
        </g>
      ))}
      {x.ticks.map((v, i) => (
        <text key={i} x={px(v)} y={245} textAnchor="middle">
          {x.labels[i]}
        </text>
      ))}
      <text x={267} y={267} textAnchor="middle">
        {thermal ? '温度 (°C)' : '循环'}
      </text>
      {curves.map((curve, i) => i !== selected && line(curve, i))}
      {active && line(active, selected)}
      {peak !== undefined && (
        <line x1={px(peak)} x2={px(peak)} y1={25} y2={226} stroke="var(--point)" strokeDasharray="4 4" />
      )}
      {!active?.length && (
        <text x={270} y={15} textAnchor="middle">
          此孔无曲线
        </text>
      )}
    </svg>
  )
}

function Plate({
  series,
  rows,
  columns,
  active,
  choose,
  range,
}: {
  series: Trace[]
  rows: number
  columns: number
  active: Trace
  choose: (trace: Trace) => void
  range?: { min: number; max: number }
}) {
  const positions = new Map(series.map((t) => [t.well, t]))
  return (
    <div className="qp-plate" style={{ gridTemplateColumns: '18px repeat(' + columns + ',minmax(0,1fr))' }}>
      <span />
      {Array.from({ length: columns }, (_, i) => (
        <span key={i}>{i + 1}</span>
      ))}
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="qp-row">
          <span>{String.fromCharCode(65 + r)}</span>
          {Array.from({ length: columns }, (_, c) => {
            const well = label(r, c),
              t = positions.get(well)
            const intensity =
              range && t?.cq !== undefined && !t.excluded
                ? (100 * (t.cq - range.min)) / (range.max - range.min)
                : undefined
            return (
              <button
                key={well}
                aria-label={well}
                style={
                  intensity === undefined
                    ? undefined
                    : { background: 'color-mix(in srgb, var(--cq-high) ' + intensity + '%, var(--cq-low))' }
                }
                disabled={!t}
                aria-pressed={t === active}
                className={t?.excluded ? 'qp-excluded' : t?.cq !== undefined ? 'qp-reported' : ''}
                title={
                  t
                    ? well +
                      ' · ' +
                      (t.sample || '未标注') +
                      ' · Cq ' +
                      fmt(t.cq) +
                      (t.excluded ? ' · 已排除' : '')
                    : well + ' · 无记录'
                }
                onClick={() => t && choose(t)}
              />
            )
          })}
        </div>
      ))}
    </div>
  )
}

function Results({ data }: { data: Run }) {
  const [channel, setChannel] = useState(data.traces[0].channel)
  const [targetIndex, setTargetIndex] = useState(-1)
  const [well, setWell] = useState(
    (data.traces.find((t) => t.cq !== undefined && !t.excluded) ?? data.traces[0]).well,
  )
  const [search, setSearch] = useState('')
  const [heatmap, setHeatmap] = useState(false)
  const table = useRef<HTMLDivElement>(null)
  const channels = distinct(data.traces.map((t) => t.channel))
  const records = useMemo(() => data.traces.filter((t) => t.channel === channel), [data, channel])
  const targets = distinct(records.map((t) => t.target))
  const canCombine = targets.length > 1 && distinct(records.map((t) => t.well)).length === records.length
  const scope = canCombine ? targetIndex : Math.max(0, targetIndex)
  const target = targets[scope]
  const series = useMemo(
    () => (target === undefined ? records : records.filter((t) => t.target === target)),
    [records, target],
  )
  const hasTm = series.some((t) => t.tm !== undefined)
  const readings = series.flatMap((t) => (!t.excluded && t.cq !== undefined ? [t.cq] : []))
  const min = Math.min(...readings),
    max = Math.max(...readings)
  const range = heatmap && max > min ? { min, max } : undefined
  const active = series.find((t) => t.well === well) ?? series[0]
  const index = series.indexOf(active)
  const amps = useMemo(() => series.map((t) => t.amp), [series])
  const melting = useMemo(() => series.map((t) => derivative(t.melt)), [series])
  const peaks = useMemo(() => melting.map(mainPeak), [melting])
  const summaries = useMemo(() => replicateSummary(series), [series])
  const summary = summaries.get(active)
  const { mean, sd } = summary ?? {}
  const filtered = series.filter((t) =>
    (t.well + ' ' + t.sample).toLowerCase().includes(search.trim().toLowerCase()),
  )
  function choose(t: Trace) {
    setSearch('')
    setWell(t.well)
    requestAnimationFrame(() => {
      const area = table.current
      const row = area?.querySelector<HTMLTableRowElement>('tr[aria-selected=true]')
      if (!area || !row) return
      const y = row.getBoundingClientRect().top - area.getBoundingClientRect().top
      if (y < 38 || y + row.offsetHeight > area.clientHeight) area.scrollTop += y - area.clientHeight / 2
    })
  }
  const fromPlot = (i: number) => choose(series[i])
  function locateTrace(t: Trace) {
    if (!series.includes(t)) {
      const names = distinct(
        data.traces.filter((record) => record.channel === t.channel).map((record) => record.target),
      )
      setChannel(t.channel)
      setTargetIndex(names.indexOf(t.target))
    }
    choose(t)
  }
  const thermal = melting.some((c) => c.length)
  return (
    <>
      <Review
        title="逐孔复核"
        analyses={[
          { title: 'Cq 汇总', panel: <CqAnalysis data={data} active={active} choose={locateTrace} /> },
          {
            title: 'Cq 差值',
            panel: <CqAnalysis data={data} active={active} choose={locateTrace} compare />,
          },
        ]}
        read={() => ({
          scope: [data.name, channel, target === undefined ? '全部靶标' : target || '未标注靶标']
            .filter(Boolean)
            .join(' · '),
          columns: [
            '孔位',
            '样品',
            '通道',
            '靶标',
            '读数状态',
            '来源 Cq',
            '有效孔数',
            '组均值',
            '组 SD',
            '来源 Tm (°C)',
          ],
          rows: series.map((t) => {
            const group = summaries.get(t)
            return {
              cells: [
                t.well,
                t.sample,
                t.channel,
                t.target,
                [t.cq === undefined ? '无 Cq' : '有 Cq', t.excluded ? '已排除' : '']
                  .filter(Boolean)
                  .join(' · '),
                t.cq,
                group?.n,
                group?.mean,
                group?.sd,
                t.tm,
              ],
              current: t === active,
              locate: () => choose(t),
            }
          }),
        })}
      />
      <div className="tools qp-controls">
        <label>
          通道{' '}
          <select
            value={channel}
            onChange={(e) => {
              const ch = e.target.value
              setChannel(ch)
              setTargetIndex(-1)
              setSearch('')
            }}
          >
            {channels.map((ch) => (
              <option key={ch} value={ch}>
                {ch || '未标注'}
              </option>
            ))}
          </select>
        </label>
        <label>
          靶标{' '}
          <select
            value={scope}
            onChange={(e) => {
              setTargetIndex(Number(e.target.value))
              setSearch('')
            }}
          >
            {canCombine && <option value={-1}>全部靶标</option>}
            {targets.map((t, i) => (
              <option key={t} value={i}>
                {t || '未标注'}
              </option>
            ))}
          </select>
        </label>
        <span>
          {series.length} 孔 · {readings.length} 孔有 Cq
        </span>
      </div>
      <div className="qp-content">
        <section className="panel">
          <header>
            扩增曲线{thermal ? '与熔解峰' : ''}
            <span>
              {active.well} · {active.sample || '未标注样品'}
            </span>
          </header>
          <div className={'qp-charts' + (thermal ? ' qp-dual' : '')}>
            <Plot curves={amps} selected={index} onSelect={fromPlot} />
            {thermal && <Plot curves={melting} selected={index} onSelect={fromPlot} thermal />}
          </div>
          <div className="qp-values">
            <span>
              来源 Cq <strong>{fmt(active.cq)}</strong>
            </span>
            {active.tm !== undefined && (
              <span>
                来源 Tm <strong>{fmt(active.tm, 2)} °C</strong>
              </span>
            )}
            {thermal && (
              <span>
                导数主峰 <strong>{fmt(peaks[index], 2)} °C</strong>
              </span>
            )}
            {active.excluded && <span>来源已排除</span>}
            {(summary?.n ?? 0) > 1 && (
              <span>
                同名样品 {summary?.n ?? 0} 孔 · Cq 均值 <strong>{fmt(mean)}</strong> · SD{' '}
                <strong>{fmt(sd)}</strong>
              </span>
            )}
          </div>
        </section>
        <section className="panel">
          <header>
            {data.columns === 12 ? '96' : '384'} 孔板<span>{active.well}</span>
            {max > min && (
              <button
                className="qp-heatmap"
                aria-pressed={heatmap}
                onClick={() => setHeatmap(!heatmap)}
                title="使用当前显示范围内未排除的 Cq 最小值和最大值着色"
              >
                Cq 色阶
              </button>
            )}
          </header>
          <div className="qp-board">
            <Plate
              columns={data.columns}
              rows={data.columns === 12 ? 8 : 16}
              series={series}
              active={active}
              choose={choose}
              range={range}
            />
          </div>
          <div className="qp-legend">
            {range ? (
              <b className="qp-range">
                Cq {Number(min.toPrecision(4))}
                <i />
                {Number(max.toPrecision(4))}
              </b>
            ) : (
              <span>有 Cq</span>
            )}
            <span>未报告</span>
            <span>已排除</span>
          </div>
        </section>
      </div>
      <section className="panel qp-results">
        <header>
          逐孔结果
          <input
            type="search"
            aria-label="查找孔号或样品"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="查找孔号或样品"
          />
        </header>
        <div ref={table} className="scroll qp-scroll">
          <table>
            <thead>
              <tr>
                <th>孔位</th>
                <th>样品</th>
                <th>通道</th>
                <th>靶标</th>
                <th>来源 Cq</th>
                {hasTm && <th>来源 Tm (°C)</th>}
                {thermal && <th>导数主峰 (°C)</th>}
                <th>扩增点数</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((t) => (
                <tr key={t.well} aria-selected={active === t} onClick={() => setWell(t.well)}>
                  <td>
                    <button onClick={() => setWell(t.well)}>{t.well}</button>
                  </td>
                  <td>
                    {t.sample || '—'}
                    {t.excluded ? ' · 已排除' : ''}
                  </td>
                  <td>{t.channel || '—'}</td>
                  <td>{t.target || '—'}</td>
                  <td title={t.cq?.toString()}>{fmt(t.cq)}</td>
                  {hasTm && <td>{fmt(t.tm, 2)}</td>}
                  {thermal && <td>{fmt(peaks[series.indexOf(t)], 2)}</td>}
                  <td>{t.amp.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!filtered.length && <p>没有匹配的孔位或样品。</p>}
        </div>
      </section>
    </>
  )
}

export default function Qpcr({ files }: { files: File[] }) {
  const [runs, setRuns] = useState<Run[]>([])
  const [selected, setSelected] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    let alive = true
    const reading =
      files.length === 1 && /\.(rdml|rdm|lc96p|xml)$/i.test(files[0].name)
        ? readRdml(files[0])
        : readTables(files)
    reading.then(
      (data) => {
        if (alive) setRuns(data)
      },
      (e) => {
        if (alive) setError(String(e.message || e))
      },
    )
    return () => {
      alive = false
    }
  }, [files])
  if (error)
    return (
      <p role="alert" className="warning">
        {error}
      </p>
    )
  if (!runs.length) return <p role="status">正在读取孔板和曲线…</p>
  return (
    <div className="qp-work">
      {runs.length > 1 && (
        <label className="qp-run">
          运行{' '}
          <select value={selected} onChange={(e) => setSelected(Number(e.target.value))}>
            {runs.map((r, i) => (
              <option key={i} value={i}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <Results key={selected} data={runs[selected]} />
    </div>
  )
}
