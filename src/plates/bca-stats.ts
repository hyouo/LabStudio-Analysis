import { describe } from '../statistics.ts'

export type Well = {
  id: string
  od: number
  role?: string
  name?: string
  standard?: number
  dilution?: number
}

export function fitBca(rows: Well[]) {
  const blanks = rows.filter((w) => w.role === 'blank')
  const std = rows.filter((w) => w.role === 'std')
  if (!blanks.length || new Set(std.map((w) => w.standard)).size < 2) return
  const blank = describe(blanks.map((w) => w.od)).mean!
  const pairs = std.map((w) => ({ id: w.id, od: w.od, x: w.od - blank, y: w.standard! }))
  const xs = pairs.map((p) => p.x)
  const x0 = describe(xs).mean!,
    y0 = describe(pairs.map((p) => p.y)).mean!
  const xx = pairs.reduce((s, p) => s + (p.x - x0) ** 2, 0)
  const yy = pairs.reduce((s, p) => s + (p.y - y0) ** 2, 0)
  const xy = pairs.reduce((s, p) => s + (p.x - x0) * (p.y - y0), 0)
  if (xx <= 0 || yy <= 0 || xy <= 0) return
  const slope = xy / xx,
    offset = y0 - slope * x0
  const r2 = Math.min(1, (xy / Math.sqrt(xx)) ** 2 / yy)
  if (![slope, offset, r2].every(Number.isFinite)) return
  const predict = (x: number) => offset + slope * x
  const min = Math.min(...xs),
    max = Math.max(...xs)
  const points = pairs.map((p) => {
    const predicted = predict(p.x)
    return {
      ...p,
      predicted,
      residual: p.y - predicted,
      recovery: p.y > 0 ? (100 * predicted) / p.y : undefined,
    }
  })
  const rmse = Math.sqrt(points.reduce((s, p) => s + p.residual ** 2, 0) / points.length)

  const readings = rows
    .filter((w) => w.role === 'sample')
    .map((w) => {
      const x = w.od - blank
      const estimated = predict(x)
      const range = x < min ? '低于范围' : x > max ? '高于范围' : '标准区间'
      return {
        id: w.id,
        name: w.name!,
        od: w.od,
        x,
        estimated,
        dilution: w.dilution!,
        value: estimated * w.dilution!,
        range,
      }
    })
  const groups = new Map<string, typeof readings>()
  for (const w of readings) {
    const group = groups.get(w.name) ?? []
    group.push(w)
    groups.set(w.name, group)
  }
  const samples = Array.from(groups, ([name, wells]) => {
    const { mean: avg, sd } = describe(wells.map((w) => w.value))
    const outside = wells.filter((w) => w.range !== '标准区间').length
    return {
      name,
      ids: wells.map((w) => w.id),
      avg,
      sd,
      cv: sd !== undefined && avg !== undefined && avg > 0 ? (100 * sd) / avg : undefined,
      extrapolated: outside > 0,
      outside,
    }
  })
  return { blank, points, slope, offset, predict, r2, rmse, min, max, samples, readings }
}

export type Fit = NonNullable<ReturnType<typeof fitBca>>

export function plateStats(wells: Well[], mode: string) {
  const groups = new Map<string, Well[]>()
  for (const w of wells) {
    const name = mode === '行' ? w.id[0] : mode === '列' ? w.id.slice(1) : '全板'
    const entries = groups.get(name) ?? []
    entries.push(w)
    groups.set(name, entries)
  }
  return Array.from(groups, ([name, entries]) => ({
    name,
    ids: entries.map((w) => w.id),
    ...describe(entries.map((w) => w.od)),
  }))
}
