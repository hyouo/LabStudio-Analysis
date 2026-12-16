import { useState } from 'react'
import { AnalysisResult } from './Analysis'
import { Distribution } from './Distribution'
import { anova, compare, describe, regression } from './statistics'
import { grouped, completePairs, numeric, type DataTable } from './data-table'
import { Boxes, Scatter } from './StatPlots'

type Data = { data: DataTable }
function Column({
  data,
  name,
  value,
  set,
  all,
  group = false,
  exclude,
}: Data & {
  name: string
  value: number
  set: (index: number) => void
  all?: string
  group?: boolean
  exclude?: number
}) {
  return (
    <label>
      {name}
      <select value={value} onChange={(e) => set(+e.target.value)}>
        {(all || value === -1) && (
          <option value={-1} disabled={!all}>
            {all ?? '请选择数值列'}
          </option>
        )}
        {(group ? data.columns.map((_, i) => i) : data.measures)
          .filter((i) => i !== exclude)
          .map((i) => (
            <option key={i} value={i}>
              {data.columns[i]}
            </option>
          ))}
      </select>
    </label>
  )
}
const invalid = '空白和非数值不计入计算，零值保留。'
const missing = (n: number) => (n ? '另有 ' + n + ' 条记录缺分组，未纳入。' : '')
const empty = { columns: ['结果'], rows: [], scope: '请核对所选列与数据范围' }

export function Overview({ data }: Data) {
  const [value, pick] = useState(data.value)
  const [group, by] = useState(data.group)
  const measures = value < 0 ? data.measures.filter((i) => i !== group) : [value]
  const stats = measures.flatMap((i) => {
    const { groups } = grouped(data, i, group)
    return Array.from(groups, ([label, g]) => ({
      label,
      column: data.columns[i],
      missing: g.missing,
      ...describe(g.values),
    }))
  })
  const groups = group >= 0 ? data.columns[group] : '不分组'
  const unlabelled = group >= 0 ? data.rows.filter((r) => !String(r.raw[group] ?? '').trim()).length : 0
  const total = stats.reduce((n, s) => n + s.n, 0)
  const count = stats.reduce((n, s) => n + s.missing, 0)
  const one = stats.length === 1 ? stats[0] : undefined
  return (
    <AnalysisResult
      controls={
        <>
          <Column
            data={data}
            name="数值列"
            value={value}
            set={(i) => {
              pick(i)
              if (i === group) by(-1)
            }}
            all="所有数值列"
          />
          <Column data={data} name="分组列" value={group} set={by} all="不分组" group exclude={value} />
        </>
      }
      summary={
        one
          ? [
              ['有效数', one.n],
              ['缺失或无效', one.missing],
              ['均值', one.mean],
              ['中位数', one.median],
              ['样本 SD', one.sd],
            ]
          : [
              ['纳入记录', data.rows.length - unlabelled],
              ['分组数', measures.length ? stats.length / measures.length : 0],
              ['指标数', measures.length],
              ['有效读数', total],
              ['缺失或无效', count],
            ]
      }
      chart={value >= 0 && stats.length > 0 && stats.length <= 8 && <Boxes stats={stats} />}
      note={
        invalid + missing(unlabelled) + '四分位用线性插值。CV 按样本 SD 除以均值绝对值计算，均值为零时留空。'
      }
      sheet={{
        scope: data.scope + ' · 描述统计 · ' + groups,
        columns: [
          '指标',
          '组别',
          '有效数',
          '缺失或无效',
          '均值',
          '样本 SD',
          '标准误',
          '中位数',
          'Q1',
          'Q3',
          '最小值',
          '最大值',
          'CV (%)',
        ],
        rows: stats.map((s) => ({
          cells: [
            s.column,
            s.label,
            s.n,
            s.missing,
            s.mean,
            s.sd,
            s.sd === undefined ? undefined : s.sd / Math.sqrt(s.n),
            s.median,
            s.q1,
            s.q3,
            s.min,
            s.max,
            s.sd === undefined || !s.mean ? undefined : (s.sd / Math.abs(s.mean)) * 100,
          ],
        })),
      }}
    />
  )
}

export function Frequency({ data }: Data) {
  const [value, pick] = useState(data.value)
  const values = data.rows.map((r) => numeric(r.raw[value])).filter((v) => v !== undefined)
  return (
    <Distribution
      controls={<Column data={data} name="数值列" value={value} set={pick} />}
      values={values}
      metric={data.columns[value]}
      scope={data.scope + ' · 缺失或无效 ' + (data.rows.length - values.length) + ' 条'}
    />
  )
}

