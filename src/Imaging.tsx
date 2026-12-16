import { Review } from './Review'
import { Distribution } from './Distribution'
import type { ObjectStats } from './objects'
import { useEffect, useMemo, useRef, useState } from 'react'
import { borderLabels, components, otsu, summarize } from './objects'
import './analysis.css'

async function decode(file: File, mask = false) {
  const header = new Uint8Array(await file.slice(0, 26).arrayBuffer())
  const png = header[0] === 137 && header[1] === 80
  if (mask && (!png || header[24] !== 8 || header[25] !== 0)) throw Error('标签图需为 8 位单通道 PNG。')
  if (png && header[24] > 8) throw Error('仅支持 8 位图像。高位深原图不会自动降位分析。')
  const bitmap = await createImageBitmap(file)
  const { width, height } = bitmap
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  const pixels = ctx.getImageData(0, 0, width, height)
  const gray = new Uint8Array(width * height)
  for (let i = 0; i < gray.length; i++) {
    const j = i * 4,
      d = pixels.data
    gray[i] = mask ? d[j] : Math.round(0.2126 * d[j] + 0.7152 * d[j + 1] + 0.0722 * d[j + 2])
  }
  return { gray, width, height, pixels }
}
type Frame = Awaited<ReturnType<typeof decode>>
export default function Imaging({ files }: { files: File[] }) {
  const [source, choose] = useState(() =>
    Math.max(
      0,
      files.findIndex((f) => !/mask|label|标签|掩膜/i.test(f.name)),
    ),
  )
  const [image, setImage] = useState<{ frame: Frame; mask?: Frame }>()
  const [error, fail] = useState('')
  useEffect(() => {
    let live = true
    setImage(undefined)
    fail('')
    async function read() {
      if (files.length > 2) throw Error('请选择一张原图，可另附一张标签图。')
      const frame = await decode(files[source])
      const mask = files.length === 2 ? await decode(files[1 - source], true) : undefined
      if (mask && (frame.width !== mask.width || frame.height !== mask.height))
        throw Error('原图与标签图的像素尺寸不一致。')
      if (live) setImage({ frame, mask })
    }
    read().catch((e) => {
      if (live) fail(e.message)
    })
    return () => {
      live = false
    }
  }, [source, files])
  return (
    <>
      {files.length === 2 && (
        <div className="tools">
          <label>
            原图
            <select value={source} onChange={(e) => choose(+e.target.value)}>
              {files.map((f, i) => (
                <option key={i} value={i}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          标签图 · {files[1 - source].name}
        </div>
      )}
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : image ? (
        <Measurements {...image} name={files[source].name} />
      ) : (
        <p>正在读取图像…</p>
      )}
    </>
  )
}
function Measurements({ frame, mask, name }: { frame: Frame; mask?: Frame; name: string }) {
  const { gray, width, height, pixels } = frame
  const [threshold, adjust] = useState(() => otsu(gray))
  const [minArea, setArea] = useState(mask ? 1 : 16),
    [selected, select] = useState(0),
    [show, overlay] = useState(true)
  const canvas = useRef<HTMLCanvasElement>(null),
    table = useRef<HTMLDivElement>(null)
  const labels = useMemo(
    () => (mask ? Uint32Array.from(mask.gray) : components(gray, width, threshold)),
    [mask, gray, width, threshold],
  )
  const objects = useMemo(() => summarize(gray, labels, width), [gray, labels, width])
  const rows = useMemo(() => objects.filter((o) => o.area >= minArea), [objects, minArea])
  const edges = useMemo(() => borderLabels(labels, width), [labels, width])
  const scope = name + ' · ' + (mask ? '标签图' : '灰度阈值 ' + threshold) + ' · 最小面积 ' + minArea + ' px²'
  const item = rows.find((o) => o.id === selected) ?? rows[0]
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!
    ctx.putImageData(pixels, 0, 0)
    if (!show) return
    const layer = ctx.getImageData(0, 0, width, height),
      d = layer.data
    const included = new Set(rows.map((o) => o.id))
    labels.forEach((id, i) => {
      if (!included.has(id)) return
      const edge =
        i % width === 0 ||
        i % width === width - 1 ||
        [i - 1, i + 1, i - width, i + width].some((j) => labels[j] !== id)
      const active = item?.id === id
      if (!edge && !active) return
      const color = active ? [255, 180, 48] : [57, 232, 206],
        alpha = edge ? 0.94 : 0.3
      for (let k = 0; k < 3; k++) d[i * 4 + k] = d[i * 4 + k] * (1 - alpha) + alpha * color[k]
    })
    ctx.putImageData(layer, 0, 0)
  }, [pixels, labels, width, height, item, show, rows])
  return (
    <div className="work-grid">
      <Review
        title="对象复核"
        analyses={[
          {
            title: '对象分布',
            panel: <ObjectDistribution rows={rows} edges={edges} pixels={width * height} scope={scope} />,
          },
        ]}
        read={() => {
          return {
            scope,
            columns: ['对象', '位置', '面积 (px²)', '平均灰度 (8 bit)', '中心 X (px)', '中心 Y (px)'],
            rows: rows.map((o) => ({
              cells: ['#' + o.id, edges.has(o.id) ? '触及边缘' : '视野内', o.area, o.mean, o.x, o.y],
              current: item?.id === o.id,
              locate: () => {
                select(o.id)
                overlay(true)
                table.current
                  ?.querySelector('[data-object="' + o.id + '"]')
                  ?.scrollIntoView({ block: 'center' })
              },
            })),
          }
        }}
      />
      <section className="panel">
        <header>
          视野 · {width} × {height}
          <button aria-pressed={show} onClick={() => overlay(!show)}>
            对象轮廓
          </button>
        </header>
        <div className="tools">
          {mask ? (
            <span>按标签编号统计</span>
          ) : (
            <>
              <label>
                灰度阈值
                <input
                  type="range"
                  min="0"
                  max="255"
                  value={threshold}
                  onChange={(e) => adjust(+e.target.value)}
                />
                {threshold}
              </label>
              <button onClick={() => adjust(otsu(gray))}>Otsu 自动阈值</button>
            </>
          )}
          <label>
            最小面积
            <input
              type="number"
              value={minArea}
              min="1"
              step="1"
              style={{ width: 76 }}
              onChange={(e) => setArea(Math.max(1, Math.ceil(+e.target.value)))}
            />
            px²
          </label>
        </div>
        <div className="microscope">
          <canvas
            width={width}
            height={height}
            ref={canvas}
            style={{ '--image-ratio': width / height } as React.CSSProperties}
            aria-label="图像测量视野"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              const x = Math.floor(((e.clientX - r.left) * width) / r.width),
                y = Math.floor(((e.clientY - r.top) * height) / r.height)
              const id = labels[y * width + x]
              if (rows.some((o) => o.id === id)) {
                select(id)
                table.current
                  ?.querySelector('[data-object="' + id + '"]')
                  ?.scrollIntoView({ block: 'nearest' })
              }
            }}
          />
        </div>
        <div className="metrics trace-values">
          <div>
            对象数<strong>{rows.length}</strong>
          </div>
          {item && (
            <>
              <div>
                选中对象<strong>#{item.id}</strong>
              </div>
              <div>
                面积 · px²<strong>{item.area}</strong>
              </div>
              <div>
                平均灰度<strong>{item.mean.toFixed(2)}</strong>
              </div>
            </>
          )}
        </div>
      </section>
      <section className="panel">
        <header>对象测量</header>
        <div className="scroll" ref={table}>
          <table>
            <thead>
              <tr>
                <th>对象</th>
                <th>面积</th>
                <th>均值</th>
                <th>中心坐标</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr
                  key={o.id}
                  data-object={o.id}
                  aria-selected={o.id === item?.id}
                  onClick={() => select(o.id)}
                >
                  <td>
                    <button onClick={() => select(o.id)}>#{o.id}</button>
                  </td>
                  <td>{o.area}</td>
                  <td>{o.mean.toFixed(2)}</td>
                  <td>
                    {o.x.toFixed(1)}, {o.y.toFixed(1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="trace-tip">
          {mask ? '0 为背景，同一标签计为一个对象。' : '亮于阈值的像素按八邻域连通，结果仅供图像复核。'}
          均值基于 8 位显示灰度。
        </p>
      </section>
    </div>
  )
}
function ObjectDistribution({
  rows,
  edges,
  pixels,
  scope,
}: {
  rows: ObjectStats[]
  edges: Set<number>
  pixels: number
  scope: string
}) {
  const [area, setArea] = useState(true)
  const [exclude, setExclude] = useState(false)
  const included = exclude ? rows.filter((o) => !edges.has(o.id)) : rows
  const count = rows.filter((o) => edges.has(o.id)).length
  return (
    <Distribution
      controls={
        <>
          <label>
            对象指标
            <select value={area ? 'area' : 'gray'} onChange={(e) => setArea(e.target.value === 'area')}>
              <option value="area">面积 (px²)</option>
              <option value="gray">对象平均灰度 (8 bit)</option>
            </select>
          </label>
          <label>
            <input type="checkbox" checked={exclude} onChange={(e) => setExclude(e.target.checked)} />
            排除触及边缘的对象（{count}）
          </label>
        </>
      }
      values={included.map((o) => (area ? o.area : o.mean))}
      metric={area ? '面积 (px²)' : '对象平均灰度 (8 bit)'}
      coverage={(100 * included.reduce((sum, o) => sum + o.area, 0)) / pixels}
      scope={scope + ' · ' + (exclude ? '排除触边对象' : '含触边对象')}
    />
  )
}
