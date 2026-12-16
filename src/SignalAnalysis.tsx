import { useMemo, useState } from 'react'
import { AnalysisResult } from './Analysis'
import {
  compareSpectra,
  spectrumWindow,
  integratePeaks,
  spectralFeatures,
  type ChromPeak,
  type Point,
  type Trace,
} from './signal'
import { display, type Sheet } from './review-table'

export type SignalTarget = { trace: Trace; x: number; lo: number; hi: number; linear: boolean }
type Props = {
  trace: Trace
  points: Point[]
  linear: boolean
  selected: Point
  locate: (target: SignalTarget) => void
}

function Profile({
  points,
  marks = [],
  windows,
  linear,
  ir,
  comparison,
}: {
  points: Point[]
  marks?: { point: Point; priority: number }[]
  windows?: ChromPeak[]
  linear?: boolean
  ir?: boolean
  comparison?: { points: Point[]; at: number }
}) {
  let min = Infinity,
    max = -Infinity
  for (const line of [points, comparison?.points ?? []])
    for (const point of line) {
      min = Math.min(min, point.y)
      max = Math.max(max, point.y)
    }
  if (!ir && !linear) {
    min = Math.min(min, 0)
    max = Math.max(max, 0)
  }
  const first = points[0].x,
    last = points.at(-1)!.x
  const sx = (v: number) => 12 + (876 * (ir ? last - v : v - first)) / (last - first)
  const x = (p: Point) => sx(p.x)
  const y = (v: number) => 95 - (72 * (v - min)) / (max - min || 1)
  const label = ir ? '波数 / cm⁻¹' : '时间 / min'
  const path = (ps: Point[]) => ps.map((p) => x(p).toFixed(2) + ',' + y(p.y).toFixed(2)).join(' ')
  const labels: Point[] = []
  for (const { point } of [...marks].sort((a, b) => b.priority - a.priority)) {
    if (labels.every((p) => Math.abs(x(p) - x(point)) > 82)) labels.push(point)
  }
  return (
    <svg
      viewBox="0 0 900 120"
      role="img"
      aria-label={comparison ? '谱形叠图与最大差值位置' : ir ? '特征峰谷位置' : '各峰边界与积分基线'}
      style={{ display: 'block', width: '100%', height: 'clamp(80px, 14vh, 132px)', color: 'var(--muted)' }}
    >
      {windows?.map(({ start, end }, i) => (
        <g key={i}>
          <rect
            x={x(start)}
            width={x(end) - x(start)}
            y="19"
            height="81"
            fill="var(--accent)"
            opacity={i % 2 ? 0.03 : 0.09}
          />
          <path
            d={'M' + x(start) + ' ' + y(linear ? start.y : 0) + 'L' + x(end) + ' ' + y(linear ? end.y : 0)}
            stroke="currentColor"
            strokeDasharray="3 3"
          />
        </g>
      ))}
      {comparison && (
        <>
          <polyline stroke="var(--point)" strokeWidth="1.6" fill="none" points={path(comparison.points)} />
          <path d={'M' + sx(comparison.at) + ' 19 V98'} stroke="currentColor" strokeDasharray="3 3" />
          <text x="450" y="13" textAnchor="middle" fill="currentColor" fontSize="13">
            最大绝对差 · {display(comparison.at)} cm⁻¹
          </text>
        </>
      )}
      <polyline stroke="var(--accent)" strokeWidth="1.7" fill="none" points={path(points)} />
      {marks.map(({ point: p }, i) => {
        return (
          <g key={i}>
            <circle cx={x(p)} cy={y(p.y)} r="3.4" fill="var(--point)" stroke="var(--panel)" />
            {labels.includes(p) && (
              <text
                x={Math.max(35, Math.min(865, x(p)))}
                y="13"
                textAnchor="middle"
                fill="currentColor"
                fontSize="13"
              >
                {Number(p.x.toPrecision(6))}
              </text>
            )}
          </g>
        )
      })}
      <g fontSize="12" fill="currentColor">
        <text x="12" y="115">
          {display(ir ? last : first)}
        </text>
        <text x="450" y="115" textAnchor="middle">
          {label}
        </text>
        <text x="888" y="115" textAnchor="end">
          {display(ir ? first : last)}
        </text>
      </g>
    </svg>
  )
}

