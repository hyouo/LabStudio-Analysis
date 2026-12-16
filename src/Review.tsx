import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDown, ArrowUp, ArrowUpDown, Copy, Crosshair, Search, TableProperties, X } from 'lucide-react'
import { asTable, display, findRows, type Entry, type Sheet, type Sort } from './review-table'
import './review.css'

export const ReviewSlot = createContext<{ target: HTMLDivElement; files: string } | null>(null)
const pageSize = 50

export function Review({ title, read }: { title: string; read: () => Sheet }) {
  const slot = useContext(ReviewSlot)
  const [sheet, setSheet] = useState<Sheet>()
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!slot) return
    const key = (e: KeyboardEvent) => {
      if (
        !(e.ctrlKey || e.metaKey) ||
        e.altKey ||
        e.shiftKey ||
        e.key.toLowerCase() !== 'f' ||
        e.isComposing ||
        e.defaultPrevented
      )
        return
      e.preventDefault()
      if (sheet) document.querySelector<HTMLInputElement>('.review-dialog input')?.select()
      else trigger.current?.click()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [slot, sheet])
  if (!slot) return null
  return (
    <>
      {createPortal(
        <button
          className="review-open"
          ref={trigger}
          title={title + ' (Ctrl+F)'}
          aria-haspopup="dialog"
          onClick={() => setSheet(read())}
        >
          <TableProperties size={16} />
          {title}
        </button>,
        slot.target,
      )}
      {sheet &&
        createPortal(
          <Results title={title} sheet={sheet} files={slot.files} close={() => setSheet(undefined)} />,
          document.body,
        )}
    </>
  )
}

function Results({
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
  const dialog = useRef<HTMLDialogElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>()
  const [page, setPage] = useState(0)
  const [notice, show] = useState('')
  const rows = useMemo(() => findRows(sheet.rows, query, sort), [sheet, query, sort])
  const start = page * pageSize
  const pages = Math.ceil(rows.length / pageSize)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    el.querySelector('input')?.focus()
    return () => el.close()
  }, [])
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
      await navigator.clipboard.writeText(asTable(sheet, rows, files))
      show('已复制 ' + rows.length + ' 条，可粘贴到表格')
    } catch {
      show('无法写入剪贴板，请检查系统或浏览器权限。')
    }
  }
  return (
    <dialog ref={dialog} aria-label={title} className="review-dialog" onCancel={close}>
      <header>
        <h2>{title}</h2>
        <button aria-label="关闭复核表" onClick={close}>
          <X size={18} />
        </button>
      </header>
      <div className="review-scope">
        <div>
          <strong>{sheet.scope}</strong>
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
      <div className="review-table" ref={scroll}>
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
              <th>定位</th>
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
                <td>
                  {row.locate && (
                    <button aria-label={'定位第 ' + (start + i + 1) + ' 行'} onClick={() => locate(row)}>
                      <Crosshair size={15} />
                      定位
                    </button>
                  )}
                </td>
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
        <button className="primary" disabled={!rows.length} title="复制所有匹配行与来源" onClick={copy}>
          <Copy size={15} />
          复制表格
        </button>
      </footer>
    </dialog>
  )
}
