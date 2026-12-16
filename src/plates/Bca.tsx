import { Review } from '../Review'
import { useState } from 'react'
import { computeNiceTicks } from '../niceTicks'
import { loadBca } from './bca-model'
import { fitBca } from './bca-stats'
import { PlateSummary, SampleQuantities, StandardCheck } from './BcaAnalysis'
import { Plate, fmt, useSource } from './shared'

function Curve({
  fit,
  selected,
  pick,
}: {
  fit: NonNullable<ReturnType<typeof fitBca>>
  selected: string
  pick: (id: string) => void
}) {
  const { min, max, points, predict } = fit
  const a = computeNiceTicks(min, max, { targetCount: 6 })
  const b = computeNiceTicks(Math.min(0, predict(min)), Math.max(predict(max), ...points.map((p) => p.y)))
  const x = (n: number) => 69 + (486 * (n - a.domain[0])) / (a.domain[1] - a.domain[0])
  const y = (n: number) => 249 - (218 * (n - b.domain[0])) / (b.domain[1] - b.domain[0])
  return (
    <svg className="pa-curve" viewBox="0 0 590 300" aria-label="标准孔扣空白吸光度与浓度的反算拟合">
      <text x="15" y="18">
        浓度 (µg/mL)
      </text>
      {b.ticks.map((t, i) => (
        <g key={t}>
          <line x1={69} y1={y(t)} x2={555} y2={y(t)} stroke="currentColor" opacity=".12" />
          <text textAnchor="end" x={60} y={y(t) + 4}>
            {b.labels[i]}
          </text>
        </g>
      ))}
      {a.ticks.map((t, i) => (
        <text key={t} textAnchor="middle" x={x(t)} y={268}>
          {a.labels[i]}
        </text>
      ))}
      <text textAnchor="middle" x="310" y="292">
        吸光度 − 空白均值
      </text>
      <line
        x1={x(min)}
        x2={x(max)}
        y1={y(predict(min))}
        y2={y(predict(max))}
        stroke="var(--accent)"
        strokeWidth="2"
      />
      {points.map((p) => (
        <circle
          key={p.id}
          cx={x(p.x)}
          cy={y(p.y)}
          r={selected === p.id ? 6 : 4}
          onClick={() => pick(p.id)}
          fill={selected === p.id ? 'var(--point)' : 'var(--accent)'}
          stroke="var(--panel)"
          strokeWidth=".8"
        >
          <title>
            {p.id} · {fmt(p.x)} → {p.y} µg/mL
          </title>
        </circle>
      ))}
    </svg>
  )
}

