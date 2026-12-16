import { Review } from '../Review'
import { useEffect, useMemo, useRef, useState } from 'react'
import { readFcs, summarize, type Sample, type Gate, type Axis } from './fcs'
import { Plot, number } from './Plot'
import { ChannelStats, EventHistogram } from './FlowAnalysis'
import './flow.css'

function initialAxis(sample: Sample, name: string, fallback: number) {
  const exact = sample.channels.findIndex((c) => c.name.toUpperCase() === name + '-A')
  if (exact >= 0) return exact
  const first = sample.channels.findIndex((c) => c.name.toUpperCase().startsWith(name))
  return first >= 0 ? first : fallback
}

function centralRange(axis: Axis) {
  const sorted = axis.values.slice().sort()
  const trim = Math.floor(sorted.length * 0.005)
  const min = sorted[trim],
    max = sorted[sorted.length - 1 - trim]
  return min < max ? [min, max] : [axis.min, axis.max]
}

type TubeState = {
  x: number
  y: number
  asinh: boolean
  density: boolean
  gate?: Gate
  zoom?: Gate
  summary: (string | number | undefined)[]
}
type Session = {
  files: File[]
  index: number
  select: (index: number) => void
  memory: Map<number, TubeState>
}
function View({ sample, files, index, select, memory }: Session & { sample: Sample }) {
  const saved = memory.get(index)
  const [x, setX] = useState(() => saved?.x ?? initialAxis(sample, 'FSC', 0))
  const [y, setY] = useState(
    () => saved?.y ?? initialAxis(sample, 'SSC', Math.min(1, sample.channels.length - 1)),
  )
  const [asinh, setAsinh] = useState(saved?.asinh ?? false)
  const [density, setDensity] = useState(saved?.density ?? true)
  const [gate, setGate] = useState<Gate | undefined>(saved?.gate)
  const [zoom, setZoom] = useState<Gate | undefined>(saved?.zoom)
  const data = useMemo(() => {
    try {
      return { a: sample.readChannel(x), b: sample.readChannel(y) }
    } catch (e) {
      return { error: String(e) }
    }
  }, [x, y, sample])
  const stats = useMemo(() => {
    if (!data.a || !data.b) return
    return summarize(data.a, data.b, gate)
  }, [data, gate])
  useEffect(() => {
    const summary = [
      sample.count,
      sample.channels[x].label,
      sample.channels[y].label,
      data.error ? '读取失败' : gate ? '矩形门' : '全部事件',
      stats?.n,
      stats ? (100 * stats.n) / sample.count : undefined,
      gate?.left,
      gate?.right,
      gate?.low,
      gate?.high,
      sample.origin,
    ]
    memory.set(index, { x, y, asinh, density, gate, zoom, summary })
  }, [sample, data, stats, x, y, asinh, density, gate, zoom, index, memory])
  const count = (v: number) => v.toLocaleString('en-US')
  const reset = () => {
    setGate(undefined)
    setZoom(undefined)
  }
  function focus() {
    if (!data.a || !data.b) return
    const [left, right] = centralRange(data.a)
    const [low, high] = centralRange(data.b)
    setZoom({ left, right, low, high })
  }
  const axis = (name: string, value: number, apply: (index: number) => void) => (
    <label>
      {name}
      <select
        aria-label={name + ' 通道'}
        value={value}
        onChange={(e) => {
          reset()
          apply(Number(e.target.value))
        }}
      >
        {sample.channels.map((c, i) => (
          <option key={i} value={i}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  )
  const population = data.a &&
    data.b && { a: data.a, b: data.b, x, y, sample, file: files[index].name, gate, asinh }
  return (
    <div className="work-grid flow-grid">
      <Review
        title="跨管复核"
        analyses={
          population
            ? [
                { title: '通道统计', panel: <ChannelStats {...population} /> },
                { title: '事件分布', panel: <EventHistogram {...population} /> },
              ]
            : undefined
        }
        read={() => ({
          scope: '各管使用各自的通道与门 · 占比以全管事件为分母',
          columns: [
            '试管',
            '全管事件',
            'X 通道',
            'Y 通道',
            '范围',
            '选中事件',
            '占全管 (%)',
            'X 下限',
            'X 上限',
            'Y 下限',
            'Y 上限',
            '来源标识',
          ],
          rows: files.map((file, i) => ({
            cells: [
              file.name,
              ...(memory.get(i)?.summary ?? [
                undefined,
                undefined,
                undefined,
                '未查看',
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
              ]),
            ],
            current: index === i,
            locate: () => select(i),
          })),
        })}
      />
      <section className="panel">
        <header>
          <strong>事件分布</strong>
          <span>{count(sample.count)} 个事件</span>
        </header>
        <div className="tools flow-tools">
          {axis('X', x, setX)}
          {axis('Y', y, setY)}
          <select
            aria-label="坐标变换"
            value={asinh ? 'asinh' : 'linear'}
            onChange={(e) => setAsinh(e.target.value === 'asinh')}
          >
            <option value="linear">线性</option>
            <option value="asinh">Asinh / 150</option>
          </select>
          <select
            aria-label="绘图方式"
            value={density ? 'density' : 'scatter'}
            onChange={(e) => setDensity(e.target.value === 'density')}
          >
            <option value="density">密度</option>
            <option value="scatter">散点</option>
          </select>
        </div>
        {data.a && data.b ? (
          <Plot
            x={data.a}
            y={data.b}
            xName={sample.channels[x].name}
            yName={sample.channels[y].name}
            density={density}
            asinh={asinh}
            gate={gate}
            zoom={zoom}
            onGate={setGate}
          />
        ) : (
          <p role="alert">{data.error}</p>
        )}
        <div className="tools flow-actions">
          <span>{zoom ? '局部视图 · 统计仍以全部事件为基数' : '拖动框选矩形门'}</span>
          <button
            disabled={!!gate || !!zoom || !stats}
            onClick={focus}
            title="按两轴各自的 0.5% 至 99.5% 分位数确定显示范围，不排除事件"
          >
            聚焦分布
          </button>
          <button disabled={!gate || zoom === gate} onClick={() => setZoom(gate)}>
            放大选区
          </button>
          <button disabled={!zoom} onClick={() => setZoom(undefined)}>
            全图
          </button>
          <button disabled={!gate} onClick={reset}>
            清除门
          </button>
        </div>
      </section>
      <section className="panel">
        <header>
          <strong>{gate ? '矩形门' : '全部事件'}</strong>
          {sample.origin && <strong className="flow-origin">{sample.origin}</strong>}
        </header>
        {stats && (
          <div className="flow-results" aria-live="polite">
            <div>
              <span>事件数</span>
              <strong>{count(stats.n)}</strong>
            </div>
            <div>
              <span>占全部事件</span>
              <strong>{((100 * stats.n) / sample.count).toFixed(2)}%</strong>
            </div>
          </div>
        )}
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>通道</th>
                <th>均值</th>
                <th>{gate ? '门范围' : '读数范围'}</th>
              </tr>
            </thead>
            <tbody>
              {data.a &&
                data.b &&
                stats &&
                [
                  [x, stats.meanX, gate?.left ?? data.a.min, gate?.right ?? data.a.max],
                  [y, stats.meanY, gate?.low ?? data.b.min, gate?.high ?? data.b.max],
                ].map(([id, mean, min, max], i) => (
                  <tr key={i}>
                    <td>{sample.channels[id].name}</td>
                    <td>{stats.n ? number(mean) : '—'}</td>
                    <td>
                      {number(min)} – {number(max)}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        <div className="flow-source">
          <strong>
            {sample.version} · {sample.channels.length} 通道
          </strong>
          {(sample.instrument || sample.date) && (
            <div>{[sample.instrument, sample.date].filter(Boolean).join(' · ')}</div>
          )}
          <p>
            统计使用文件中的通道读数。{sample.spill ? '检测到补偿矩阵，未额外应用补偿。' : ''}
            {asinh ? '坐标按 asinh(x / 150) 显示，刻度仍为通道读数。' : ''}
          </p>
          {density && (
            <div className="flow-legend">
              稀疏 <i /> 密集
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

function Tube(session: Session) {
  const file = session.files[session.index]
  const [result, setResult] = useState<Sample | string>()
  useEffect(() => {
    let live = true
    file
      .arrayBuffer()
      .then((bytes) => {
        if (live) setResult(readFcs(bytes))
      })
      .catch((error) => {
        if (live) setResult(error instanceof Error ? error.message : String(error))
      })
    return () => {
      live = false
    }
  }, [file])
  if (typeof result === 'string') return <p role="alert">{result}</p>
  if (!result) return <p role="status">正在读取 FCS…</p>
  return <View sample={result} {...session} />
}

export default function Flow({ files }: { files: File[] }) {
  const [index, setIndex] = useState(0)
  const memory = useRef(new Map<number, TubeState>())
  if (!files.length) return <p>请打开 FCS 文件。</p>
  return (
    <>
      {files.length > 1 && (
        <div className="tools flow-tools">
          <label>
            试管
            <select aria-label="试管" value={index} onChange={(e) => setIndex(Number(e.target.value))}>
              {files.map((f, i) => (
                <option key={i} value={i}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          <span>切换试管保留各管的通道、门与缩放</span>
        </div>
      )}
      <Tube key={index} files={files} index={index} select={setIndex} memory={memory.current} />
    </>
  )
}