function Threshold({ value, set }: { value: string; set: (value: string) => void }) {
  return (
    <label>
      最小突出度 (%)
      <input type="number" min="0" max="100" step="any" value={value} onChange={(e) => set(e.target.value)} />
    </label>
  )
}
function Baseline({ linear, set, ir }: { linear: boolean; set: (v: boolean) => void; ir?: boolean }) {
  return (
    <label>
      {ir ? '谱线处理' : '积分基线'}
      <select value={linear ? 'line' : 'zero'} onChange={(e) => set(e.target.value === 'line')}>
        <option value="line">{ir ? '各自扣除端点连线' : '各峰端点连线'}</option>
        <option value="zero">{ir ? '原始信号' : '零基线'}</option>
      </select>
    </label>
  )
}
const invalidThreshold = '最小突出度须在 0 到 100 之间。'
const valid = (value: string) => value !== '' && +value >= 0 && +value <= 100

export function PeakPanel({ trace, points, linear: initial, locate, selected }: Props) {
  const [threshold, setThreshold] = useState('2')
  const [linear, setLinear] = useState(initial)
  const unit = trace.unit || '未标注'
  const peaks = valid(threshold) ? integratePeaks(points, linear, +threshold) : []
  const sheet: Sheet = {
    scope:
      trace.name +
      ' · ' +
      points[0].x +
      '–' +
      points.at(-1)!.x +
      ' min · 谷底分窗 · ' +
      (linear ? '各峰端点连线' : '零基线') +
      ' · 最小突出度 ' +
      threshold +
      '% · 响应 ' +
      unit,
    columns: [
      '峰号',
      '保留时间 (min)',
      '净峰高',
      '有符号面积',
      '面积占比 (%)',
      '半高宽 (min)',
      '起点 (min)',
      '终点 (min)',
      '峰顶读数',
    ],
    rows: peaks.map((p, i) => ({
      cells: [i + 1, p.apex.x, p.height, p.area, p.percent, p.width, p.start.x, p.end.x, p.apex.y],
      current: selected.x === p.apex.x,
      locate: () => locate({ trace, x: p.apex.x, lo: p.start.x, hi: p.end.x, linear }),
    })),
  }
  const total = peaks.reduce((sum, p) => sum + Math.max(0, p.area), 0)
  return (
    <AnalysisResult
      sheet={sheet}
      controls={
        <>
          <Baseline linear={linear} set={setLinear} />
          <Threshold value={threshold} set={setThreshold} />
        </>
      }
      summary={[
        ['积分峰', peaks.length],
        ['正面积合计', display(total)],
        ['面积单位', unit === '未标注' ? '响应 × min' : unit + '·min'],
      ]}
      note={
        !valid(threshold)
          ? invalidThreshold
          : '突出度相对选区净信号极差。以谷底分窗，各窗扣基线后做梯形积分。仅正面积计占比。缺半高交点时宽度留空。'
      }
      chart={
        <Profile
          points={points}
          marks={peaks.map((p) => ({ point: p.apex, priority: p.height }))}
          windows={peaks}
          linear={linear}
        />
      }
    />
  )
}

export function BandPanel({ trace, points, linear, locate, selected }: Props) {
  const [threshold, setThreshold] = useState('1')
  const [valleys, setValleys] = useState(/transmittance|透射率|透过率|^%T$/i.test(trace.unit))
  const features = valid(threshold) ? spectralFeatures(points, valleys, +threshold) : []
  const low = points[0].x,
    high = points.at(-1)!.x
  const kind = valleys ? '谷' : '峰'
  const sheet: Sheet = {
    scope:
      trace.name +
      ' · ' +
      low +
      '–' +
      high +
      ' cm⁻¹ · 原始信号 ' +
      (trace.unit || '未标注') +
      ' · 检索' +
      kind +
      ' · 最小突出度 ' +
      threshold +
      '%',
    columns: [kind + '位 (cm⁻¹)', '原始读数', '突出度', '半突出度宽 (cm⁻¹)'],
    rows: features.map((f) => ({
      cells: [points[f.index].x, points[f.index].y, f.prominence, f.width],
      current: selected.x === points[f.index].x,
      locate: () => locate({ trace, x: points[f.index].x, lo: low, hi: high, linear }),
    })),
  }
  return (
    <AnalysisResult
      sheet={sheet}
      controls={
        <>
          <label>
            检索方向
            <select
              value={valleys ? 'valley' : 'peak'}
              onChange={(e) => setValleys(e.target.value === 'valley')}
            >
              <option value="peak">向上的峰</option>
              <option value="valley">向下的谷</option>
            </select>
          </label>
          <Threshold value={threshold} set={setThreshold} />
        </>
      }
      summary={[
        [kind + '数', features.length],
        ['响应单位', trace.unit || '未标注'],
        ['波数范围', display(low) + '–' + display(high) + ' cm⁻¹'],
      ]}
      note={
        !valid(threshold)
          ? invalidThreshold
          : '两侧寻低点至更高峰或边界，取较小落差作突出度，谷反向处理。阈值相对选区极差。平台取中点，宽度用线性插值。'
      }
      chart={
        <Profile
          points={points}
          marks={features.map((f) => ({ point: points[f.index], priority: f.prominence }))}
          ir
        />
      }
    />
  )
}

