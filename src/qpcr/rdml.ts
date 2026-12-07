import { strFromU8, unzipSync } from 'fflate'
import { finite, label, ordered, reported, run, wellName, type Point, type Trace } from './model'

const children = (el: Element | undefined, name: string) =>
  Array.from(el?.children ?? []).filter((e) => e.localName === name)
const all = (el: Element | undefined, name: string) => Array.from(el?.getElementsByTagNameNS('*', name) ?? [])
const child = (el: Element | undefined, name: string) => children(el, name)[0]
const value = (el: Element | undefined, name: string) => child(el, name)?.textContent?.trim() ?? ''
const id = (el: Element | undefined) => el?.getAttribute('id') ?? ''
const byId = (el: Element | undefined, tag: string, key: string) =>
  children(el, tag).find((e) => id(e) === key)

function xml(bytes: Uint8Array) {
  const doc = new DOMParser().parseFromString(strFromU8(bytes), 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) throw Error('无法解析 qPCR 来源 XML。')
  return doc.documentElement
}

function rocheGraphs(
  experiment: Element,
  current: Element,
  app?: Element,
  calc?: Element,
  modules?: Element,
) {
  const graphs = (root: Element | undefined) => {
    const exp = byId(root, 'experiment', id(experiment))
    const records = new Map<string, Element>()
    for (const react of children(byId(exp, 'run', id(current)), 'react')) {
      for (const graph of children(react, 'factGraph')) {
        const key = id(react) + '/' + graph.getAttribute('targetId')
        if (records.has(key)) throw Error('同一孔和靶标关联了多个仪器记录。')
        records.set(key, graph)
      }
    }
    return records
  }
  const states = graphs(app),
    calls = graphs(calc)
  const analyses = new Map<string, Set<string>>(),
    excluded = new Set<string>()
  for (const tag of ['absQuantDataSource', 'relQuantDataSource']) {
    for (const row of all(byId(modules, 'experiment', id(experiment)), tag)) {
      if (value(row, 'excluded') === 'true') excluded.add(value(row, 'graphId'))
    }
    for (const row of all(byId(calc, 'experiment', id(experiment)), tag)) {
      const key = value(row, 'graphId')
      const cq = value(row, 'call') === 'Positive' ? value(row, 'cq') : ''
      if (!analyses.has(key)) analyses.set(key, new Set())
      analyses.get(key)!.add(cq)
    }
  }
  return (position: string, target: string, raw: string) => {
    const key = position + '/' + target,
      appGraph = states.get(key),
      graph = calls.get(key)
    if (appGraph && graph && id(appGraph) !== id(graph)) throw Error('仪器运行与结果记录不匹配。')
    const graphId = id(appGraph ?? graph),
      matches = analyses.get(graphId)
    const skip = appGraph?.getAttribute('isExcluded') === 'true' || excluded.has(graphId)
    // A non-positive LC96P reaction can store a numeric sentinel in RDML.
    const cq = matches
      ? matches.size === 1
        ? [...matches][0]
        : ''
      : value(graph, 'call') === 'Positive'
        ? raw
        : ''
    return { excluded: skip, cq: skip ? '' : cq }
  }
}

export async function readRdml(file: File) {
  const input = new Uint8Array(await file.arrayBuffer())
  const zipped = input[0] === 80 && input[1] === 75
  const parts = zipped ? unzipSync(input, { filter: (entry) => /\.xml$/i.test(entry.name) }) : {}
  const names = Object.keys(parts)
  const data = parts['rdml_data.xml'] ?? (names.length === 1 ? parts[names[0]] : undefined)
  if (zipped && !data) throw Error('压缩文件中未找到独立的 RDML 文档。')
  const root = xml(data ?? input)
  if (root.localName !== 'rdml' || root.namespaceURI !== 'http://www.rdml.org')
    throw Error('请选择 RDML 格式的数据。')
  const part = (name: string) => (parts[name] ? xml(parts[name]) : undefined)
  const app = part('app_data.xml'),
    calc = part('calculated_data.xml'),
    modules = part('module_data.xml')
  const roche = !!(app || calc || /\.lc96p$/i.test(file.name))
  const marked = value(byId(root, 'documentation', 'LabStudio-data-origin'), 'text')
  const targets = new Map(children(root, 'target').map((e) => [id(e), e]))
  const samples = new Map(children(root, 'sample').map((e) => [id(e), e]))
  const runs = children(root, 'experiment').flatMap((experiment) =>
    children(experiment, 'run').map((current) => {
      const format = child(current, 'pcrFormat')
      const columns = Number(value(format, 'columns')),
        rows = Number(value(format, 'rows'))
      const free = format?.textContent?.trim() === 'free format'
      if (!free && !((columns === 12 && rows === 8) || (columns === 24 && rows === 16))) {
        throw Error('支持 96、384 孔标准布局及带孔号的自由布局。')
      }
      if (!free && (value(format, 'rowLabel') !== 'ABC' || value(format, 'columnLabel') !== '123')) {
        throw Error('孔板行列标识不符合字母行、数字列的布局。')
      }
      const result = rocheGraphs(experiment, current, app, calc, modules)
      const traces: Trace[] = []
      for (const reaction of children(current, 'react')) {
        const raw = id(reaction),
          index = Number(raw) - 1
        const well = free
          ? wellName(raw)
          : Number.isInteger(index) && index >= 0 && index < columns * rows
            ? label(Math.floor(index / columns), index % columns)
            : ''
        if (!well) throw Error('无法定位孔位 ' + raw)
        const sampleId = id(child(reaction, 'sample'))
        const sample = (roche && value(samples.get(sampleId), 'description')) || sampleId
        for (const d of children(reaction, 'data')) {
          const target = id(child(d, 'tar')),
            dye = child(targets.get(target), 'dyeId')
          const channel = id(dye) || dye?.textContent?.trim() || '未标注通道'
          const points = (tag: string, x: string) =>
            ordered(
              children(d, tag).map(
                (p): Point => [finite(value(p, x), well), finite(value(p, 'fluor'), well)],
              ),
              well,
            )
          const rawCq = value(d, 'cq')
          const info = roche ? result(raw, target, rawCq) : { cq: rawCq, excluded: false }
          const amp = points('adp', 'cyc'),
            melt = points('mdp', 'tmp')
          if (!amp.length && !melt.length && !rawCq) continue
          traces.push({
            well,
            sample,
            target,
            channel,
            amp,
            melt,
            excluded: info.excluded || !!child(d, 'excl'),
            cq: reported(info.cq, well),
            tm: reported(value(d, 'meltTemp'), well),
          })
        }
      }
      const name = id(current) || file.name
      return run((marked ? marked + ' · ' : '') + name, traces, free ? undefined : columns)
    }),
  )
  if (!runs.length) throw Error('文档没有可供复核的运行。')
  return runs
}
