import { describe } from '../statistics.ts'
import type { Axis } from './fcs'

export function channelStats(axis: Axis, rows?: Uint32Array) {
  const selected = rows && Float64Array.from(rows, (i) => axis.values[i])
  return { full: describe(axis.values), gated: selected && describe(selected) }
}

// Share exact boundaries between both populations and the exported interval table.
export function histogram(axis: Axis, bins: number, asinh: boolean, rows?: Uint32Array) {
  const { min, max, values } = axis
  const lo = asinh ? Math.asinh(min / 150) : min
  const hi = asinh ? Math.asinh(max / 150) : max
  const edges = [min]
  for (let i = 1; i < bins; i++) {
    const x = lo + (hi - lo) * (i / bins)
    const v = asinh ? Math.sinh(x) * 150 : x
    if (v > edges[edges.length - 1] && v < max) edges.push(v)
  }
  edges.push(max)
  const count = (indices?: Uint32Array) => {
    const total = indices?.length ?? values.length
    const counts = new Float64Array(edges.length - 1)
    for (let i = 0; i < total; i++) {
      const value = values[indices ? indices[i] : i]
      let left = 0,
        right = counts.length
      while (right - left > 1) {
        const middle = Math.floor((left + right) / 2)
        if (value >= edges[middle]) left = middle
        else right = middle
      }
      counts[left]++
    }
    let cumulative = 0
    return Array.from(counts, (n) => {
      cumulative += n
      return {
        n,
        share: total ? (100 * n) / total : undefined,
        cumulative: total ? (100 * cumulative) / total : undefined,
      }
    })
  }
  const full = count(),
    selected = rows && count(rows)
  return full.map((all, i) => ({ left: edges[i], right: edges[i + 1], all, gated: selected?.[i] }))
}
