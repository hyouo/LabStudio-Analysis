import { useEffect, useRef, useState } from 'react'
import { BookOpen, ClipboardPaste, ChevronRight, FolderOpen, X } from 'lucide-react'
import './start.css'

const art = {
  qpcr: '0% 0%',
  flow: '33.3333% 0%',
  dpcr: '66.6667% 0%',
  bca: '100% 0%',
  chrom: '0% 100%',
  image: '33.3333% 100%',
  ftir: '66.6667% 100%',
  stats: 'center',
}
interface Workspace {
  id: keyof typeof art
  name: string
  title: string
  hint: string
  accepts: string
}
export function Art({ id }: { id: keyof typeof art }) {
  return (
    <span
      aria-hidden="true"
      className={id === 'stats' ? 'instrument stats-icon' : 'instrument'}
      style={{ backgroundPosition: art[id] }}
    />
  )
}
const types = (w: Workspace) => w.accepts.replaceAll('.', '').split(',').join(' · ').toUpperCase()

export function PasteData({ paste }: { paste: (text: string) => void }) {
  const [text, setText] = useState('')
  const pasteBox = useRef<HTMLDialogElement>(null)
  return (
    <>
      <button
        aria-haspopup="dialog"
        className="paste-btn"
        onClick={() => {
          pasteBox.current?.showModal()
          pasteBox.current?.querySelector('textarea')?.focus()
        }}
      >
        <ClipboardPaste size={17} />
        粘贴数据
      </button>
      <dialog ref={pasteBox} className="station-picker" aria-label="粘贴数据">
        <header>
          <h2>粘贴数据</h2>
          <button aria-label="关闭" className="icon-btn" onClick={() => pasteBox.current?.close()}>
            <X size={17} />
          </button>
        </header>
        <p>从表格复制一段数据，建议包含列名。每行一条记录，列之间用制表符或逗号分隔。</p>
        <textarea
          aria-label="表格数据"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="在这里按 Ctrl+V 粘贴"
        />
        <button
          className="primary"
          disabled={!text.trim()}
          onClick={() => {
            pasteBox.current?.close()
            paste(text)
            setText('')
          }}
        >
          开始分析
        </button>
      </dialog>
    </>
  )
}

export function Welcome({
  workspaces,
  current,
  open,
  choose,
  guide,
  paste,
}: {
  workspaces: Workspace[]
  current?: Workspace
  open: () => void
  choose: (i: number) => void
  guide: () => void
  paste: (text: string) => void
}) {
  const button = (
    <button className="primary" onClick={open}>
      <FolderOpen size={18} />
      打开文件 <kbd>Ctrl O</kbd>
    </button>
  )
  if (current)
    return (
      <section className="station-start">
        <Art id={current.id} />
        <h2>{current.title}</h2>
        <p>将文件拖到窗口，或点击下方按钮。{current.hint}</p>
        <div className="start-actions">
          {button}
          {current.id === 'stats' && <PasteData paste={paste} />}
        </div>
        <small>{types(current)}</small>
      </section>
    )
  return (
    <section className="welcome">
      <div className="hero">
        <h2>打开实验数据</h2>
        <p>拖入仪器文件或电子表格，在本机分析并导出结果。</p>
        {button}
      </div>
      <h2>
        分析工作台
        <button data-kind="guide" onClick={guide}>
          <BookOpen size={16} />
          使用指南
        </button>
      </h2>
      <div className="instruments">
        {workspaces.map((w, i) => (
          <button className="tile" key={w.id} data-kind={w.id} onClick={() => choose(i)}>
            <Art id={w.id} />
            <strong>{w.id === 'bca' ? 'BCA 蛋白定量' : w.name}</strong>
            <span>{w.title}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

export function WorkspacePicker({
  workspaces,
  indices,
  files,
  choose,
  close,
}: {
  workspaces: Workspace[]
  indices: number[]
  files: File[]
  choose: (i: number) => void
  close: () => void
}) {
  const modal = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = modal.current!
    el.showModal()
    return () => el.close()
  }, [])
  const title = files.length ? '选择工作台' : '使用指南'
  return (
    <dialog className="station-picker" aria-label={title} ref={modal} onCancel={close}>
      <header>
        <h2>{title}</h2>
        <button className="icon-btn" aria-label="关闭" onClick={close}>
          <X size={17} />
        </button>
      </header>
      {files.length ? (
        <p>{files.map((f) => f.name).join('、')} 可用于多个工作台。请选择要查看的数据类型。</p>
      ) : (
        <p>
          按 Ctrl+O 打开文件。数据载入后按 Ctrl+F 搜索复核表，按 Ctrl+PageUp 或 Ctrl+PageDown
          切换标签。点击「数据分析」选择方法，关闭标签前可复制或导出结果。
        </p>
      )}
      {indices.map((i) => {
        const w = workspaces[i]
        return (
          <button key={i} className="station-choice" onClick={() => choose(i)}>
            <Art id={w.id} />
            <div>
              <strong>{w.name}</strong>
              <span>{types(w)}</span>
              <p>{w.hint}</p>
            </div>
            <ChevronRight size={16} />
          </button>
        )
      })}
    </dialog>
  )
}
