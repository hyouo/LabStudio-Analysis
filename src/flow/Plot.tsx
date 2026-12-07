import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import type { Axis, Gate } from './fcs'
import { computeNiceTicks } from '../niceTicks'

export const number = (v: number) => v.toLocaleString('en-US', { maximumSignificantDigits: 5 })

function ticks(min: number, max: number, transform: (v: number) => number, asinh: boolean) {
  if (asinh) {
    const values = [0]
    for (
      let p = Math.floor(Math.log10(Math.min(150, max - min)));
      p <= Math.ceil(Math.log10(Math.max(Math.abs(min), Math.abs(max))));
      p++
    ) {
      const value = 10 ** p
      values.push(value, -value)
    }
    return values
      .filter((v) => v >= min && v <= max)
      .sort((a, b) => a - b)
      .filter((v, i, arr) => !i || transform(v) - transform(arr[i - 1]) > 0.12)
  }
  return computeNiceTicks(min, max, { fixedDomain: true, targetCount: 5 }).ticks
}

function scale(min: number, max: number, asinh: boolean) {
  const forward = asinh ? (v: number) => Math.asinh(v / 150) : (v: number) => v
  const backward = asinh ? (v: number) => 150 * Math.sinh(v) : (v: number) => v
  const a = forward(min),
    b = forward(max)
  const padding = (b - a || 1) * 0.026
  const start = a - padding,
    span = b - a + 2 * padding
  const pos = (v: number) => (forward(v) - start) / span
  const value = (t: number) => backward(start + span * t)
  const labels = ticks(value(0), value(1), pos, asinh)
  return { pos, value, ticks: labels.length >= 2 ? labels : [value(0.1), value(0.5), value(0.9)] }
}
type Point = { x: number; y: number }
function at(e: PointerEvent<HTMLCanvasElement>): Point {
  const r = e.currentTarget.getBoundingClientRect()
  const unit = (v: number) => Math.max(0, Math.min(1, v))
  return { x: unit((e.clientX - r.left) / r.width), y: unit(1 - (e.clientY - r.top) / r.height) }
}
function label(v: number) {
  const a = Math.abs(v)
  return a >= 1e6 ? number(v / 1e6) + 'M' : a >= 1e3 ? number(v / 1e3) + 'k' : number(v)
}

interface Props {
  x: Axis
  y: Axis
  xName: string
  yName: string
  asinh: boolean
  density: boolean
  gate?: Gate
  zoom?: Gate
  onGate: (gate: Gate) => void
}

export function Plot({ x, y, xName, yName, asinh, density, gate, zoom, onGate }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [drag, setDrag] = useState<{ start: Point; end: Point }>()
  const sx = useMemo(() => scale(zoom?.left ?? x.min, zoom?.right ?? x.max, asinh), [x, zoom, asinh])
  const sy = useMemo(() => scale(zoom?.low ?? y.min, zoom?.high ?? y.max, asinh), [y, zoom, asinh])
  useEffect(() => {
    const el = canvas.current!
    const ctx = el.getContext('2d')!
    const width = 360,
      height = 260
    const bin = new Uint32Array(width * height)
    let max = 1
    for (let i = 0; i < x.values.length; i++) {
      const u = Math.floor(sx.pos(x.values[i]) * width)
      const v = Math.floor((1 - sy.pos(y.values[i])) * height)
      if (u >= 0 && v >= 0 && u < width && v < height) max = Math.max(max, ++bin[v * width + u])
    }
    ctx.clearRect(0, 0, el.width, el.height)
    const colors = [
      '#8eb6d5',
      '#4b93ca',
      '#2176bb',
      '#12689c',
      '#088394',
      '#119b7f',
      '#8fba51',
      '#e7ab23',
      '#cd6028',
    ]
    for (let i = 0; i < bin.length; i++) {
      if (!bin[i]) continue
      const t = Math.log(bin[i]) / Math.log(Math.max(2, max))
      ctx.fillStyle = density ? colors[Math.round(t * (colors.length - 1))] : '#1876acaa'
      ctx.fillRect((i % width) * 3, Math.floor(i / width) * 3, 3, 3)
    }
  }, [x, y, sx, sy, density])

  function bounds(start: Point, end: Point) {
    return {
      left: sx.value(Math.min(start.x, end.x)),
      right: sx.value(Math.max(start.x, end.x)),
      low: sy.value(Math.min(start.y, end.y)),
      high: sy.value(Math.max(start.y, end.y)),
    }
  }
  const box = drag ? bounds(drag.start, drag.end) : gate
  return (
    <div className="flow-plot">
      <div className="flow-frame">
        {sx.ticks.map((v) => (
          <span key={v} className="flow-xtick" style={{ left: sx.pos(v) * 100 + '%' }}>
            {label(v)}
          </span>
        ))}
        {sy.ticks.map((v) => (
          <span key={v} className="flow-ytick" style={{ bottom: sy.pos(v) * 100 + '%' }}>
            {label(v)}
          </span>
        ))}
        <b className="flow-x">{xName}</b>
        <b className="flow-y">{yName}</b>
        <canvas
          ref={canvas}
          width={1080}
          height={780}
          aria-label={xName + ' 与 ' + yName + ' 事件分布'}
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return
            const point = at(e)
            e.currentTarget.setPointerCapture(e.pointerId)
            setDrag({ start: point, end: point })
          }}
          onPointerMove={(e) => {
            if (e.isPrimary && drag) setDrag({ ...drag, end: at(e) })
          }}
          onPointerCancel={() => setDrag(undefined)}
          onLostPointerCapture={() => setDrag(undefined)}
          onPointerUp={(e) => {
            if (!e.isPrimary || !drag) return
            const { start } = drag,
              end = at(e)
            setDrag(undefined)
            if (Math.abs(start.x - end.x) > 0.005 && Math.abs(start.y - end.y) > 0.005)
              onGate(bounds(start, end))
          }}
        />
        {box && (
          <div
            className="flow-gate"
            style={{
              left: sx.pos(box.left) * 100 + '%',
              right: (1 - sx.pos(box.right)) * 100 + '%',
              top: (1 - sy.pos(box.high)) * 100 + '%',
              bottom: sy.pos(box.low) * 100 + '%',
            }}
          />
        )}
      </div>
    </div>
  )
}
