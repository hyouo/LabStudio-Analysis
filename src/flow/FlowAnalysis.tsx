import { useEffect, useMemo, useState } from 'react'
import { AnalysisResult } from '../Analysis'
import type { Entry } from '../review-table'
import { gateRows, type Gate, type Sample, type Axis } from './fcs'
import { channelStats, histogram } from './distribution'
import { number } from './Plot'

interface Props {
  sample: Sample
  file: string
  x: number
  y: number
  a: Axis
  b: Axis
  gate?: Gate
  asinh: boolean
}
const channelName = (s: Sample, i: number) => i + 1 + ' · ' + s.channels[i].label
const options = (s: Sample) =>
  s.channels.map((_, i) => (
    <option key={i} value={i}>
      {channelName(s, i)}
    </option>
  ))

function usePopulation({ a, b, x, y, gate, sample, file }: Props) {
  const subset = useMemo(() => gate && gateRows(a, b, gate), [a, b, gate])
  const scope = [
    file,
    sample.origin,
    gate
      ? [
          channelName(sample, x) + ' [' + gate.left + ', ' + gate.right + ']',
          channelName(sample, y) + ' [' + gate.low + ', ' + gate.high + ']',
        ].join(' ∩ ')
      : '全管',
    '原始读数，未额外补偿',
  ]
    .filter(Boolean)
    .join(' · ')
  return { subset, scope }
}

function read(props: Props, i: number) {
  return i === props.x ? props.a : i === props.y ? props.b : props.sample.readChannel(i)
}

export function ChannelStats(props: Props) {
  const { x, y, sample } = props
  const { subset, scope } = usePopulation(props)
  const [channel, setChannel] = useState(-1)
  const indices = useMemo(
    () =>
      channel === -2 ? sample.channels.map((_, i) => i) : channel === -1 ? [...new Set([x, y])] : [channel],
    [x, y, channel, sample],
  )
  const [result, setResult] = useState<{ indices: number[]; rows: Entry[]; errors: string[] }>()
  useEffect(() => {
    let cursor = 0
    const rows: Entry[] = []
    const errors: string[] = []
    // Keep only summary rows. Yield between batches on large multi-channel files.
    let timer = 0
    const next = () => {
      const start = performance.now()
      while (cursor < indices.length) {
        const i = indices[cursor++],
          name = channelName(sample, i)
        try {
          const { full, gated } = channelStats(read(props, i), subset)
          const add = (label: string, v: typeof full) =>
            rows.push({
              cells: [
                name,
                label,
                v.n,
                v.median,
                v.q1,
                v.q3,
                v.n ? v.q3! - v.q1! : undefined,
                v.mean,
                v.sd,
                v.min,
                v.max,
              ],
            })
          add('全管', full)
          if (gated) add('门内', gated)
        } catch (error) {
          errors.push(error instanceof Error ? error.message : String(error))
        }
        if (performance.now() - start > 16) break
      }
      if (cursor === indices.length) setResult({ indices, rows, errors })
      else timer = window.setTimeout(next, 0)
    }
    timer = window.setTimeout(next, 0)
    return () => window.clearTimeout(timer)
  }, [indices, subset, props])
  const ready = result?.indices === indices ? result : undefined
  return (
    <AnalysisResult
      controls={
        <label>
          统计通道
          <select value={channel} onChange={(e) => setChannel(Number(e.target.value))}>
            <option value={-1}>当前坐标轴</option>
            <option value={-2}>全部通道</option>
            {options(sample)}
          </select>
        </label>
      }
      summary={[
        ['全管事件', sample.count],
        ['门内事件', subset?.length],
        ['门内占比 (%)', subset ? (100 * subset.length) / sample.count : undefined],
        ['所选通道', indices.length],
      ]}
      note={
        <>
          {subset ? '门内含矩形边界。' : '在工作台拖动框选可对比门内读数。'}
          按原始通道逐事件计算，未抽样。四分位数采用线性插值，SD 为样本标准差。
          {!ready && <span role="status"> 正在统计通道…</span>}
          {ready?.errors.length ? (
            <div role="alert">
              未计入 {ready.errors.length} 个通道。{ready.errors.join(' ')}
            </div>
          ) : null}
        </>
      }
      sheet={{
        scope: scope + ' · 原始单位 · 四分位 R7',
        columns: [
          '通道',
          '范围',
          '事件数',
          '中位数',
          'Q1',
          'Q3',
          '四分位距',
          '均值',
          'SD',
          '最小值',
          '最大值',
        ],
        rows: ready?.rows ?? [],
      }}
    />
  )
}

