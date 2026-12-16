import React, { Component, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity,
  ChartColumn,
  Aperture,
  House,
  Moon,
  Sun,
  ChartNoAxesCombined,
  ChevronDown,
  FilePlus2,
  FlaskConical,
  Grid2X2,
  PanelLeft,
  ScatterChart,
  ShieldCheck,
  Waves,
  X,
} from 'lucide-react'
import { ReviewSlot } from './Review'
import { SendToStats } from './Results'
import { Art, PasteData, Welcome, WorkspacePicker } from './Start'
import logo from '../src-tauri/icons/mark.svg'
import './style.css'

const modules = [
  {
    id: 'qpcr',
    name: 'qPCR',
    icon: Activity,
    title: '扩增曲线与判读',
    accepts: '.rdml,.rdm,.xml,.lc96p,.xlsx,.csv,.tsv,.txt',
    hint: '可同时选择同一运行的 CFX 扩增与结果工作簿。',
    entry: './qpcr/index.tsx',
  },
  {
    id: 'flow',
    name: '流式细胞术',
    icon: ScatterChart,
    title: '事件分布与门统计',
    accepts: '.fcs',
    hint: '打开 FCS 文件，选择通道与分析范围。',
    entry: './flow/index.tsx',
  },
  {
    id: 'dpcr',
    name: 'dPCR',
    icon: Grid2X2,
    title: '分区振幅与分类',
    accepts: '.csv,.tsv,.txt,.qlp',
    hint: '选择振幅表、分区报告或同一板的配套文件。也可单独打开 QLP。',
    entry: './plates/Dpcr.tsx',
  },
  {
    id: 'bca',
    name: 'BCA',
    icon: FlaskConical,
    title: '蛋白定量与复孔',
    accepts: '.xlsx,.csv,.tsv',
    hint: '同时选择酶标工作簿与配套的孔位布局表。',
    entry: './plates/Bca.tsx',
  },
  {
    id: 'chrom',
    name: '色谱',
    icon: ChartNoAxesCombined,
    title: '峰形与区间积分',
    accepts: '.ch,.csv,.tsv,.txt',
    hint: '选择 CH 或分钟、信号双列表。可同时打开多份文件叠图。',
    entry: './Chrom.tsx',
  },
  {
    id: 'image',
    name: '细胞图像',
    icon: Aperture,
    title: '对象计数与测量',
    accepts: '.png,.jpg,.jpeg',
    hint: '可同时选择原图和单通道标签图，或使用阈值分割。',
    entry: './Imaging.tsx',
  },
  {
    id: 'ftir',
    name: '红外光谱',
    icon: Waves,
    title: '谱带与特征峰',
    accepts: '.jdx,.dx,.jcamp,.csv,.txt,.tsv',
    hint: '可打开 JCAMP-DX 或双列波数与读数表。',
    entry: './Infrared.tsx',
  },
  {
    id: 'stats',
    name: '统计分析',
    icon: ChartColumn,
    title: '分组、检验与回归',
    accepts: '.xlsx,.csv,.tsv,.txt',
    hint: '打开有表头的 Excel、CSV 或制表符分隔表。也可粘贴电子表格中的数据。',
    entry: './Statistics.tsx',
  },
] as const
const allFormats = [...new Set(modules.flatMap((w) => w.accepts.split(',')))].join(',')
const views = import.meta.glob<{ default: React.ComponentType<{ files: File[] }> }>([
  './*/index.tsx',
  './plates/*.tsx',
  './Chrom.tsx',
  './Infrared.tsx',
  './Imaging.tsx',
  './Statistics.tsx',
])
const workspaces = modules.map((m) => ({ ...m, View: React.lazy(views[m.entry]) }))
class Boundary extends Component<{ children: ReactNode }, { error?: string }> {
  state: { error?: string } = {}
  static getDerivedStateFromError(e: Error) {
    return { error: e.message }
  }
  render() {
    return this.state.error ? (
      <p className="error" role="alert">
        无法显示分析结果。{this.state.error}
      </p>
    ) : (
      this.props.children
    )
  }
}

