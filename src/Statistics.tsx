import { useEffect, useState } from 'react'
import { AnalysisMethods } from './Analysis'
import { Review } from './Review'
import { prepare, type DataTable, type SourceTable } from './data-table'
import { delimited } from './delimited'
import { readWorkbook } from './workbook'
import { Overview, Frequency, Comparison, Variance, Correlation } from './StatMethods'
import './statistics.css'

export default function Statistics({ files }: { files: File[] }) {
  const [sheets, setSheets] = useState<SourceTable[]>([])
  const [error, fail] = useState('')
  const [active, pick] = useState(0)
  const file = files[0]
  useEffect(() => {
    let live = true
    async function load() {
      const tables = /\.xlsx$/i.test(file.name)
        ? await readWorkbook(file)
        : [{ name: '文本表格', rows: delimited(await file.text()) }]
      if (!tables.length) throw Error('没有找到工作表。')
      if (live) setSheets(tables)
    }
    load().catch((e) => {
      if (live) fail(e.message)
    })
    return () => {
      live = false
    }
  }, [file])
  if (error)
    return (
      <p className="error" role="alert">
        {error}
      </p>
    )
  if (!sheets.length) return <p role="status">正在读取数据表…</p>
  return (
    <Worksheet
      key={active}
      file={file.name}
      table={sheets[active]}
      picker={
        sheets.length > 1 && (
          <label>
            工作表
            <select value={active} onChange={(e) => pick(+e.target.value)}>
              {sheets.map(({ name }, i) => (
                <option key={i} value={i}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )
      }
    />
  )
}

function Worksheet({ file, table, picker }: { file: string; table: SourceTable; picker: React.ReactNode }) {
  const [header, setHeader] = useState(1)
  const data = prepare(table, header)
  return (
    <>
      <div className="tools sheet-options">
        {picker}
        <label>
          表头行
          <input
            type="number"
            min={0}
            max={table.rows.length}
            value={header}
            onChange={(e) => setHeader(Math.min(table.rows.length, Math.max(0, Math.trunc(+e.target.value))))}
          />
        </label>
        <span>0 表示无表头</span>
        <span>
          {data.rows.length} 条记录 · {data.columns.length} 列 · {data.measures.length} 列含数值
        </span>
      </div>
      <Review
        title="原始表格"
        read={() => ({
          scope: data.scope,
          columns: ['记录', ...data.columns],
          rows: data.rows.map(({ raw, index }) => ({
            cells: [index, ...data.columns.map((_, i) => raw[i] ?? undefined)],
          })),
        })}
      />
      {!data.measures.length ? (
        <div className="warning" role="alert">
          表头下未找到有效数值。请核对原始表格、工作表和表头行。
        </div>
      ) : (
        <Methods key={header} file={file} data={data} />
      )}
    </>
  )
}

function Methods({ file, data }: { file: string; data: DataTable }) {
  return (
    <div className="panel review-dialog stats-panel">
      <AnalysisMethods
        files={file}
        close={() => {}}
        views={[
          { title: '描述统计', panel: <Overview data={data} /> },
          { title: '频数分布', panel: <Frequency data={data} /> },
          { title: '两组比较', panel: <Comparison data={data} /> },
          { title: '方差分析', panel: <Variance data={data} /> },
          { title: '相关与回归', panel: <Correlation data={data} /> },
        ]}
      />
    </div>
  )
}
