export type Point = [number, number]
export interface Trace {
  well: string
  sample: string
  target: string
  channel: string
  cq?: number
  tm?: number
  excluded?: boolean
  amp: Point[]
  melt: Point[]
}

export interface Run {
  name: string
  columns: number
  traces: Trace[]
}

export const label = (row: number, column: number) =>
  String.fromCharCode(65 + row) + String(column + 1).padStart(2, '0')

export function wellName(raw: string) {
  const found = /^([A-P])0?([1-9]|1\d|2[0-4])$/i.exec(raw)
  return found ? found[1].toUpperCase() + found[2].padStart(2, '0') : ''
}

export function finite(value: string, where: string) {
  if (!value || !Number.isFinite(Number(value))) throw Error(where + ' 缺少有效读数。')
  return Number(value)
}

export function reported(value: string, well: string) {
  if (/^(?:|-1(?:\.0+)?|nan|n\/a|undetermined|no ct|not detected)$/i.test(value)) return
  return finite(value, well)
}

export function ordered(points: Point[], well: string) {
  points.sort((a, b) => a[0] - b[0])
  if (points.some(([x], i) => i > 0 && x === points[i - 1][0])) throw Error(well + ' 存在重复的观测坐标。')
  return points
}

export function run(name: string, traces: Trace[], columns?: number): Run {
  if (!traces.length) throw Error('未找到可显示的 qPCR 孔记录。')
  const seen = new Set<string>()
  for (const t of traces) {
    const key = JSON.stringify([t.well, t.channel, t.target])
    if (seen.has(key)) throw Error(t.well + ' 同一通道与靶标出现重复记录。')
    seen.add(key)
  }
  const large = traces.some((t) => t.well[0] > 'H' || Number(t.well.slice(1)) > 12)
  if (large && columns === 12) throw Error('记录超出 96 孔板范围。')
  return {
    name,
    columns: columns ?? (large ? 24 : 12),
    traces: traces.sort((a, b) => a.well.localeCompare(b.well)),
  }
}

export function derivative(points: Point[]): Point[] {
  return points.slice(1).map(([x, y], i) => [(x + points[i][0]) / 2, (points[i][1] - y) / (x - points[i][0])])
}

export function mainPeak(points: Point[]) {
  if (points.length < 3) return
  const max = points.reduce((a, p) => Math.max(a, p[1]), 0)
  if (max <= 0) return
  const peaks = points
    .map((p, i) => (Math.abs(p[1] - max) <= Math.max(1, max) * 1e-10 ? i : -1))
    .filter((i) => i >= 0)
  const first = peaks[0],
    last = peaks[peaks.length - 1]
  if (first === 0 || last === points.length - 1 || last - first + 1 !== peaks.length) return
  return (points[first][0] + points[last][0]) / 2
}

export function replicateSummary(traces: Trace[]) {
  const groups = new Map<string, Trace[]>()
  for (const t of traces) {
    if (!t.sample) continue
    const key = JSON.stringify([t.channel, t.target, t.sample])
    const members = groups.get(key) ?? []
    members.push(t)
    groups.set(key, members)
  }
  const results = new Map<Trace, { n: number; mean?: number; sd?: number }>()
  for (const members of groups.values()) {
    const values = members.flatMap((t) => (!t.excluded && t.cq !== undefined ? [t.cq] : []))
    const n = values.length
    const mean = n ? values.reduce((sum, v) => sum + v, 0) / n : undefined
    const sd =
      n > 1 && mean !== undefined
        ? Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (n - 1))
        : undefined
    for (const t of members) results.set(t, { n, mean, sd })
  }
  return results
}
