import { Activity, createContext, useContext, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ChartSpline, X } from 'lucide-react'
import { Results } from './Results'
import { display, type Cell, type Sheet } from './review-table'

export type AnalysisView = { title: string; panel: ReactNode }
type Source = { files: string; close: () => void }
const Context = createContext<(Source & { title: string }) | null>(null)

export function Analysis({ views, files }: { views: AnalysisView[]; files: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  function close() {
    dialog.current?.close()
    setOpen(false)
  }
  return (
    <>
      <button
        className="analysis-open"
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true)
          dialog.current?.showModal()
        }}
      >
        <ChartSpline size={17} />
        数据分析
      </button>
      {createPortal(
        <dialog ref={dialog} className="review-dialog analysis-dialog" aria-label="数据分析" onCancel={close}>
          <header>
            <h2>数据分析</h2>
            <button aria-label="关闭数据分析" onClick={close}>
              <X size={18} />
            </button>
          </header>
          {open && <AnalysisMethods files={files} views={views} close={close} />}
        </dialog>,
        document.body,
      )}
    </>
  )
}

export function AnalysisMethods({ views, files, close }: { views: AnalysisView[] } & Source) {
  const [method, select] = useState(views[0].title)
  const [seen, visit] = useState(new Set([views[0].title]))
  const prefix = useId()
  const current = views.some((v) => v.title === method) ? method : views[0].title
  return (
    <>
      <div className="analysis-tabs" role="tablist" aria-label="分析方法">
        {views.map(({ title }, i) => (
          <button
            key={title}
            id={prefix + '-tab-' + i}
            role="tab"
            aria-controls={prefix + '-panel-' + i}
            aria-selected={current === title}
            tabIndex={current === title ? 0 : -1}
            onClick={() => {
              select(title)
              visit((prev) => new Set(prev).add(title))
            }}
            onKeyDown={(e) => {
              const next =
                e.key === 'ArrowRight'
                  ? i + 1
                  : e.key === 'ArrowLeft'
                    ? i - 1
                    : e.key === 'Home'
                      ? 0
                      : e.key === 'End'
                        ? views.length - 1
                        : undefined
              if (next === undefined) return
              e.preventDefault()
              const button = e.currentTarget.parentElement!.children[
                (next + views.length) % views.length
              ] as HTMLButtonElement
              button.focus()
              button.click()
            }}
          >
            {title}
          </button>
        ))}
      </div>
      {views.map(({ title, panel }, i) => (
        <section
          className="analysis-body"
          role="tabpanel"
          key={title}
          hidden={current !== title}
          aria-labelledby={prefix + '-tab-' + i}
          id={prefix + '-panel-' + i}
        >
          {(seen.has(title) || current === title) && (
            <Activity mode={current === title ? 'visible' : 'hidden'}>
              <Context.Provider value={{ title, files, close }}>{panel}</Context.Provider>
            </Activity>
          )}
        </section>
      ))}
    </>
  )
}

export function AnalysisResult({
  controls,
  summary,
  sheet,
  note,
  chart,
}: {
  controls?: ReactNode
  summary?: readonly (readonly [string, Cell])[]
  sheet: Sheet
  note?: ReactNode
  chart?: ReactNode
}) {
  const source = useContext(Context)!
  const [expanded, expand] = useState(true)
  return (
    <>
      {(controls || chart) && (
        <div className="analysis-controls">
          {controls}
          {chart && (
            <button className="toggle-chart" aria-expanded={expanded} onClick={() => expand(!expanded)}>
              {expanded ? '收起图表' : '展开图表'}
            </button>
          )}
        </div>
      )}
      {!!summary?.length && (
        <dl className="analysis-summary">
          {summary.map(([label, value], i) => (
            <div key={i}>
              <dt>{label}</dt>
              <dd title={String(value ?? '')}>{display(value)}</dd>
            </div>
          ))}
        </dl>
      )}
      {expanded && chart && <div className="analysis-chart">{chart}</div>}
      {note && <div className="analysis-note">{note}</div>}
      <Results key={JSON.stringify([sheet.columns, sheet.scope])} {...source} sheet={sheet} />
    </>
  )
}
