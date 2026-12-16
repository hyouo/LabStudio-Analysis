import { table, wellId } from './plate-data.ts'
export type Partition = { id: number; a: number | null; b: number | null; cluster: string; call?: string }
type Report = {
  positive: number
  negative: number
  concentration?: number | string
  sample: string
  target: string
  status?: string
}
export type PartitionWell = {
  id: string
  rows: Partition[]
  channels: number[]
  reports: Map<number, Report>
  sample?: string
  target?: string
}

function amplitude(raw: string) {
  if (!raw || /^(?:N\/?A|NaN)$/i.test(raw)) return null
  if (!Number.isFinite(Number(raw))) throw Error('振幅列包含非数值。')
  return Number(raw)
}

function linkReport(well: PartitionWell, report: ReturnType<typeof table>) {
  const { field, body } = report
  const matching = body.filter(
    (row) => /^([A-H])0?([1-9]|1[0-2])$/i.test(field(row, 'Well')) && wellId(field(row, 'Well')) === well.id,
  )
  if (!matching.length) throw Error('报告中没有与 ' + well.id + ' 对应的记录。请核实振幅文件名和板号。')
  const paired = well.rows.length > 0
  const groups = ['Ch1-Ch2-', 'Ch1+Ch2-', 'Ch1+Ch2+', 'Ch1-Ch2+']
  const counts = groups.map((_, i) => well.rows.filter((p) => p.cluster === String(i + 1)).length)
  for (const row of matching) {
    const get = (name: string) => field(row, name)
    const number = (name: string) => (/^\d+$/.test(get(name)) ? Number(get(name)) : NaN)
    const channel = Number(/^Ch([12])(?!\d)/i.exec(get('TypeAssay'))?.[1])
    const positive = number('Positives'),
      negative = number('Negatives')
    const accepted = number('AcceptedDroplets')
    if (!channel || well.reports.has(channel)) throw Error(well.id + ' 的报告通道无效或重复。')
    if (!Number.isSafeInteger(accepted) || positive + negative !== accepted)
      throw Error(well.id + ' 的阳性、阴性或接受分区数缺失或不一致。')
    if (paired) {
      if (!well.channels.includes(channel) || accepted !== well.rows.length)
        throw Error(well.id + ' 的来源通道或接受分区数不匹配。')
      const haveClusters = counts.reduce((a, b) => a + b, 0) === well.rows.length
      if (
        (well.channels.length === 2 && !haveClusters) ||
        (haveClusters &&
          (positive !== counts[2] + counts[channel === 1 ? 1 : 3] ||
            groups.some((k, i) => get(k) !== '' && number(k) !== counts[i])))
      )
        throw Error(well.id + ' 的分群计数与报告不匹配。可单独打开振幅文件。')
    } else well.channels.push(channel)
    const value = get('Concentration')
    well.reports.set(channel, {
      positive,
      negative,
      sample: get('Sample'),
      status: get('Status'),
      target: get('Assay'),
      concentration: value && Number.isFinite(Number(value)) ? Number(value) : value || undefined,
    })
  }
}

export async function loadDpcr(files: File[]) {
  if (files.length === 1 && /\.qlp$/i.test(files[0].name)) return readQlp(await files[0].arrayBuffer())
  if (files.some((f) => !/\.(csv|tsv|txt)$/i.test(f.name)))
    throw Error('请单独打开 QLP，或选择报告、振幅表或同板配套文件。')
  const wells: PartitionWell[] = []
  let report: ReturnType<typeof table> | undefined
  for (const file of files) {
    const t = table(await file.text())
    if (
      ['Well', 'TypeAssay', 'Positives', 'Negatives', 'AcceptedDroplets'].every((h) => t.header.includes(h))
    ) {
      if (report) throw Error('一块板只能对应一份报告。')
      report = t
      continue
    }
    const cols = [1, 2].map((n) =>
      t.header.findIndex((h) =>
        new RegExp('^(?:Assay|Ch(?:annel)?)\\s*' + n + '[ ._]Amplitude$', 'i').test(h),
      ),
    )
    const match = /(?:^|[_-])([A-H]0?[1-9]|[A-H]1[0-2])(?:[_-]Amplitude)?\.(csv|tsv|txt)$/i.exec(file.name)
    const id = match ? wellId(match[1]) : '未标注'
    if (wells.some((w) => w.id === id)) throw Error('检测到重复孔位 ' + id + '，请检查文件名。')
    const rows = t.body.map((r, i) => ({
      id: i + 1,
      a: amplitude(r[cols[0]]),
      b: amplitude(r[cols[1]]),
      cluster: t.field(r, 'Cluster'),
    }))
    const channels = [1, 2].filter((c) => rows.some((p) => (c === 1 ? p.a : p.b) != null))
    if (!channels.length) throw Error('未找到 Assay1 Amplitude 或 Assay2 Amplitude 读数。')
    wells.push({ id, rows, channels, reports: new Map() })
  }
  if (!wells.length && report) {
    const { body, field } = report
    for (const id of new Set(body.map((row) => wellId(field(row, 'Well')))))
      wells.push({ id, channels: [], reports: new Map(), rows: [] })
  }
  if (!wells.length) throw Error('请选择振幅文件或分区报告。')
  if (report) for (const well of wells) linkReport(well, report)
  return wells.sort((a, b) => a.id.localeCompare(b.id))
}