type Session = { id: number; tool: number; files: File[] }
function Studio() {
  const [tool, setTool] = useState(-1),
    [sessions, setSessions] = useState<Session[]>([])
  const [active, setActive] = useState<number>(),
    [message, setMessage] = useState('')
  const [railOverride, setCompact] = useState<boolean>()
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 1120px)').matches)
  useEffect(() => {
    const media = matchMedia('(max-width: 1120px)')
    const resize = () => setNarrow(media.matches)
    media.addEventListener('change', resize)
    return () => media.removeEventListener('change', resize)
  }, [])
  const compact = railOverride ?? (active != null && narrow)
  const [drag, setDrag] = useState(false)
  const picker = useRef<HTMLInputElement>(null),
    sequence = useRef(0)
  const current = workspaces[tool],
    session = sessions.find((s) => s.id === active)
  const [choice, setChoice] = useState<{ indices: number[]; files: File[] }>()
  const [dark, setDark] = useState(() =>
    localStorage.getItem('appearance')
      ? localStorage.getItem('appearance') === 'dark'
      : window.matchMedia('(prefers-color-scheme: dark)').matches,
  )
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  }, [dark])
  function toggleAppearance() {
    localStorage.setItem('appearance', dark ? 'light' : 'dark')
    setDark(!dark)
  }
  const tabs = useRef<HTMLDivElement>(null)
  function activate(s: Session) {
    setTool(s.tool)
    setActive(s.id)
    setMessage('')
  }
  const [reviewBar, setReviewBar] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]') || !(e.ctrlKey || e.metaKey) || e.altKey) return
      if (e.key.toLowerCase() === 'o') {
        e.preventDefault()
        if (!e.repeat) picker.current?.click()
      } else if (session && sessions.length > 1 && ['PageDown', 'PageUp'].includes(e.key)) {
        e.preventDefault()
        const delta = e.key === 'PageDown' ? 1 : -1
        const next = sessions[(sessions.indexOf(session) + delta + sessions.length) % sessions.length]
        activate(next)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [session, sessions])
  useEffect(() => {
    const strip = tabs.current
    if (!strip) return
    const reveal = () =>
      strip.querySelector('.selected')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    const observer = new ResizeObserver(reveal)
    observer.observe(strip)
    reveal()
    return () => observer.disconnect()
  }, [active])
  function select(index: number) {
    setTool(index)
    setMessage('')
    setActive(sessions.filter((s) => s.tool === index).at(-1)?.id)
  }
  function open(files: File[]) {
    if (!files.length) return
    const indices = workspaces.flatMap((w, i) =>
      files.every((f) => w.accepts.split(',').some((ext) => f.name.toLowerCase().endsWith(ext))) ? [i] : [],
    )
    if (!indices.length) {
      setMessage('这些文件无法在同一工作台打开。请检查格式，或将不同实验的文件分开打开。')
      return
    }
    if (indices.includes(tool)) start(files, tool)
    else if (indices.length === 1) start(files, indices[0])
    else setChoice({ indices, files })
  }
  function start(files: File[], index: number) {
    const sets = workspaces[index].id === 'stats' ? files.map((f) => [f]) : [files]
    const entries = sets.map((files) => ({ tool: index, files, id: ++sequence.current }))
    setTool(index)
    setSessions((prev) => [...prev, ...entries])
    setActive(entries[0].id)
    setMessage('')
  }
  function paste(contents: string) {
    start(
      [
        new File([contents], '粘贴数据-' + (sequence.current + 1) + '.tsv', {
          type: 'text/tab-separated-values',
        }),
      ],
      tool,
    )
  }
  function close(s: Session) {
    const rest = sessions.filter((x) => x !== s)
    setSessions(rest)
    setMessage('')
    if (s.id === active) setActive(rest.filter((x) => x.tool === tool).at(-1)?.id)
  }
  return (
    <div
      className={'shell' + (compact ? ' collapsed' : '')}
      data-home={!current}
      onDragOver={(e) => {
        e.preventDefault()
        setDrag(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDrag(false)
        open(Array.from(e.dataTransfer.files))
      }}
    >
      <aside className="rail">
        <div className="brand">
          <img src={logo} width="37" height="37" alt="" />
          <div>
            Lab Studio<small>ANALYSIS</small>
          </div>
        </div>
        <nav aria-label="分析工作台">
          <button
            title="工作台首页"
            aria-label="工作台首页"
            aria-pressed={!current}
            onClick={() => select(-1)}
          >
            <House size={18} />
            <span>工作台首页</span>
          </button>
          <small>工作台</small>
          {workspaces.map(({ name, icon: Symbol }, i) => (
            <button
              key={name}
              title={name}
              aria-label={name}
              aria-pressed={tool === i}
              onClick={() => select(i)}
            >
              <Symbol size={18} />
              <span>{name}</span>
              {sessions.some((s) => s.tool === i) && <i />}
            </button>
          ))}
        </nav>
        <div className="local">
          <ShieldCheck size={18} />
          <span>原始文件只读</span>
        </div>
      </aside>
      <main className="stage">
        <div className="topline">
          <button
            className="icon-btn"
            aria-label="切换导航栏"
            title="切换导航栏"
            aria-expanded={!compact}
            onClick={() => setCompact(!compact)}
          >
            <PanelLeft size={18} />
          </button>
          {current && <Art id={current.id} />}
          <h1>{current?.name ?? '工作台首页'}</h1>
          {current && <span className="subtitle">{current.title}</span>}
          <input
            type="file"
            hidden
            multiple
            ref={picker}
            accept={current?.accepts ?? allFormats}
            onChange={(e) => {
              open(Array.from(e.target.files ?? []))
              e.target.value = ''
            }}
          />
          <div className="review-slot" ref={setReviewBar} />
          {session && current.id === 'stats' && <PasteData paste={paste} />}
          <button
            className="icon-btn"
            title={dark ? '切换浅色模式' : '切换深色模式'}
            aria-label={dark ? '切换浅色模式' : '切换深色模式'}
            onClick={toggleAppearance}
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          {current && (
            <button
              title="打开文件 (Ctrl+O)"
              className="primary open-btn"
              onClick={() => picker.current?.click()}
            >
              <FilePlus2 size={16} />
              打开文件
            </button>
          )}
        </div>
        {sessions.length > 0 && (
          <div className="tab-bar">
            <div ref={tabs} className="tabs" aria-label="已打开的分析">
              {sessions.map((s) => (
                <div key={s.id} className={s.id === active ? 'selected' : ''}>
                  <button title={s.files.map((f) => f.name).join(' · ')} onClick={() => activate(s)}>
                    <span>{s.files[0].name}</span>
                    {s.files.length > 1 ? ' +' + (s.files.length - 1) : ''}
                  </button>
                  <button aria-label={'关闭 ' + s.files[0].name} onClick={() => close(s)}>
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
            {sessions.length > 1 && (
              <label className="choose-tab" title="切换文件">
                <ChevronDown size={16} />
                <select
                  aria-label="切换文件"
                  value={active ?? ''}
                  onChange={(e) => activate(sessions.find((s) => s.id === Number(e.target.value))!)}
                >
                  {!session && (
                    <option value="" disabled>
                      选择文件
                    </option>
                  )}
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {workspaces[s.tool].name} · {s.files.map((f) => f.name).join(' / ')}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
        {message && (
          <div role="alert" className="warning">
            {message}
            <button onClick={() => setMessage('')} aria-label="关闭提示">
              <X size={16} />
            </button>
          </div>
        )}
        {!session && (
          <Welcome
            current={current}
            paste={paste}
            workspaces={workspaces}
            choose={select}
            open={() => picker.current?.click()}
            guide={() => setChoice({ indices: workspaces.map((_, i) => i), files: [] })}
          />
        )}
        {choice && (
          <WorkspacePicker
            workspaces={workspaces}
            indices={choice.indices}
            files={choice.files}
            close={() => setChoice(undefined)}
            choose={(i) => {
              setChoice(undefined)
              if (choice.files.length) start(choice.files, i)
              else select(i)
            }}
          />
        )}
        {sessions.map((s) => {
          const { View } = workspaces[s.tool]
          return (
            <div key={s.id} className="content" hidden={s.id !== active}>
              <Boundary>
                <Suspense fallback={<p role="status">正在打开分析工作台…</p>}>
                  <ReviewSlot.Provider
                    value={
                      s.id === active && reviewBar
                        ? { target: reviewBar, files: s.files.map((file) => file.name).join(' / ') }
                        : null
                    }
                  >
                    <SendToStats.Provider
                      value={
                        workspaces[s.tool].id === 'stats'
                          ? null
                          : (table) =>
                              start(
                                [table],
                                workspaces.findIndex((w) => w.id === 'stats'),
                              )
                      }
                    >
                      <View files={s.files} />
                    </SendToStats.Provider>
                  </ReviewSlot.Provider>
                </Suspense>
              </Boundary>
            </div>
          )
        })}
      </main>
      {drag && (
        <div className="drag-layer">
          {current ? '在 ' + current.name + ' 中打开文件' : '松开以打开实验数据'}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<Studio />)
