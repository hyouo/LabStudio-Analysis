import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { TableProperties, X } from 'lucide-react'
import type { Sheet } from './review-table'
import { Results } from './Results'
import { Analysis, type AnalysisView } from './Analysis'
import './review.css'

export const ReviewSlot = createContext<{ target: HTMLDivElement; files: string } | null>(null)

export function Review({
  title,
  read,
  analyses,
}: {
  title: string
  read: () => Sheet
  analyses?: AnalysisView[]
}) {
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
      if (document.querySelector('dialog[open]'))
        document
          .querySelector<HTMLInputElement>(
            'dialog[open] > .review-scope input, dialog[open] .analysis-body:not([hidden]) .review-scope input',
          )
          ?.select()
      else trigger.current?.click()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [slot, sheet])
  if (!slot) return null
  return (
    <>
      {createPortal(
        <>
          {analyses?.length ? <Analysis views={analyses} files={slot.files} /> : null}
          <button
            className="review-open"
            ref={trigger}
            title={title + ' (Ctrl+F)'}
            aria-haspopup="dialog"
            onClick={() => setSheet(read())}
          >
            <TableProperties size={16} />
            {title}
          </button>
        </>,
        slot.target,
      )}
      {sheet &&
        createPortal(
          <ReviewDialog title={title} sheet={sheet} files={slot.files} close={() => setSheet(undefined)} />,
          document.body,
        )}
    </>
  )
}

function ReviewDialog(props: Parameters<typeof Results>[0]) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    el.querySelector('input')?.focus()
    return () => el.close()
  }, [])
  return (
    <dialog ref={dialog} aria-label={props.title} className="review-dialog" onCancel={props.close}>
      <header>
        <h2>{props.title}</h2>
        <button aria-label="关闭复核表" onClick={props.close}>
          <X size={18} />
        </button>
      </header>
      <Results {...props} />
    </dialog>
  )
}
