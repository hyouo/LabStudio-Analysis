import { useEffect, useRef } from 'react'
import { ChevronRight, FolderOpen, X } from 'lucide-react'
import './start.css'

const art = {
  qpcr: '0% 0%',
  flow: '33.3333% 0%',
  dpcr: '66.6667% 0%',
  bca: '100% 0%',
  chrom: '0% 100%',
  image: '33.3333% 100%',
  ftir: '66.6667% 100%',
  guide: '100% 100%',
}
interface Workspace {
  id: keyof typeof art
  name: string
  title: string
  hint: string
  accepts: string
}
export function Art({ id }: { id: keyof typeof art }) {
  return <span aria-hidden="true" className="instrument" style={{ backgroundPosition: art[id] }} />
}
const types = (w: Workspace) => w.accepts.replaceAll('.', '').split(',').join(' · ').toUpperCase()

export function Welcome({
  workspaces,
  current,
  open,
  choose,
  guide,
}: {
  workspaces: Workspace[]
  current?: Workspace
  open: () => void
  choose: (i: number) => void
  guide: () => void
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
        {button}
        <small>{types(current)}</small>
      </section>
    )
  return (
    <section className="welcome">
      <div className="hero">
        <h2>打开实验数据</h2>
        <p>拖入仪器文件和配套表格，在本机查看与复核。</p>
        {button}
      </div>
      <h2>分析工作台</h2>
      <div className="instruments">
        {workspaces.map((w, i) => (
          <button className="tile" key={w.id} data-kind={w.id} onClick={() => choose(i)}>
            <Art id={w.id} />
            <strong>{w.id === 'bca' ? 'BCA 蛋白定量' : w.name}</strong>
            <span>{w.title}</span>
          </button>
        ))}
        <button className="tile" data-kind="guide" onClick={guide}>
          <Art id="guide" />
          <strong>使用指南</strong>
          <span>文件格式与快捷键</span>
        </button>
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
          切换标签。关闭标签前可以复制结果。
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
