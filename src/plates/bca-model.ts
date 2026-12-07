import { readWorkbook } from '../workbook'
import { table, wellId } from './shared'

type Well = { id: string; od: number; role?: string; name?: string; standard?: number; dilution?: number }
type Plate = { name: string; wells: Map<string, Well>; wavelength: number }

export async function loadBca(files: File[]) {
  const books = files.filter((f) => /\.xlsx$/i.test(f.name))
  const maps = files.filter((f) => /\.(csv|tsv)$/i.test(f.name))
  if (books.length !== 1 || maps.length > 1 || maps.length + 1 !== files.length)
    throw Error('请选择一份 Gen5 孔板 XLSX，可同时选择对应的 plateReadeR 布局 CSV。')
  const plates: Plate[] = []
  for (const sheet of await readWorkbook(books[0])) {
    const channels = new Map<number, Plate>()
    let letter = ''
    for (const row of sheet.rows) {
      const label = String(row[1] ?? '')
        .trim()
        .toUpperCase()
      if (label) letter = label
      if (!/^[A-H]$/.test(letter)) continue
      const wave = Number(String(row[14] ?? '').replace(/\s*nm$/i, ''))
      if (!(wave > 0 && Number.isFinite(wave))) continue
      const cells = row.slice(2, 14)
      if (!cells.some((v) => v != null && v !== '' && Number.isFinite(Number(v)))) continue
      let plate = channels.get(wave)
      if (!plate) {
        plate = { name: sheet.name + ' · ' + wave + ' nm', wavelength: wave, wells: new Map() }
        channels.set(wave, plate)
      }
      for (const [index, cell] of cells.entries()) {
        if (cell == null || !String(cell).trim()) continue
        const id = wellId(letter + (index + 1))
        if (!Number.isFinite(Number(cell))) throw Error(id + ' 吸光度无效。')
        if (plate.wells.has(id)) throw Error(plate.name + ' 存在重复孔位 ' + id)
        plate.wells.set(id, { id, od: Number(cell) })
      }
    }
    plates.push(...channels.values())
  }
  if (!plates.length) throw Error('没有找到带波长标记的 Gen5 96 孔读数区域。')
  const matches = plates.filter((p) => p.wavelength === 562)
  if (maps.length) {
    if (matches.length !== 1) throw Error('布局需要唯一一块 562 nm 孔板。可单独打开工作簿查看读数。')
    assign(matches[0], await maps[0].text())
  }
  return [...matches, ...plates.filter((p) => p.wavelength !== 562)]
}

function assign(plate: Plate, text: string) {
  const { header, body, field } = table(text)
  if (!['well', 'type', 'std_conc_unit'].every((h) => header.includes(h)))
    throw Error('请使用含 well、type、std_conc_unit 列的 plateReadeR 布局。')
  const enabled = body.filter((row) => field(row, 'suppress').toLowerCase() !== 'true')
  const volumes = new Set(
    enabled.filter((r) => field(r, 'type') === 'std').map((r) => Number(field(r, 'volume'))),
  )
  const stdVolume = volumes.size === 1 ? [...volumes][0] : NaN
  for (const row of enabled) {
    const cell = (key: string) => field(row, key)
    const role = cell('type')
    if (!['blank', 'sample', 'std'].includes(role)) continue
    const id = wellId(cell('well'))
    const well = plate.wells.get(id)
    if (!well || well.role) throw Error(id + ' 在布局中重复或未匹配到吸光度。')
    well.role = role
    well.name = cell('label')
    if (role === 'std') {
      const unit = cell('std_conc_unit').replace(/[μµ]/g, 'u').toLowerCase()
      const scale = unit === 'mg/ml' ? 1000 : unit === 'ug/ml' ? 1 : NaN
      const standard = Number(cell('std_conc')) * scale
      if (!cell('std_conc') || !Number.isFinite(standard) || standard < 0)
        throw Error(id + ' 的标准品浓度或单位无效。支持 mg/mL、µg/mL。')
      well.standard = standard
    } else if (role === 'sample') {
      well.name = cell('sample_ID') || well.name
      const dilution = cell('sample_dil_final')
        ? Number(cell('sample_dil_final'))
        : (Number(cell('sample_dil')) * stdVolume) / Number(cell('volume'))
      if (!well.name || !Number.isFinite(dilution) || dilution < 1)
        throw Error(id + ' 缺少样本名或有效的最终稀释倍数。')
      well.dilution = dilution
    }
  }
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
export function fitBca(rows: Well[]) {
  const blanks = rows.filter((w) => w.role === 'blank')
  const std = rows.filter((w) => w.role === 'std')
  if (!blanks.length || new Set(std.map((w) => w.standard)).size < 2) return
  const blank = mean(blanks.map((w) => w.od))
  const points = std.map((w) => ({ id: w.id, x: w.od - blank, y: w.standard! }))
  const xs = points.map((p) => p.x)
  const x0 = mean(xs),
    y0 = mean(points.map((p) => p.y))
  const xx = points.reduce((s, p) => s + (p.x - x0) ** 2, 0)
  const yy = points.reduce((s, p) => s + (p.y - y0) ** 2, 0)
  const xy = points.reduce((s, p) => s + (p.x - x0) * (p.y - y0), 0)
  if (xx <= 0 || yy <= 0 || xy <= 0) return
  const slope = xy / xx,
    offset = y0 - slope * x0
  const predict = (x: number) => offset + slope * x
  const groups = new Map<string, Well[]>()
  for (const w of rows) {
    if (w.role !== 'sample') continue
    const group = groups.get(w.name!) ?? []
    group.push(w)
    groups.set(w.name!, group)
  }
  const min = Math.min(...xs),
    max = Math.max(...xs)
  const samples = Array.from(groups, ([name, wells]) => {
    const signals = wells.map((w) => w.od - blank)
    const values = wells.map((w, i) => predict(signals[i]) * w.dilution!)
    const avg = mean(values)
    const sd =
      values.length > 1
        ? Math.sqrt(values.reduce((s, x) => s + (x - avg) ** 2, 0) / (values.length - 1))
        : undefined
    return {
      name,
      ids: wells.map((w) => w.id),
      avg,
      sd,
      cv: sd !== undefined && avg > 0 ? (100 * sd) / avg : undefined,
      extrapolated: signals.some((x) => x < min || x > max),
    }
  })
  return { blank, points, slope, offset, predict, r2: (xy * xy) / (xx * yy), min, max, samples }
}