function HistogramChart({ bins }: { bins: ReturnType<typeof histogram> }) {
  const peak = Math.max(...bins.map((b) => Math.max(b.all.share ?? 0, b.gated?.share ?? 0)))
  const left = 65,
    width = 772,
    bottom = 105
  const step = width / bins.length
  const height = (p: number) => (p * 88) / peak
  const first = bins[0],
    last = bins[bins.length - 1]
  return (
    <svg className="flow-histogram" role="img" aria-label="各区间占比直方图" viewBox="0 0 848 132">
      {[0, 0.5, 1].map((t) => (
        <g key={t}>
          <line x1={left} x2={left + width} y1={bottom - 88 * t} y2={bottom - 88 * t} stroke="var(--line)" />
          <text x={left - 8} y={bottom - 88 * t + 4} textAnchor="end">
            {Number((t * peak).toPrecision(3))}%
          </text>
        </g>
      ))}
      {bins.map(({ left: lo, right: hi, all, gated }, i) => {
        const x = left + step * i,
          h = height(all.share!),
          selected = height(gated?.share ?? 0)
        return (
          <g key={i}>
            <title>
              {number(lo) +
                ' – ' +
                number(hi) +
                ' · 全管 ' +
                number(all.share!) +
                '%' +
                (gated?.share !== undefined ? ' · 门内 ' + number(gated.share) + '%' : '')}
            </title>
            <rect
              x={x}
              width={step - 0.75}
              y={bottom - h}
              height={h}
              rx={1}
              fill="var(--accent)"
              opacity=".7"
            />
            {gated && (
              <rect
                x={x + step * 0.22}
                width={step * 0.52}
                y={bottom - selected}
                height={selected}
                rx={1}
                fill="var(--point)"
              />
            )}
            <rect x={x} y={12} width={step} height={93} fill="transparent" />
          </g>
        )
      })}
      {first.left === last.right ? (
        <text x={left + width / 2} y={125} textAnchor="middle">
          {number(first.left)}
        </text>
      ) : (
        <>
          <text x={left} y={125}>
            {number(first.left)}
          </text>
          {bins.length > 2 && (
            <text x={left + width / 2} y={125} textAnchor="middle">
              {number(bins[Math.floor(bins.length / 2)].left)}
            </text>
          )}
          <text x={left + width} y={125} textAnchor="end">
            {number(last.right)}
          </text>
        </>
      )}
    </svg>
  )
}

export function EventHistogram(props: Props) {
  const { sample } = props
  const { subset, scope } = usePopulation(props)
  const [channel, setChannel] = useState(props.x)
  const [count, setCount] = useState(32)
  const [asinh, setAsinh] = useState(props.asinh)
  const data = useMemo(() => {
    try {
      return { axis: read(props, channel) }
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) }
    }
  }, [props, channel])
  const bins = useMemo(
    () => (data.axis ? histogram(data.axis, count, asinh, subset) : []),
    [data, count, asinh, subset],
  )
  return (
    <AnalysisResult
      controls={
        <>
          <label>
            分布通道
            <select value={channel} onChange={(e) => setChannel(Number(e.target.value))}>
              {options(sample)}
            </select>
          </label>
          <label>
            区间数
            <select value={count} onChange={(e) => setCount(Number(e.target.value))}>
              {[16, 32, 64, 128].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            分箱尺度
            <select value={asinh ? 'asinh' : 'linear'} onChange={(e) => setAsinh(e.target.value === 'asinh')}>
              <option value="linear">线性</option>
              <option value="asinh">Asinh / 150</option>
            </select>
          </label>
          <span className="flow-histogram-key">全管 {sample.count.toLocaleString('en-US')}</span>
          {subset && (
            <span className="flow-histogram-key selected">门内 {subset.length.toLocaleString('en-US')}</span>
          )}
        </>
      }
      chart={bins.length ? <HistogramChart bins={bins} /> : undefined}
      note={
        data.error ? (
          <span role="alert">{data.error}</span>
        ) : (
          <>
            {bins.length === 1 ? '读数相同，合并为一个区间。' : '区间含左端，末区间含最大值。'}
            {subset ? '全管和门内按各自事件数计算占比。' : '占比按全管事件数计算。'}
            未抽样，边界为文件中的通道读数。
          </>
        )
      }
      sheet={{
        scope: [
          scope,
          channelName(sample, channel),
          asinh ? 'asinh(x / 150) 等宽' : '线性等宽',
          bins.length + ' 区间，最后一组含上限',
        ].join(' · '),
        columns: [
          '下限',
          '上限',
          '全管事件',
          '全管 (%)',
          '累计 (%)',
          ...(subset ? ['门内事件', '门内 (%)', '门内累计 (%)'] : []),
        ],
        rows: bins.map(({ left, right, all, gated }) => ({
          cells: [
            left,
            right,
            all.n,
            all.share,
            all.cumulative,
            ...(gated ? [gated.n, gated.share, gated.cumulative] : []),
          ],
        })),
      }}
    />
  )
}
