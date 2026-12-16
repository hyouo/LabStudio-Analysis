import { useMemo, useState } from 'react'
import { AnalysisResult } from '../Analysis'
import { compareCq, groupCq, type CqGroup, type GroupBy, type Run, type Trace } from './model'

interface Props {
  data: Run
  active: Trace
  choose: (trace: Trace) => void
  compare?: boolean
}

const groupings: GroupBy[] = ['样品', '孔位', '板行', '板列']

function bySeries(groups: CqGroup[]) {
  const series = new Map<string, CqGroup[]>()
  for (const group of groups) {
    const { target, channel } = group.first
    const key = JSON.stringify([target, channel])
    if (!series.has(key)) series.set(key, [])
    series.get(key)!.push(group)
  }
  return Array.from(series.values(), (members) => {
    const { target, channel } = members[0].first
    const label = (target || '未标注靶标') + ' · ' + (channel || '未标注通道')
    return { label, members }
  })
}

const wells = (g?: CqGroup) => g?.members.map((t) => t.well).join(' ')
const status = (g?: CqGroup) =>
  !g
    ? '无记录'
    : !g.n
      ? g.excluded === g.members.length
        ? '均排除'
        : '无有效值'
      : g.n < g.members.length
        ? '部分有效'
        : '有效'

export function CqAnalysis({ data, active, choose, compare }: Props) {
  const named = data.traces.some((t) => t.sample)
  const [by, setBy] = useState<GroupBy>(named ? '样品' : '孔位')
  const all = useMemo(() => groupCq(data.traces, by), [by, data])
  const series = useMemo(() => bySeries(all), [all])
  const [target, setTarget] = useState(() =>
    compare ? series.findIndex((s) => s.members.some((g) => g.members.includes(active))) : -1,
  )
  const [reference, setReference] = useState(-1)
  const [baseline, setBaseline] = useState('')
  const selected = series[target]
  const ref = series[reference]
  const groups = selected?.members ?? all
  const scope = [data.name, '按' + by, selected?.label ?? '全部靶标与通道'].join(' · ')
  const selectGroup = (
    <>
      <label>
        分组
        <select
          value={by}
          onChange={(e) => {
            setBy(e.target.value as GroupBy)
            setBaseline('')
          }}
        >
          {groupings.map((key) => (
            <option key={key} disabled={key === '样品' && !named}>
              {key}
            </option>
          ))}
          {!compare && <option>整板</option>}
        </select>
      </label>
      <label>
        靶标与通道
        <select
          value={target}
          onChange={(e) => {
            const i = Number(e.target.value)
            if (i === reference) setReference(-1)
            setTarget(i)
            setBaseline('')
          }}
        >
          {!compare && <option value={-1}>全部</option>}
          {series.map((s, i) => (
            <option key={i} value={i}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
    </>
  )
  const locate = (group: CqGroup) => ({
    current: group.members.includes(active),
    locate: () => choose(group.first),
  })
  if (!compare) {
    const excluded = groups.reduce((n, g) => n + g.excluded, 0)
    const missing = groups.reduce((n, g) => n + g.missing, 0)
    const valid = groups.reduce((n, g) => n + g.n, 0)
    const single = by === '孔位'
    const hint =
      by === '样品'
        ? '未命名孔单独列出。'
        : by === '整板'
          ? '按靶标和通道分别汇总，不区分样品。'
          : '同一行或列会合并不同样品，请核对板图。'
    return (
      <AnalysisResult
        controls={selectGroup}
        summary={[
          [single ? '孔记录' : by === '整板' ? '靶标与通道组合' : by + '分组', groups.length],
          ['有效 Cq', valid],
          ['未报告', missing],
          ['已排除', excluded],
        ]}
        note={
          single
            ? '显示每孔的来源值。选择板行、板列或整板可查看均值、标准差和极差。'
            : hint + '仅统计有效 Cq，SD 为样本标准差。定位优先跳到首个有效孔。'
        }
        sheet={{
          scope: scope + ' · 来源 Cq（循环） · 未报告与已排除不计入',
          columns: single
            ? ['孔位', '靶标', '通道', '有效孔', '来源 Cq', '样品', '状态']
            : [
                by === '整板' ? '范围' : by,
                '靶标',
                '通道',
                '有效孔',
                'Cq 均值',
                'SD',
                '中位数',
                '极差',
                '未报告',
                '已排除',
                '最小值',
                '最大值',
                '全部孔位',
              ],
          rows: groups.map((g) => ({
            ...locate(g),
            cells: single
              ? [
                  g.name,
                  g.first.target,
                  g.first.channel,
                  g.n,
                  g.first.cq,
                  g.first.sample,
                  g.n ? '有效' : g.excluded ? '已排除' : '未报告',
                ]
              : [
                  g.name || '未命名 · ' + g.first.well,
                  g.first.target,
                  g.first.channel,
                  g.n,
                  g.mean,
                  g.sd,
                  g.median,
                  g.n > 1 ? g.max! - g.min! : undefined,
                  g.missing,
                  g.excluded,
                  g.min,
                  g.max,
                  wells(g),
                ],
          })),
        }}
      />
    )
  }

  const pairs = compareCq(groups, ref?.members)
  const valid = pairs.filter((p) => p.value !== undefined)
  const base = valid.find((p) => p.name === baseline)
  const unnamed =
    by === '样品' ? [...groups, ...(ref?.members ?? [])].reduce((n, g) => n + (g.name ? 0 : 1), 0) : 0
  const delta = ref ? 'ΔCq' : 'Cq'
  const formula = ref ? 'ΔCq = 所选靶标均值 − 参考靶标均值' : '按组比较来源 Cq 均值'
  const hint = base
    ? (ref ? 'ΔΔCq' : '与基准差值') + ' = 各组 ' + delta + ' − 基准组 ' + delta + '。'
    : ref
      ? '可再选基准组计算 ΔΔCq。'
      : '选基准组计算差值。'
  const controls = (
    <>
      {selectGroup}
      {series.length > 1 && (
        <label>
          参考靶标
          <select
            value={reference}
            onChange={(e) => {
              setReference(Number(e.target.value))
              setBaseline('')
            }}
          >
            <option value={-1}>无</option>
            {series.map((s, i) => (
              <option key={i} disabled={i === target} value={i}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        基准组
        <select value={baseline} onChange={(e) => setBaseline(e.target.value)}>
          <option value="">未选择</option>
          {valid.map((p) => (
            <option key={p.name}>{p.name}</option>
          ))}
        </select>
      </label>
    </>
  )
  return (
    <AnalysisResult
      controls={controls}
      summary={[
        [ref ? '配对有效' : '有效组', valid.length],
        ['缺记录或无有效值', pairs.length - valid.length],
        ...(unnamed ? [['未命名孔', unnamed] as [string, number]] : []),
        ['基准组 ' + delta, base?.value],
      ]}
      note={formula + '。' + hint + (unnamed ? '未命名孔不配对。' : '') + '排除孔与缺失值不参与计算。'}
      sheet={{
        scope: [
          scope,
          '参考 ' + (ref?.label ?? '无'),
          '基准组 ' + (base?.name ?? '无'),
          formula + '（循环）',
        ].join(' · '),
        columns: [
          by,
          'Cq 均值',
          ...(ref ? ['参考均值', 'ΔCq'] : []),
          ...(base ? [ref ? 'ΔΔCq' : '与基准差值'] : []),
          '有效孔',
          '状态',
          ...(ref ? ['参考有效孔', '参考状态'] : []),
          '全部孔位',
          ...(ref ? ['参考全部孔位'] : []),
        ],
        rows: pairs.map(({ name, left, right, value }) => ({
          ...locate(left ?? right!),
          cells: [
            name,
            left?.mean,
            ...(ref ? [right?.mean, value] : []),
            ...(base ? [value === undefined ? undefined : value - base.value!] : []),
            left?.n,
            status(left),
            ...(ref ? [right?.n, status(right)] : []),
            wells(left),
            ...(ref ? [wells(right)] : []),
          ],
        })),
      }}
    />
  )
}