export default function Bca({ files }: { files: File[] }) {
  const { data, error } = useSource(files, loadBca)
  const [page, change] = useState(0)
  const [selected, pick] = useState('')
  if (!data) return <p role={error ? 'alert' : 'status'}>{error || '正在读取孔板…'}</p>
  const plate = data[page]
  const wells = [...plate.wells.values()]
  const fit = fitBca(wells)
  const current = plate.wells.get(selected) ?? wells.find((w) => w.role === 'sample') ?? wells[0]
  const focus = fit?.samples.find((s) => s.ids.includes(current.id))
  const selection = { plate, current: current.id, pick }
  const analyses = []
  if (fit) {
    if (fit.readings.length)
      analyses.push({ title: '样品定量', panel: <SampleQuantities {...selection} fit={fit} /> })
    analyses.push({ title: '标准回算', panel: <StandardCheck {...selection} fit={fit} /> })
  }
  analyses.push({ title: '孔板统计', panel: <PlateSummary key={page} {...selection} /> })
  const labels = new Map(wells.map((w) => [w.id, [w.name, fmt(w.od)].filter(Boolean).join(' · ')]))
  return (
    <div className="work-grid pa-grid">
      <Review
        analyses={analyses}
        title={fit?.samples.length ? '复孔核对' : '孔位核对'}
        read={() => {
          if (fit?.samples.length)
            return {
              scope: plate.name + ' · 复孔统计 · 按稀释倍数折算',
              columns: ['样品', '孔位', '孔数', '均值 (µg/mL)', 'SD (µg/mL)', 'CV (%)', '范围', '逐孔吸光度'],
              rows: fit.samples.map((s) => ({
                cells: [
                  s.name,
                  s.ids.join(' / '),
                  s.ids.length,
                  s.avg,
                  s.sd,
                  s.cv,
                  s.extrapolated ? '含外推值' : '标准区间',
                  s.ids.map((id) => id + ' ' + plate.wells.get(id)!.od).join(' / '),
                ],
                current: s === focus,
                locate: () => pick(s.ids[0]),
              })),
            }
          return {
            scope: '各通道吸光度 · 按孔位对齐',
            columns: ['孔位', ...data.map((p) => p.name)],
            rows: [...new Set(data.flatMap((p) => [...p.wells.keys()]))].sort().map((id) => ({
              cells: [id, ...data.map((p) => p.wells.get(id)?.od)],
              current: current.id === id,
              locate: () => {
                if (!plate.wells.has(id)) change(data.findIndex((p) => p.wells.has(id)))
                pick(id)
              },
            })),
          }
        }}
      />
      <section className="panel">
        <header>
          <strong>{fit ? '标准曲线' : '逐孔吸光度'}</strong>
          <select
            aria-label="读数通道"
            value={page}
            onChange={(e) => {
              change(Number(e.target.value))
              pick('')
            }}
          >
            {data.map((p, i) => (
              <option key={i} value={i}>
                {p.name}
              </option>
            ))}
          </select>
        </header>
        {fit ? (
          <>
            <div className="pa-line">
              <b>线性反算</b> C = {fmt(fit.slope, 2)} × ΔA {fit.offset < 0 ? '−' : '+'}{' '}
              {fmt(Math.abs(fit.offset), 2)}
              <b>R² {fmt(fit.r2, 5)}</b>
              <span>空白 {fmt(fit.blank, 4)}</span>
            </div>
            <Curve fit={fit} selected={current.id} pick={pick} />
          </>
        ) : (
          <>
            <p className="pa-line">
              {plate.wavelength !== 562
                ? '当前通道仅展示读数。'
                : files.length === 1
                  ? '同时打开配套布局 CSV，可查看标准曲线及复孔结果。'
                  : '缺少空白或有效标准梯度，无法拟合。'}
            </p>
            <div className="scroll pa-table">
              <table>
                <thead>
                  <tr>
                    <th>孔位</th>
                    <th>样本</th>
                    <th>吸光度</th>
                  </tr>
                </thead>
                <tbody>
                  {wells.map((w) => (
                    <tr key={w.id} aria-selected={w === current} onClick={() => pick(w.id)}>
                      <td>{w.id}</td>
                      <td>{w.name || '—'}</td>
                      <td>{w.od}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
      <section className="panel">
        <header>
          <strong>孔板定位</strong>
          <span>{wells.length} 孔有读数</span>
        </header>
        <Plate labels={labels} selected={current.id} group={focus?.ids} onPick={pick} />
        <div className="pa-line">
          <b>{current.id}</b>
          {current.name} · 吸光度 {current.od}
          {current.standard != null && <span>标准品 {current.standard} µg/mL</span>}
          {current.dilution && <span>稀释 {fmt(current.dilution, 2)} 倍</span>}
        </div>
        {focus && (
          <div className="pa-line">
            {focus.ids.map((id) => (
              <button key={id} aria-pressed={id === current.id} onClick={() => pick(id)}>
                {id} · {fmt(plate.wells.get(id)?.od)}
              </button>
            ))}
          </div>
        )}
      </section>
      {fit && (
        <section className="panel pa-full">
          <header>
            <strong>复孔分析</strong>
            <span>按最终稀释倍数折算原液浓度</span>
          </header>
          <div className="scroll pa-table">
            <table>
              <thead>
                <tr>
                  {['样本', '孔位', '复孔数', '均值 (µg/mL)', 'SD (µg/mL)', 'CV', '范围'].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {fit.samples.map((s) => (
                  <tr key={s.name} aria-selected={s === focus} onClick={() => pick(s.ids[0])}>
                    <td>
                      <button onClick={() => pick(s.ids[0])}>{s.name}</button>
                    </td>
                    <td>{s.ids.join(' · ')}</td>
                    <td>{s.ids.length}</td>
                    <td>{fmt(s.avg)}</td>
                    <td>{fmt(s.sd)}</td>
                    <td>{s.cv == null ? '—' : fmt(s.cv, 2) + '%'}</td>
                    <td>{s.extrapolated ? '含外推值' : '标准区间'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