export function Comparison({ data }: Data) {
  const [mode, change] = useState(data.category >= 0 ? 'group' : 'columns')
  const [value, pick] = useState(data.value)
  const [other, setOther] = useState(data.second)
  const [group, by] = useState(data.category)
  const [selected, choose] = useState<[string, string]>()
  const paired = mode === 'paired',
    long = mode === 'group'
  const { groups, unlabelled } = grouped(data, value, long ? group : -1)
  const keys = Array.from(groups.keys())
  const first = selected?.[0] ?? keys[0] ?? '',
    second = selected?.[1] ?? keys[1] ?? ''
  const left = long ? first : data.columns[value],
    right = long ? second : data.columns[other]
  const points = paired ? completePairs(data, value, other) : []
  const a = paired ? points.map((p) => p.x) : (groups.get(long ? first : '全部')?.values ?? [])
  const b = paired
    ? points.map((p) => p.y)
    : long
      ? (groups.get(second)?.values ?? [])
      : (grouped(data, other, -1).groups.get('全部')?.values ?? [])
  const sa = describe(a),
    sb = describe(b)
  const problem = long
    ? group < 0 || value === group
      ? '请选择与数值列不同的分组列。'
      : !first || !second || first === second
        ? '请选择两个不同的组。'
        : ''
    : other < 0 || value === other
      ? '请选择两个不同的数值列。'
      : ''
  const test = !problem ? compare(a, b, paired) : undefined
  const name = paired ? '配对 t 检验' : 'Welch t 检验'
  const skipped = long
    ? '其余或无效记录 ' + (data.rows.length - a.length - b.length) + ' 条'
    : paired
      ? '不完整配对 ' + (data.rows.length - a.length) + ' 行'
      : 'A、B 各缺 ' + (data.rows.length - a.length) + '、' + (data.rows.length - b.length) + ' 条'
  const status =
    problem ||
    (!test
      ? a.length < 2 || b.length < 2
        ? '每组至少需要两个有效读数，配对需至少两对。'
        : '标准误为零或超出计算范围，无法检验。'
      : '')
  return (
    <AnalysisResult
      controls={
        <>
          <label>
            数据结构
            <select value={mode} onChange={(e) => change(e.target.value)}>
              <option value="group">独立组 · 分组列</option>
              <option value="columns">独立组 · 两列</option>
              <option value="paired">同一行配对 · 两列</option>
            </select>
          </label>
          <Column
            data={data}
            name={long ? '数值列' : 'A 列'}
            value={value}
            set={(i) => {
              pick(i)
              choose(undefined)
            }}
          />
          {long ? (
            <>
              <Column
                data={data}
                name="分组列"
                value={group}
                set={(i) => {
                  by(i)
                  choose(undefined)
                }}
                group
                all="选择分组列"
              />
              {['A 组', 'B 组'].map((label, i) => (
                <label key={i}>
                  {label}
                  <select
                    value={i ? second : first}
                    onChange={(e) => choose(i ? [first, e.target.value] : [e.target.value, second])}
                  >
                    {keys.map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                </label>
              ))}
            </>
          ) : (
            <Column data={data} name="B 列" value={other} set={setOther} />
          )}
        </>
      }
      summary={
        problem
          ? []
          : [
              ['A 有效数', a.length],
              ['B 有效数', b.length],
              ['均值差 A − B', test?.delta ?? (sa.n && sb.n ? sa.mean! - sb.mean! : undefined)],
              ['双侧 p', test?.p],
            ]
      }
      chart={
        !problem &&
        !paired && (
          <Boxes
            stats={[
              { ...sa, label: left },
              { ...sb, label: right },
            ]}
          />
        )
      }
      note={
        status ? (
          <p className="warning">{status}</p>
        ) : (
          (paired
            ? '按行匹配，只使用两列都有效的配对，假定差值近似正态。'
            : '假定组间独立、各组近似正态，允许方差不等。') +
          '95% 置信区间针对均值差。' +
          (long ? missing(unlabelled) : '')
        )
      }
      sheet={{
        scope:
          data.scope +
          ' · ' +
          name +
          ' · ' +
          (long ? data.columns[value] + ' / ' + (data.columns[group] ?? '') + ' · ' : '') +
          (problem ? '' : skipped),
        columns: [
          'A',
          'B',
          'A 有效数',
          'B 有效数',
          'A 均值',
          'B 均值',
          'A − B',
          '95% 下限',
          '95% 上限',
          '标准误',
          't',
          '自由度',
          '双侧 p',
        ],
        rows: test
          ? [
              {
                cells: [
                  left,
                  right,
                  a.length,
                  b.length,
                  sa.mean,
                  sb.mean,
                  test.delta,
                  test.lower,
                  test.upper,
                  test.se,
                  test.t,
                  test.df,
                  test.p,
                ],
              },
            ]
          : [],
      }}
    />
  )
}

export function Variance({ data }: Data) {
  const [value, pick] = useState(data.value)
  const [group, by] = useState(data.category)
  const { groups, unlabelled } = grouped(data, value, group)
  const sets = [...groups.values()].map((g) => g.values).filter((v) => v.length)
  const test = value !== group ? anova(sets) : undefined
  const n = sets.reduce((s, v) => s + v.length, 0)
  const stats = Array.from(groups, ([label, g]) => ({ label, ...describe(g.values) })).filter((s) => s.n)
  return (
    <AnalysisResult
      controls={
        <>
          <Column data={data} name="数值列" value={value} set={pick} />
          <Column data={data} name="分组列" value={group} set={by} group all="选择分组列" />
        </>
      }
      summary={
        group < 0 || group === value
          ? []
          : [
              ['有效组数', sets.length],
              ['有效数', n],
              ['F', test?.f],
              ['p', test?.p],
              ['η²', test?.eta2],
            ]
      }
      chart={test && stats.length <= 8 && <Boxes stats={stats} />}
      note={
        test ? (
          '假定各组独立、近似正态且方差相等。总体 F 检验不指明具体组间差异。' + missing(unlabelled)
        ) : (
          <p className="warning">请选择不同的数值列和分组列。至少需要两组，组内须有剩余自由度和非零变异。</p>
        )
      }
      sheet={{
        scope:
          data.scope +
          ' · 单因素 ANOVA · ' +
          data.columns[value] +
          ' / ' +
          (data.columns[group] ?? '未分组') +
          ' · ' +
          sets.length +
          ' 组 · ' +
          n +
          ' 条有效 · ' +
          (data.rows.length - n) +
          ' 条未纳入',
        columns: ['变异来源', '平方和', '自由度', '均方', 'F', 'p', 'η²'],
        rows: test
          ? [
              { cells: ['组间', test.between, test.df1, test.between / test.df1, test.f, test.p, test.eta2] },
              {
                cells: [
                  '组内',
                  test.within,
                  test.df2,
                  test.within / test.df2,
                  undefined,
                  undefined,
                  undefined,
                ],
              },
              {
                cells: [
                  '合计',
                  test.within + test.between,
                  n - 1,
                  undefined,
                  undefined,
                  undefined,
                  undefined,
                ],
              },
            ]
          : [],
      }}
    />
  )
}

export function Correlation({ data }: Data) {
  const [x, setX] = useState(data.value),
    [y, setY] = useState(data.second)
  const [detail, expand] = useState(false)
  const pairs = completePairs(data, x, y)
  const fit = x === y ? undefined : regression(pairs)
  const labelX = data.columns[x],
    labelY = data.columns[y]
  const scope =
    data.scope +
    ' · 最小二乘直线 · X = ' +
    labelX +
    ' · Y = ' +
    (labelY ?? '未选择') +
    ' · 缺失或无效 ' +
    (data.rows.length - pairs.length) +
    ' 行'
  const problem =
    x === y || y < 0
      ? '需要两个不同的数值列。'
      : pairs.length < 2
        ? '需要至少两对完整读数。'
        : !fit
          ? 'X 没有变异或超出计算范围。'
          : ''
  const note =
    '按行匹配。蓝点为观测值，橙线为拟合值。p 检验斜率是否为零，95% 区间针对斜率。' +
    (fit?.p === undefined ? '少于三对或残差标准误为零时不报告 p。' : '') +
    (pairs.length > 1800 ? '图中等距显示 1800 对，拟合使用全部有效数据。' : '')
  return (
    <AnalysisResult
      controls={
        <>
          <Column data={data} name="X 列" value={x} set={setX} />
          <Column data={data} name="Y 列" value={y} set={setY} />
          <label>
            <input type="checkbox" checked={detail} onChange={(e) => expand(e.target.checked)} />
            查看逐行残差
          </label>
        </>
      }
      summary={
        problem
          ? []
          : [
              ['完整配对', pairs.length],
              ['Pearson r', fit?.r],
              ['R²', fit?.r2],
              ['斜率', fit?.slope],
              ['双侧 p', fit?.p],
            ]
      }
      chart={fit && <Scatter points={pairs} fit={fit} xLabel={labelX} yLabel={labelY} />}
      note={problem ? <p className="warning">{problem}</p> : note}
      sheet={
        !fit
          ? empty
          : detail
            ? {
                scope: scope + ' · 观测值 − 拟合值',
                columns: ['记录', 'X', 'Y', '拟合值', '残差'],
                rows: pairs.map((p) => ({
                  cells: [p.index, p.x, p.y, fit.predict(p.x), p.y - fit.predict(p.x)],
                })),
              }
            : {
                scope,
                columns: ['完整配对', 'Pearson r', 'R²', '截距', '斜率', '95% 下限', '95% 上限', '双侧 p'],
                rows: [
                  {
                    cells: [
                      pairs.length,
                      fit.r,
                      fit.r2,
                      fit.intercept,
                      fit.slope,
                      fit.lower,
                      fit.upper,
                      fit.p,
                    ],
                  },
                ],
              }
      }
    />
  )
}
