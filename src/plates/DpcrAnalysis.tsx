import { useMemo, useState } from 'react'
import { AnalysisResult } from '../Analysis'
import type { PartitionWell } from './dpcr-model'
import { amplitudeStats, proportionGroups } from './dpcr-stats'

type Selection = {
  wells: PartitionWell[]
  current: string
  channel?: number
  choose: (next: { id: string; channel: number }) => void
}

function ChannelSelect({
  wells,
  value,
  onChange,
}: {
  wells: PartitionWell[]
  value: number
  onChange: (n: number) => void
}) {
  const channels = [...new Set(wells.flatMap((w) => w.channels))].sort()
  return channels.length > 1 ? (
    <label>
      通道
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        <option value={0}>全部通道</option>
        {channels.map((c) => (
          <option value={c} key={c}>
            通道 {c}
          </option>
        ))}
      </select>
    </label>
  ) : null
}

export function PositiveRatios({ wells, current, channel, choose }: Selection) {
  const [mode, setMode] = useState('逐孔')
  const [active, setActive] = useState(0)
  const reportOnly = !wells[0].rows.length
  const pooled = mode === '按样品合并'
  const groups = proportionGroups(wells, pooled).filter((g) => !active || active === g.channel)
  const assessed = groups.filter((g) => g.share?.n)
  const rows = groups.map((g) => ({
    cells: [
      g.ids.join(' / '),
      g.channel,
      g.sample,
      g.target,
      g.share?.percent,
      g.share?.low,
      g.share?.high,
      g.share?.n,
      g.counts?.positive,
      g.counts?.negative,
      ...(reportOnly ? [] : [g.acquired, g.share ? g.acquired - g.share.n : undefined]),
      g.share ? (g.share.n ? [...g.statuses].join(' / ') || '已判读' : '无有效分区') : '无对应报告',
    ],
    current: g.ids.includes(current) && (!channel || channel === g.channel),
    locate: () => choose({ id: g.ids[0], channel: g.channel }),
  }))
  return (
    <AnalysisResult
      controls={
        <>
          <label>
            分组
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option>逐孔</option>
              <option>按样品合并</option>
            </select>
          </label>
          <ChannelSelect wells={wells} value={active} onChange={setActive} />
        </>
      }
      summary={[
        ['涉及孔位', new Set(groups.flatMap((g) => g.ids)).size],
        ['可计算组数', assessed.length],
        ['无有效分区', groups.filter((g) => g.share?.n === 0).length],
        ['无对应报告', groups.filter((g) => !g.share).length],
      ]}
      note={
        pooled
          ? '同名样品、靶标与通道按分区数合并，缺少名称或报告时单列。Wilson 95% 区间假设分区独立，不含孔间变异。定位到首孔。'
          : '有效数为来源阳性与阴性之和，阳性比例以有效数为分母。Wilson 95% 区间按分区独立计算。双通道共享同一孔的分区。'
      }
      sheet={{
        scope: [mode, active ? '通道 ' + active : '全部通道', '阳性 / 有效分区 · Wilson 95% 区间'].join(
          ' · ',
        ),
        columns: [
          '孔位',
          '通道',
          '样品',
          '靶标',
          '阳性 (%)',
          '下限 (%)',
          '上限 (%)',
          '有效数',
          '阳性数',
          '阴性数',
          ...(reportOnly ? [] : ['采集数', '未计入']),
          '报告状态',
        ],
        rows,
      }}
    />
  )
}

export function Amplitudes({ wells, current, channel, choose }: Selection) {
  const [mode, setMode] = useState('逐孔')
  const [active, setActive] = useState(0)
  const stats = useMemo(() => amplitudeStats(wells, mode === '来源分群'), [wells, mode])
  const groups = stats.filter((g) => !active || active === g.channel)
  const rows = groups.map((g) => ({
    cells: [
      g.id,
      g.channel,
      g.cluster,
      g.seen,
      g.share,
      g.n,
      g.missing,
      g.median,
      g.q1,
      g.q3,
      g.mean,
      g.sd,
      g.min,
      g.max,
    ],
    current: g.id === current && (!channel || channel === g.channel),
    locate: () => choose({ id: g.id, channel: g.channel }),
  }))
  return (
    <AnalysisResult
      controls={
        <>
          <label>
            分组
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option>逐孔</option>
              <option>来源分群</option>
            </select>
          </label>
          <ChannelSelect wells={wells} value={active} onChange={setActive} />
        </>
      }
      summary={[
        ['涉及孔位', new Set(groups.map((g) => g.id)).size],
        ['通道数', new Set(groups.map((g) => g.channel)).size],
        ['有效振幅读数', groups.reduce((n, g) => n + g.n, 0)],
        ['缺失读数', groups.reduce((n, g) => n + g.missing, 0)],
      ]}
      note="分群使用原始 Cluster，不推断阳性。各通道独立统计，组占比按本孔采集数计算。缺失振幅不参加分位数、均值和样本 SD 计算。"
      sheet={{
        scope: [mode, active ? '通道 ' + active : '全部通道', '原始振幅 · 含所有采集分区'].join(' · '),
        columns: [
          '孔位',
          '通道',
          '分群',
          '分区数',
          '组占比 (%)',
          '有效读数',
          '缺失',
          '中位数',
          'Q1',
          'Q3',
          '均值',
          'SD',
          '最小值',
          '最大值',
        ],
        rows,
      }}
    />
  )
}
