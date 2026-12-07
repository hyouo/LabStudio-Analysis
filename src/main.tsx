import React, { Component, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity,
  Aperture,
  ArrowRight,
  BarChart3,
  ChartNoAxesCombined,
  CircleDot,
  FilePlus2,
  FlaskConical,
  Grid2X2,
  PanelLeft,
  ScatterChart,
  ShieldCheck,
  Waves,
  X,
} from 'lucide-react'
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
    hint: '选择振幅文件，可同时选择配套的结果表。',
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
    id: 'ftir',
    name: '红外光谱',
    icon: Waves,
    title: '谱带与特征峰',
    accepts: '.jdx,.dx,.jcamp,.csv,.txt,.tsv',
    hint: '可打开 JCAMP-DX 或双列波数与读数表。',
    entry: './Infrared.tsx',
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
]
const views = import.meta.glob<{ default: React.ComponentType<{ files: File[] }> }>([
  './*/index.tsx',
  './plates/*.tsx',
  './Chrom.tsx',
  './Infrared.tsx',
  './Imaging.tsx',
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
  const [tool, setTool] = useState(0),
    [sessions, setSessions] = useState<Session[]>([])
  const [active, setActive] = useState<number>(),
    [message, setMessage] = useState('')
  const [compact, setCompact] = useState(false),
    [drag, setDrag] = useState(false)
  const picker = useRef<HTMLInputElement>(null),
    sequence = useRef(0)
  const current = workspaces[tool],
    session = sessions.find((s) => s.id === active)
  const Icon = current.icon
  const tabs = useRef<HTMLDivElement>(null)
  useEffect(() => {
    tabs.current?.querySelector('.selected')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [active])
  function select(index: number) {
    setTool(index)
    setMessage('')
    setActive(sessions.filter((s) => s.tool === index).at(-1)?.id)
  }
  function open(files: File[]) {
    if (!files.length) return
    const match = files.every((f) =>
      current.accepts.split(',').some((ext) => f.name.toLowerCase().endsWith(ext)),
    )
    if (!match) {
      setMessage('所选文件与当前工作台不匹配。请切换工作台或检查文件类型。')
      return
    }
    const entry = { tool, files, id: ++sequence.current }
    setSessions((prev) => [...prev, entry])
    setActive(entry.id)
    setMessage('')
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
          <span>
            <Activity size={23} />
          </span>
          <div>
            Lab Studio<small>ANALYSIS</small>
          </div>
        </div>
        <nav aria-label="分析工作台">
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
          <button className="icon-btn" aria-label="切换导航栏" onClick={() => setCompact(!compact)}>
            <PanelLeft size={18} />
          </button>
          <h1>{current.name}</h1>
          <span>{current.title}</span>
          <input
            type="file"
            hidden
            multiple
            ref={picker}
            accept={current.accepts}
            onChange={(e) => {
              open(Array.from(e.target.files ?? []))
              e.target.value = ''
            }}
          />
          <button className="primary open-btn" onClick={() => picker.current?.click()}>
            <FilePlus2 size={16} />
            打开文件
          </button>
        </div>
        {sessions.length > 0 && (
          <div ref={tabs} className="tabs" aria-label="已打开的分析">
            {sessions.map((s) => (
              <div key={s.id} className={s.id === active ? 'selected' : ''}>
                <button
                  title={s.files.map((f) => f.name).join(' · ')}
                  onClick={() => {
                    setTool(s.tool)
                    setActive(s.id)
                    setMessage('')
                  }}
                >
                  <span>{s.files[0].name}</span>
                  {s.files.length > 1 ? ' +' + (s.files.length - 1) : ''}
                </button>
                <button aria-label={'关闭 ' + s.files[0].name} onClick={() => close(s)}>
                  <X size={14} />
                </button>
              </div>
            ))}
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
          <section className="welcome">
            <div className="intro">
              <span className="hero-icon">
                <Icon size={33} />
              </span>
              <h2>{current.title}</h2>
              <p>{current.hint}</p>
              <button className="dropzone" onClick={() => picker.current?.click()}>
                <FilePlus2 size={28} />
                <strong>选择或拖入本地文件</strong>
                <small>{current.accepts.replaceAll('.', '').toUpperCase().split(',').join('　 ')}</small>
              </button>
              <p className="footnote">文件只在本机读取。关闭页面或退出后，分析会话随之结束。</p>
            </div>
            <div className="other">
              <h3>
                <BarChart3 size={16} />
                其他工作台
              </h3>
              {workspaces.map((w, i) =>
                i === tool ? null : (
                  <button key={w.id} onClick={() => select(i)}>
                    <w.icon size={18} />
                    <strong>{w.name}</strong>
                    <span>{w.title}</span>
                    <ArrowRight size={15} />
                  </button>
                ),
              )}
            </div>
          </section>
        )}
        {sessions.map((s) => {
          const { View } = workspaces[s.tool]
          return (
            <div key={s.id} className="content" hidden={s.id !== active}>
              <Boundary>
                <Suspense fallback={<p role="status">正在打开分析工作台…</p>}>
                  <View files={s.files} />
                </Suspense>
              </Boundary>
            </div>
          )
        })}
      </main>
      {drag && <div className="drag-layer">在 {current.name} 中打开文件</div>}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<Studio />)
