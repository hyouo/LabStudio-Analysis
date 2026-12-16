import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, ChartColumn, Copy, Crosshair, Download, Search } from 'lucide-react'
import { asTable, display, findRows, type Entry, type Sheet, type Sort } from './review-table'

export const SendToStats = createContext<((table: File) => void) | null>(null)
const pageSize = 50
export function Results({
  title,
  sheet,
  files,
  close,
}: {
  title: string
  sheet: Sheet
  files: string
  close: () => void
}) {
  const transfer = useContext(SendToStats)
  const stem =
    files
      .split(' / ')[0]
      .replace(/\.[^.]+$/, '')
      .slice(0, 80) +
    '-' +
    title
  const canLocate = useMemo(() => sheet.rows.some((row) => row.locate), [sheet.rows])
  const scroll = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>()
  const [page, setPage] = useState(0)
  const [notice, show] = useState('')
  const rows = useMemo(() => findRows(sheet.rows, query, sort), [sheet, query, sort])
  const output = query.trim() ? { ...sheet, scope: sheet.scope + ' · 搜索「' + query.trim() + '」' } : sheet
  const pages = Math.ceil(rows.length / pageSize)
  const start = Math.min(page, Math.max(0, pages - 1)) * pageSize
  useEffect(() => {
    if (page >= pages) setPage(0)
  }, [pages, page])

  useEffect(() => {
    scroll.current?.scrollTo({ top: 0 })
    show('')
  }, [rows, page])
  function locate(row: Entry) {
    if (!row.locate) return
    close()
    row.locate()
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(asTable(output, rows, files))
      show('已复制 ' + rows.length + ' 条，可粘贴到表格')
    } catch {
      show('无法写入剪贴板，请检查系统或浏览器权限。')
    }
  }
  function download() {
    const content = asTable(output, rows, files, 'csv')
    const link = document.createElement('a')
    link.download = stem + '.csv'
    link.href = URL.createObjectURL(new Blob(['\uFEFF', content], { type: 'text/csv;charset=utf-8' }))
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
    show('已请求导出 ' + rows.length + ' 条，请查看下载位置')
  }
  return (
    <>
      <div className="review-scope">
        <div>
          <strong title={sheet.scope}>{sheet.scope}</strong>
          <span title={files}>{files}</span>
        </div>
        <label>
          <Search size={16} />
          <input
            type="search"
            aria-label="搜索复核表"
            placeholder="搜索名称或读数"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setPage(0)
            }}
            onKeyDown={(e) => {
              if (!e.nativeEvent.isComposing && e.key === 'Enter' && rows.length === 1) locate(rows[0])
            }}
          />
        </label>
      </div>
      <div className="review-table" data-locate={canLocate} ref={scroll}>
        <table aria-label={title}>
          <thead>
            <tr>
              {sheet.columns.map((column, i) => {
                const active = sort?.column === i
                const Icon = active ? (sort.descending ? ArrowDown : ArrowUp) : ArrowUpDown
                return (
                  <th key={i} aria-sort={active ? (sort.descending ? 'descending' : 'ascending') : 'none'}>
                    <button
                      onClick={() => {
                        setPage(0)
                        setSort(active && sort.descending ? undefined : { column: i, descending: active })
                      }}
                    >
                      {column}
                      <Icon size={13} />
                    </button>
                  </th>
                )
              })}
              {canLocate && <th>定位</th>}
            </tr>
          </thead>
          <tbody>
            {rows.slice(start, start + pageSize).map((row, i) => (
              <tr key={i} aria-selected={!!row.current} onDoubleClick={() => locate(row)}>
                {row.cells.map((v, j) => (
                  <td key={j} title={v === undefined ? undefined : String(v)}>
                    {display(v)}
                  </td>
                ))}
                {canLocate && (
                  <td>
                    {row.locate && (
                      <button aria-label={'定位第 ' + (start + i + 1) + ' 行'} onClick={() => locate(row)}>
                        <Crosshair size={15} />
                        定位
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p>{sheet.rows.length ? '没有匹配的结果' : '当前范围内没有数据'}</p>}
      </div>
      <footer>
        <span role="status">{notice || '共 ' + rows.length + ' 条' + (query ? '匹配记录' : '')}</span>
        {pages > 1 && (
          <>
            <button disabled={!page} onClick={() => setPage(page - 1)}>
              上一页
            </button>
            {page + 1} / {pages}
            <button disabled={page + 1 === pages} onClick={() => setPage(page + 1)}>
              下一页
            </button>
          </>
        )}
        {transfer && (
          <button
            disabled={!rows.length}
            title="用全部匹配行新建统计分析标签"
            onClick={() => {
              const table = new File([asTable(output, rows, files, 'internal')], stem + '.csv', {
                type: 'text/csv',
              })
              close()
              transfer(table)
            }}
          >
            <ChartColumn size={15} />
            转到统计分析
          </button>
        )}
        <button disabled={!rows.length} title="导出全部匹配行与来源" onClick={download}>
          <Download size={15} />
          导出 CSV
        </button>
        <button className="primary" disabled={!rows.length} title="复制所有匹配行与来源" onClick={copy}>
          <Copy size={15} />
          复制表格
        </button>
      </footer>
    </>
  )
}
