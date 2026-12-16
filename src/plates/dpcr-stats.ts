import { describe } from '../statistics.ts'
import type { PartitionWell } from './dpcr-model'

// Score interval for a binomial proportion without continuity correction. Return percentages.
export function positiveShare(positive: number, negative: number) {
  const n = positive + negative
  if (n === 0) return { n, percent: undefined, low: undefined, high: undefined }
  const z = 1.959963984540054
  const p = positive / n
  const center = positive + (z * z) / 2
  const radius = z * Math.sqrt(positive * (1 - p) + (z * z) / 4)
  return {
    n,
    percent: 100 * p,
    low: positive === 0 ? 0 : (100 * (center - radius)) / (n + z * z),
    high: negative === 0 ? 100 : (100 * (center + radius)) / (n + z * z),
  }
}

function named(s: string | undefined) {
  return s && !/^(?:unknown|unassigned|unnamed|n\/?a|none|null|nan|未命名|未标注|未知|[-—]+)$/i.test(s)
}

export function proportionGroups(wells: PartitionWell[], pooled: boolean) {
  type Group = {
    ids: string[]
    channel: number
    sample?: string
    target?: string
    acquired: number
    counts?: { positive: number; negative: number }
    statuses: Set<string>
  }
  const groups = new Map<string, Group>()
  for (const well of wells) {
    for (const channel of well.channels) {
      const report = well.reports.get(channel)
      const sample = report?.sample || well.sample
      const target = report?.target || (channel === 1 ? well.target : undefined)
      const shared = pooled && report && named(sample) && named(target)
      const key = JSON.stringify(shared ? [channel, sample, target] : [channel, well.id])
      let group = groups.get(key)
      if (!group) {
        group = { ids: [], sample, target, channel, acquired: 0, statuses: new Set() }
        groups.set(key, group)
      }
      group.ids.push(well.id)
      group.acquired += well.rows.length
      if (report) {
        group.counts ??= { positive: 0, negative: 0 }
        group.counts.positive += report.positive
        group.counts.negative += report.negative
        if (report.status) group.statuses.add(report.status)
      }
    }
  }
  return Array.from(groups.values(), (g) => ({
    ...g,
    share: g.counts ? positiveShare(g.counts.positive, g.counts.negative) : undefined,
  }))
}

export function amplitudeStats(wells: PartitionWell[], split: boolean) {
  return wells.flatMap((well) =>
    well.channels.flatMap((channel) => {
      const groups = new Map<string, { seen: number; values: number[] }>()
      for (const row of well.rows) {
        // A QLP call for the first channel does not label the second channel.
        const key = split ? row.cluster || '未分群' : '全部'
        let group = groups.get(key)
        if (!group) {
          group = { seen: 0, values: [] }
          groups.set(key, group)
        }
        group.seen++
        const value = channel === 1 ? row.a : row.b
        if (value !== null) group.values.push(value)
      }
      return Array.from(groups, ([cluster, group]) => {
        const stats = describe(group.values)
        return {
          id: well.id,
          channel,
          cluster,
          seen: group.seen,
          missing: group.seen - stats.n,
          share: (100 * group.seen) / well.rows.length,
          ...stats,
        }
      })
    }),
  )
}