export function SpectrumComparison({ trace, traces, points, locate }: Props & { traces: Trace[] }) {
  const [linear, setLinear] = useState(false)
  const [overlap, setOverlap] = useState(true)
  const low = points[0].x,
    high = points.at(-1)!.x
  const [preview, select] = useState<Trace>()
  const comparisons = useMemo(
    () =>
      traces
        .filter((t) => t !== trace)
        .map((t) => ({
          other: t,
          result: compareSpectra(trace, t, low, high, linear, overlap),
        })),
    [traces, trace, low, high, linear, overlap],
  )
  const available = comparisons.filter((c) => c.result.at != null)
  const pair = available.find((c) => c.other === preview) ?? available[0]
  const region = pair?.result
  const sheet: Sheet = {
    scope:
      trace.name +
      ' · ' +
      (trace.unit || '单位未标注') +
      ' · ' +
      low +
      '–' +
      high +
      ' cm⁻¹ · ' +
      (overlap ? '交集' : '完整选区') +
      ' · ' +
      (linear ? '扣端点连线' : '原谱') +
      ' · 波数加权',
    columns: [
      '对照谱',
      '响应单位',
      '覆盖情况',
      'Pearson r',
      '均方根差',
      '最大绝对差',
      '最大差位置 (cm⁻¹)',
      '下限 (cm⁻¹)',
      '上限 (cm⁻¹)',
      '参照点数',
      '对照点数',
    ],
    rows: comparisons.map(({ other, result: r }) => ({
      current: pair?.other === other,
      cells: [
        other.name,
        other.unit,
        r.status,
        r.correlation,
        r.rms,
        r.maxDelta,
        r.at,
        r.low,
        r.high,
        r.counts?.[0],
        r.counts?.[1],
      ],
      locate:
        r.at == null ? undefined : () => locate({ trace: other, x: r.at!, lo: r.low!, hi: r.high!, linear }),
    })),
  }
  return (
    <AnalysisResult
      sheet={sheet}
      controls={
        <>
          <label>
            比较范围
            <select
              value={overlap ? 'common' : 'full'}
              onChange={(e) => setOverlap(e.target.value === 'common')}
            >
              <option value="common">逐对取交集</option>
              <option value="full">完整选区</option>
            </select>
          </label>
          <Baseline linear={linear} set={setLinear} ir />
          {pair && (
            <label>
              叠图对照
              <select
                value={available.indexOf(pair)}
                onChange={(e) => select(available[+e.target.value].other)}
              >
                {available.map(({ other }, i) => (
                  <option key={i} value={i}>
                    {other.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </>
      }
      summary={[
        ['对照谱', comparisons.length],
        ['可比较', available.length],
        ['差值单位', trace.unit || '未标注'],
      ]}
      chart={
        region && (
          <Profile
            ir
            points={spectrumWindow(trace, region.low!, region.high!, linear)}
            comparison={{
              points: spectrumWindow(pair.other, region.low!, region.high!, linear),
              at: region.at!,
            }}
          />
        )
      }
      note={
        !comparisons.length
          ? '请同时打开至少两条标明相同响应单位的谱线。'
          : (pair ? '蓝线为参照，橙线为对照。' : '') +
            '各谱至少需 3 个实测点。线性插值，按波数跨度加权。定位到离最大差最近的对照点。'
      }
    />
  )
}
