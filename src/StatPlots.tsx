import { describe, type Point, type regression } from './statistics'
import { display } from './review-table'

const short = (v: number) => String(+v.toPrecision(5))
export function Boxes({ stats }: { stats: (ReturnType<typeof describe> & { label: string })[] }) {
  const valid = stats.filter((s) => s.n)
  if (!valid.length) return null
  const low = Math.min(...valid.map((s) => s.min!)),
    high = Math.max(...valid.map((s) => s.max!))
  const pos = (v: number) => (high === low ? 50 : (100 * (v - low)) / (high - low))
  return (
    <div className="box-chart" role="img" aria-label="分布范围与四分位">
      {valid.map((s, i) => (
        <div className="box-row" key={i}>
          <span title={s.label}>{s.label}</span>
          <div
            title={[
              '最小值 ' + display(s.min),
              'Q1 ' + display(s.q1),
              '中位数 ' + display(s.median),
              'Q3 ' + display(s.q3),
              '最大值 ' + display(s.max),
            ].join(' · ')}
          >
            <i style={{ left: pos(s.min!) + '%', width: pos(s.max!) - pos(s.min!) + '%' }} />
            <b style={{ left: pos(s.q1!) + '%', width: pos(s.q3!) - pos(s.q1!) + '%' }} />
            <em style={{ left: pos(s.median!) + '%' }} />
          </div>
          <span>n = {s.n}</span>
        </div>
      ))}
      <div className="box-key">
        <span>{short(low)}</span>两端为最小和最大值，色块为 Q1 至 Q3，竖线为中位数<span>{short(high)}</span>
      </div>
    </div>
  )
}

export function Scatter({
  points,
  fit,
  xLabel,
  yLabel,
}: {
  points: (Point & { index: number })[]
  fit: NonNullable<ReturnType<typeof regression>>
  xLabel: string
  yLabel: string
}) {
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity
  for (const { x, y } of points) {
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x)
    y0 = Math.min(y0, y)
    y1 = Math.max(y1, y)
  }
  const start = fit.predict(x0),
    end = fit.predict(x1)
  y0 = Math.min(y0, start, end)
  y1 = Math.max(y1, start, end)
  const px = (x: number) => 75 + ((x - x0) / (x1 - x0)) * 792
  const py = (y: number) => (y0 === y1 ? 95 : 174 - ((y - y0) / (y1 - y0)) * 158)
  const sample =
    points.length > 1800
      ? Array.from({ length: 1800 }, (_, i) => points[Math.round((i * (points.length - 1)) / 1799)])
      : points
  const ticks = [0, 0.25, 0.5, 0.75, 1]
  return (
    <svg
      className="fit-chart"
      role="img"
      aria-label={xLabel + ' 与 ' + yLabel + ' 的散点和拟合直线'}
      viewBox="0 0 900 208"
    >
      {(y0 === y1 ? [0.5] : ticks).map((t) => {
        const v = y0 + (y1 - y0) * t
        return (
          <g key={t}>
            <line x1="70" x2="872" y1={py(v)} y2={py(v)} stroke="var(--line)" />
            <text x="63" y={py(v) + 4} textAnchor="end">
              {short(v)}
            </text>
          </g>
        )
      })}
      {ticks.map((t) => (
        <text key={t} x={px(x0 + (x1 - x0) * t)} y="198" textAnchor="middle">
          {short(x0 + (x1 - x0) * t)}
        </text>
      ))}
      <line x1={px(x0)} y1={py(start)} x2={px(x1)} y2={py(end)} stroke="var(--point)" strokeWidth="2.5" />
      {sample.map((p) => (
        <circle
          key={p.index}
          cx={px(p.x)}
          cy={py(p.y)}
          r={sample.length < 150 ? 4.5 : 2.5}
          fill="var(--accent)"
          opacity=".76"
        >
          <title>{'记录 ' + p.index + ' · (' + p.x + ', ' + p.y + ')'}</title>
        </circle>
      ))}
    </svg>
  )
}
