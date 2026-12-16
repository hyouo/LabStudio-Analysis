import { useState, type ReactNode } from 'react'
import { AnalysisResult } from './Analysis'
import { describe, histogram } from './statistics'
import { display } from './review-table'

export function Distribution({
  controls,
  values,
  scope,
  metric,
  coverage,
}: {
  controls: ReactNode
  values: number[]
  scope: string
  metric: string
  coverage?: number
}) {
  const [bins, change] = useState(10)
  const rows = histogram(values, bins)
  const max = Math.max(1, ...rows.map((r) => r.count))
  const d = describe(values)
  return (
    <AnalysisResult
      controls={
        <>
          {controls}
          <label>
            区间数
            <select value={bins} onChange={(e) => change(+e.target.value)}>
              {[5, 10, 15, 20, 30].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        </>
      }
      summary={[
        ['有效数', d.n],
        ['均值', d.mean],
        ['样本 SD', d.sd],
        ['中位数', d.median],
        ['Q1', d.q1],
        ['Q3', d.q3],
        ...(coverage === undefined ? [] : [['视野覆盖 (%)', coverage] as const]),
      ]}
      chart={
        rows.length > 0 && (
          <div className="bin-plot" role="img" aria-label={metric + '频数分布'}>
            <div>
              {rows.map(({ low, high, count }, i) => (
                <div
                  key={i}
                  title={display(low) + ' – ' + display(high) + ' · ' + count + ' 条'}
                  style={{ height: (100 * count) / max + '%' }}
                >
                  <span>{count}</span>
                </div>
              ))}
            </div>
            <footer>
              <span>{display(d.min)}</span>
              {metric}
              <span>{display(d.max)}</span>
            </footer>
          </div>
        )
      }
      note="各区间包含下限，不含上限。末区间包含最大值。所有读数相同时只列一个区间。"
      sheet={{
        scope:
          scope +
          ' · ' +
          metric +
          ' · ' +
          rows.length +
          ' 个区间' +
          (coverage === undefined ? '' : ' · 视野覆盖 ' + display(coverage) + '%'),
        columns: ['区间', '下限', '上限', '频数', '占比 (%)', '累计占比 (%)'],
        rows: rows.map(({ low, high, count }, i) => ({
          cells: [
            i + 1,
            low,
            high,
            count,
            (100 * count) / d.n,
            (100 * rows.slice(0, i + 1).reduce((s, r) => s + r.count, 0)) / d.n,
          ],
        })),
      }}
    />
  )
}