type Field = { count: number; value: number; type: number; inline: number }
type Setup = { sample: string; target: string; single: boolean }

function readQlp(buffer: ArrayBuffer) {
  const b = new Uint8Array(buffer),
    v = new DataView(buffer)
  const u16 = (at: number) => v.getUint16(at, true),
    u32 = (at: number) => v.getUint32(at, true)
  function range(at: number, n: number) {
    if (at + n > b.length) throw Error('QLP 数据块不完整。')
  }
  const decoder = new TextDecoder('windows-1252')
  const read = (at: number, n: number) => {
    range(at, n)
    return decoder
      .decode(b.subarray(at, at + n))
      .split('\0', 1)[0]
      .trim()
  }
  if (b.length < 8 || read(0, 4) !== 'IILQ') throw Error('未识别的 QLP 文件。')
  const seen = new Set<number>(),
    setup = new Map<string, Setup>()
  const wells: PartitionWell[] = []
  let version = ''
  for (let dir = u32(4); dir;) {
    if (seen.has(dir)) throw Error('QLP 内存在循环目录。')
    seen.add(dir)
    range(dir, 2)
    const end = dir + 2 + u16(dir) * 12
    range(end, 4)
    const tags = new Map<number, Field>()
    for (let at = dir + 2; at < end; at += 12) {
      tags.set(u16(at), { type: u16(at + 2), count: u32(at + 4), value: u32(at + 8), inline: at + 8 })
    }
    dir = u32(end)
    const software = tags.get(305)
    if (software) version = read(software.count <= 4 ? software.inline : software.value, software.count)
    if (version !== 'QuantaSoft 1.7.4.0917') throw Error('目前仅支持 QuantaSoft 1.7.4.0917 的 QLP。')
    const config = tags.get(65018)
    if (config) {
      let at = config.value
      for (let i = 0; i < config.count; i++) {
        range(at, 1386)
        if (b[at + 4] !== 2 || (i + 1 < config.count && u32(at) !== at + 1386))
          throw Error('不支持此 QLP 孔位布局。')
        const single =
          read(at + 266, 256) === 'Absolute Quantification' &&
          read(at + 1098, 32) === 'Not Used' &&
          ['Unknown', 'NTC', 'Negative Control', 'Positive Control'].includes(read(at + 810, 32))
        setup.set(read(at + 6, 4), { sample: read(at + 10, 256), target: read(at + 842, 256), single })
        at = u32(at)
      }
    }
    const events = tags.get(65021),
      clusters = tags.get(65057),
      flags = tags.get(65054),
      pos = tags.get(65019)
    if (!events && !clusters) continue
    if (!pos || events?.type !== 7 || clusters?.type !== 7 || events.count !== clusters.count)
      throw Error('QLP 分区与分类记录不匹配。')
    const id = wellId(read(pos.inline, 4)),
      n = events.count
    if (!n) continue
    if (wells.some((w) => w.id === id)) throw Error('QLP 中出现重复孔位。')
    range(events.value, 28 * n)
    range(clusters.value, n)
    const meta = setup.get(id)
    const gate = meta?.single && flags?.type === 7 && flags.count === n ? flags.value : undefined
    if (gate !== undefined) range(gate, n * 4)
    const rows: Partition[] = []
    for (let i = 0; i < n; i++) {
      const at = events.value + 28 * i,
        code = b[clusters.value + i]
      let call: string | undefined
      if (gate !== undefined)
        call = u32(gate + 4 * i)
          ? '已排除'
          : [0x11, 0x12].includes(code)
            ? '阴性'
            : [0x21, 0x22].includes(code)
              ? '阳性'
              : '未知'
      const a = v.getFloat32(at + 4, true),
        second = v.getFloat32(at + 16, true)
      if (!Number.isFinite(a) || !Number.isFinite(second)) throw Error(id + ' 存在无效的分区振幅。')
      rows.push({ id: u32(at), a, b: second, cluster: '0x' + code.toString(16).padStart(2, '0'), call })
    }
    const reports = new Map<number, Report>()
    const quant = tags.get(65031)
    if (
      gate !== undefined &&
      quant?.type === 7 &&
      quant.count === 2 &&
      !rows.some((p) => p.call === '未知')
    ) {
      range(quant.value, 12)
      const concentration = v.getFloat32(quant.value + 8, true)
      reports.set(1, {
        positive: rows.filter((p) => p.call === '阳性').length,
        negative: rows.filter((p) => p.call === '阴性').length,
        concentration: Number.isFinite(concentration) ? concentration : undefined,
        sample: meta!.sample,
        target: meta!.target,
      })
    }
    wells.push({ id, rows, channels: [1, 2], reports, sample: meta?.sample, target: meta?.target })
  }
  if (!wells.length) throw Error('QLP 中没有带读数的孔。')
  return wells
}
