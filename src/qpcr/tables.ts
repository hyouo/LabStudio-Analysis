import { readWorkbook } from '../workbook'
import { finite, ordered, reported, run, wellName, type Point, type Trace } from './model'

type Cell = string | number | null
type Table = { name: string; rows: Cell[][] }
const text = (v: Cell | undefined) => String(v ?? '').trim()
const lower = (v: Cell | undefined) => text(v).toLowerCase()

function delimited(input: string) {
  const data = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const sep = data.split('\n', 1)[0].includes('\t') ? '\t' : ','
  const rows: string[][] = []
  let row: string[] = [],
    token = '',
    quoted = false
  for (let i = 0; i < data.length; i++) {
    const c = data[i]
    if (c === '"') {
      if (quoted && data[i + 1] === '"') {
        token += '"'
        i++
      } else quoted = !quoted
    } else if (!quoted && (c === sep || c === '\n')) {
      row.push(token)
      token = ''
      if (c === '\n') {
        rows.push(row)
        row = []
      }
    } else token += c
  }
  if (quoted) throw Error('结果表中的引号未闭合。')
  if (token || row.length) rows.push([...row, token])
  return rows
}

function collectTables(tables: Table[]) {
  const traces: Trace[] = []
  const curves: { well: string; channel: string; points: Point[] }[] = []
  for (const { name, rows } of tables) {
    const offset = rows.findIndex((row) => {
      const keys = row.map(lower)
      return (
        (keys.includes('cycle') && keys.some((k) => wellName(k))) ||
        (keys.includes('well') && keys.some((k) => ['cq', 'ct', 'melt temp'].includes(k)))
      )
    })
    if (offset < 0) continue
    const header = rows[offset].map(lower)
    const body = rows.slice(offset + 1).filter((row) => row.some(text))
    const cycle = header.indexOf('cycle')
    if (cycle >= 0) {
      const columns = header.map((v, i) => ({ well: wellName(v), i })).filter((c) => c.well)
      const axis = body.map((r) => finite(text(r[cycle]), 'Cycle'))
      if (axis.some((x) => !Number.isInteger(x) || x < 1) || new Set(axis).size !== axis.length)
        throw Error('扩增周期必须为不重复的正整数。')
      for (const col of columns) {
        const points: Point[] = []
        body.forEach((r, i) => {
          const raw = text(r[col.i])
          if (!/^(?:|n\/a|nan|undetermined)$/i.test(raw)) points.push([axis[i], finite(raw, col.well)])
        })
        if (points.length) curves.push({ well: col.well, channel: name, points: ordered(points, col.well) })
      }
      continue
    }
    const seen = new Set<string>()
    for (const row of body) {
      const get = (key: string) => text(row[header.indexOf(key)])
      const well = wellName(get('well'))
      if (!well) throw Error('无法识别结果表中的孔号 ' + get('well'))
      const sample = get('sample') || get('sample name')
      const target = get('target'),
        channel = get('fluor') || get('channel')
      const cq = reported(get('cq') || get('ct'), well),
        tm = reported(get('melt temp'), well)
      const key = JSON.stringify([well, channel.toLowerCase(), target])
      if (seen.has(key)) throw Error(well + ' 的孔记录重复。')
      seen.add(key)
      const prior = traces.find(
        (t) => t.well === well && lower(t.channel) === lower(channel) && t.target === target,
      )
      if (!prior) traces.push({ well, channel, sample, target, cq, tm, amp: [], melt: [] })
      else {
        if (
          prior.sample !== sample ||
          (cq !== undefined && prior.cq !== undefined && cq !== prior.cq) ||
          (tm !== undefined && prior.tm !== undefined && tm !== prior.tm)
        )
          throw Error(well + ' 的结果在多张表中不一致。')
        prior.cq ??= cq
        prior.tm ??= tm
      }
    }
  }
  const hasResults = traces.length > 0
  for (const { well, channel, points } of curves) {
    const matches = traces.filter((t) => t.well === well && lower(t.channel) === lower(channel))
    if (matches.length > 1 || matches[0]?.amp.length) throw Error(well + ' 的曲线无法唯一匹配。')
    if (matches.length) matches[0].amp = points
    else if (hasResults && traces.some((t) => t.well === well))
      throw Error(well + ' 的结果与曲线通道名称不匹配。')
    else traces.push({ well, channel, sample: '', target: '', amp: points, melt: [] })
  }
  return traces
}

export async function readTables(files: File[]) {
  if (files.length === 1 && /\.(csv|txt|tsv)$/i.test(files[0].name)) {
    const traces = collectTables([{ name: '', rows: delimited(await files[0].text()) }])
    return [run(files[0].name, traces)]
  }
  if (files.some((f) => !/\.xlsx$/i.test(f.name)))
    throw Error('请单独打开一份结果表，或选择同次运行的 CFX 工作簿。')
  const tables: Table[] = []
  const runs = new Set<string>()
  const identity = new Map<string, string>()
  for (const file of files) {
    const book = await readWorkbook(file)
    const meta = new Map(
      book.find((t) => lower(t.name) === 'run information')?.rows.map((row) => [lower(row[0]), text(row[1])]),
    )
    const title = meta.get('file name')?.split(/[\\/]/).at(-1)
    if (!title && files.length > 1) throw Error('合并多个工作簿需要每份都包含运行文件名。')
    runs.add(title || file.name)
    for (const k of ['base serial number', 'optical head serial number', 'run started']) {
      const v = meta.get(k)
      if (!v) continue
      if (identity.has(k) && identity.get(k) !== v) throw Error('所选工作簿的设备或运行时间不一致。')
      identity.set(k, v)
    }
    if (runs.size !== 1) throw Error('请只选择同一次运行的工作簿。')
    if (!collectTables(book).length) throw Error(file.name + ' 未找到逐孔 Cq、Tm 或扩增周期表。')
    tables.push(...book)
  }
  return [run([...runs][0], collectTables(tables))]
}
