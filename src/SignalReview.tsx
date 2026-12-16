import { Review } from './Review'
import { useEffect, useMemo, useRef, useState } from 'react'
import { computeNiceTicks } from './niceTicks'
import { measure, windowReadings, readCh, readJcamp, readTable, type Point, type Trace } from './signal'
import './analysis.css'

const fmt = (n: number) => Number(n.toPrecision(7)).toString()
async function parse(file: File) {
  try {
    if (/\.ch$/i.test(file.name)) return [readCh(await file.arrayBuffer(), file.name)]
    const text = await file.text()
    return /^\s*##/m.test(text) ? readJcamp(text, file.name) : [readTable(text, file.name)]
  } catch (e) {
    throw Error(file.name + ' · ' + (e as Error).message)
  }
}
type WindowSettings = { low: string; high: string; linear: boolean }
export default function Signal({ files, ir }: { files: File[]; ir: boolean }) {
  const [traces, setTraces] = useState<Trace[]>([]),
    [error, fail] = useState('')
  const [index, select] = useState(0)
  const [comparison, setComparison] = useState<WindowSettings>()
  useEffect(() => {
    Promise.all(files.map(parse)).then(
      (sets) => setTraces(sets.flat()),
      (e) => fail(e.message),
    )
  }, [files])
  if (error)
    return (
      <p className="error" role="alert">
        {error}
      </p>
    )
  if (!traces.length) return <p>正在解析采样点…</p>
  return (
    <div>
      <div className="tools">
        <label>
          {ir ? '光谱' : '进样'}
          <select
            value={index}
            onChange={(e) => {
              setComparison(undefined)
              select(+e.target.value)
            }}
          >
            {traces.map((t, i) => (
              <option key={i} value={i}>
                {t.name}　{t.unit}
              </option>
            ))}
          </select>
        </label>
        <span>{traces[index].points.length.toLocaleString()} 个采样点</span>
      </div>
      <Analysis
        key={index}
        active={traces[index]}
        traces={traces}
        ir={ir}
        comparison={comparison}
        locate={(n, settings) => {
          setComparison(settings)
          select(n)
        }}
      />
    </div>
  )
}
function Analysis({
  active,
  traces,
  ir,
  comparison,
  locate,
}: {
  active: Trace
  traces: Trace[]
  ir: boolean
  comparison?: WindowSettings
  locate: (i: number, settings?: WindowSettings) => void
}) {
  const { points } = active,
    first = points[0].x,
    last = points.at(-1)!.x
  const [low, setLow] = useState(comparison?.low ?? String(first)),
    [high, setHigh] = useState(comparison?.high ?? String(last))
  const [linear, setLinear] = useState(comparison?.linear ?? true),
    [overlay, show] = useState(true),
    [zoom, magnify] = useState(false)
  const [cursor, focus] = useState(0),
    drag = useRef<number | null>(null)
  const chosen = points[cursor]
  const unit = ir ? '波数 / cm⁻¹' : '时间 / min'
  const result = useMemo(
    () => (low && high ? measure(points, +low, +high, linear) : null),
    [points, low, high, linear],
  )
  const others = traces.filter((t) => t !== active && t.unit === active.unit)
  const visible = zoom && result ? result.window : points
  const left = visible[0].x,
    right = visible.at(-1)!.x
  const x = computeNiceTicks(left, right, { inverted: ir, fixedDomain: true, targetCount: 7 })
  const lines = overlay ? others.map((t) => t.points.filter((p) => p.x >= left && p.x <= right)) : []
  let min = Infinity,
    max = -Infinity
  for (const line of [...lines, visible])
    for (const p of line) {
      min = Math.min(min, p.y)
      max = Math.max(max, p.y)
    }
  const y = computeNiceTicks(min, max, { includeZero: !linear, targetCount: 6 })
  const sx = (a: number) => 82 + (663 * (a - x.domain[0])) / (x.domain[1] - x.domain[0])
  const sy = (b: number) => 335 - (305 * (b - y.domain[0])) / (y.domain[1] - y.domain[0])
  const path = (ps: Point[]) => ps.map((p) => sx(p.x).toFixed(2) + ',' + sy(p.y).toFixed(2)).join(' ')
  function nearest(e: React.PointerEvent<SVGSVGElement>) {
    const svg = e.currentTarget,
      pt = svg.createSVGPoint()
    pt.x = e.clientX
    pt.y = e.clientY
    const u = pt.matrixTransform(svg.getScreenCTM()!.inverse()).x
    const v = x.domain[0] + ((u - 82) / 663) * (x.domain[1] - x.domain[0])
    let a = 0,
      b = points.length - 1
    while (a < b) {
      const mid = (a + b) >> 1
      if (points[mid].x < v) a = mid + 1
      else b = mid
    }
    return a > 0 && Math.abs(points[a - 1].x - v) < Math.abs(points[a].x - v) ? a - 1 : a
  }
  const inView = chosen.x >= left && chosen.x <= right
  return (
    <div className="work-grid trace-grid">
      {result && (
        <Review
          title={ir ? '谱带对照' : '进样对照'}
          read={() => ({
            scope:
              unit +
              ' · ' +
              low +
              ' – ' +
              high +
              ' · ' +
              (linear ? '端点连线' : '零基线') +
              ' · 按响应单位分别比较',
            columns: [
              ir ? '谱块' : '进样',
              '响应单位',
              '范围',
              '有符号积分',
              '最大值位置',
              '最大值',
              '最小值位置',
              '最小值',
            ],
            rows: windowReadings(traces, +low, +high, linear).map((row, i) => ({
              cells: [
                row.name,
                row.unit,
                row.area == null ? '未覆盖区间' : '已覆盖',
                row.area,
                row.peak?.x,
                row.peak?.y,
                row.trough?.x,
                row.trough?.y,
              ],
              current: active === traces[i],
              locate: row.area === undefined ? undefined : () => locate(i, { low, high, linear }),
            })),
          })}
        />
      )}
      <section className="panel">
        <header>
          {ir ? '红外光谱' : '色谱信号'}
          <div className="trace-buttons">
            {!!others.length && (
              <button aria-pressed={overlay} onClick={() => show(!overlay)}>
                同单位叠图 · {others.length}
              </button>
            )}
            <button disabled={!result} onClick={() => magnify(!zoom)}>
              {zoom ? '全图' : '放大选区'}
            </button>
          </div>
        </header>
        <svg
          className="trace-chart"
          viewBox="0 0 790 406"
          role="img"
          aria-label={ir ? '波数倒序谱图' : '色谱曲线'}
          onPointerDown={(e) => {
            drag.current = nearest(e)
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerCancel={() => {
            drag.current = null
          }}
          onPointerUp={(e) => {
            const i = nearest(e),
              start = drag.current
            drag.current = null
            focus(i)
            if (start !== null && start !== i) {
              setLow(String(points[Math.min(i, start)].x))
              setHigh(String(points[Math.max(i, start)].x))
            }
          }}
        >
          {y.ticks.map((v, i) => (
            <g key={i}>
              <path d={'M82 ' + sy(v) + 'H745'} stroke="var(--line)" />
              <text x="72" y={sy(v) + 5} textAnchor="end">
                {y.labels[i]}
              </text>
            </g>
          ))}
          {x.ticks.map((v, i) => (
            <text key={i} x={sx(v)} y="359" textAnchor="middle">
              {x.labels[i]}
            </text>
          ))}
          <text x="412" y="391" textAnchor="middle">
            {unit}
          </text>
          <text x="82" y="18">
            {active.unit || '信号'}
          </text>
          {lines.map((line, i) => (
            <polyline key={i} points={path(line)} stroke="var(--dim)" fill="none" strokeWidth="1.4" />
          ))}
          {result && (
            <polygon
              points={
                path(result.window) +
                ' ' +
                sx(+high) +
                ',' +
                sy(linear ? result.window.at(-1)!.y : 0) +
                ' ' +
                sx(+low) +
                ',' +
                sy(linear ? result.window[0].y : 0)
              }
              fill="var(--accent)"
              fillOpacity=".10"
              stroke="var(--accent)"
              strokeDasharray="4 4"
            />
          )}
          <polyline points={path(visible)} stroke="var(--accent)" fill="none" strokeWidth="1.8" />
          {inView && <circle cx={sx(chosen.x)} cy={sy(chosen.y)} r="5" fill="var(--point)" />}
        </svg>
        <p className="trace-tip">
          单击定位采样点，拖动选择积分区间。{overlay && !!others.length ? '灰线为同单位参照。' : ''}
        </p>
        <div className="trace-window">
          <label>
            下限
            <input type="number" step="any" value={low} onChange={(e) => setLow(e.target.value)} />
          </label>
          <label>
            上限
            <input type="number" step="any" value={high} onChange={(e) => setHigh(e.target.value)} />
          </label>
          <label>
            基线
            <select value={linear ? 'line' : 'zero'} onChange={(e) => setLinear(e.target.value === 'line')}>
              <option value="line">端点连线</option>
              <option value="zero">零基线</option>
            </select>
          </label>
          <button
            onClick={() => {
              setLow(String(first))
              setHigh(String(last))
              magnify(false)
            }}
          >
            全范围
          </button>
        </div>
        {!result ? (
          <p role="alert" className="error">
            请输入 {fmt(first)} 到 {fmt(last)} 范围内的上下限，下限须小于上限。
          </p>
        ) : (
          <div className="metrics trace-values">
            <div>
              有符号积分<strong>{fmt(result.area)}</strong>
            </div>
            <div>
              最大值 · {fmt(result.peak.x)}
              <strong>{fmt(result.peak.y)}</strong>
            </div>
            <div>
              最小值 · {fmt(result.trough.x)}
              <strong>{fmt(result.trough.y)}</strong>
            </div>
          </div>
        )}
      </section>
      <section className="panel">
        <header>
          采样点
          <span>
            {cursor + 1} / {points.length}
          </span>
        </header>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>序号</th>
                <th>{unit}</th>
                <th>读数</th>
              </tr>
            </thead>
            <tbody>
              {points.slice(Math.max(0, cursor - 6), cursor + 10).map((p, k) => {
                const i = Math.max(0, cursor - 6) + k
                return (
                  <tr key={i} aria-selected={i === cursor} onClick={() => focus(i)}>
                    <td>{i + 1}</td>
                    <td title={String(p.x)}>{fmt(p.x)}</td>
                    <td title={String(p.y)}>{fmt(p.y)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="tools">
          <button disabled={!cursor} onClick={() => focus(cursor - 1)}>
            上一点
          </button>
          <button disabled={cursor === points.length - 1} onClick={() => focus(cursor + 1)}>
            下一点
          </button>
        </div>
      </section>
    </div>
  )
}
