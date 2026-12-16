export type Point = { x: number; y: number }
export type Trace = { name: string; unit: string; points: Point[] }

function trace(name: string, unit: string, points: Point[]): Trace {
  if (points.length < 2 || points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y)))
    throw Error('至少需要两个有效采样点。')
  if (points[0].x > points.at(-1)!.x) points.reverse()
  if (points.some((p, i) => i > 0 && p.x <= points[i - 1].x))
    throw Error('横坐标必须严格单调。请按单次采集分别打开。')
  return { name, unit, points }
}

export function readTable(text: string, name: string) {
  const lines = text.trim().split(/\r?\n/)
  const marker = lines.findIndex((l) => /^R\.Time\s*\(min\),Intensity/i.test(l))
  const multiplier =
    marker < 0 ? 1 : Number(lines.find((l) => l.startsWith('Intensity Multiplier,'))?.split(',')[1] ?? 1)
  const axis = lines[0].split(/[,;\t]/)[0]
  const seconds = /^\s*(?:r\.)?time\s*[\[(](?:s|sec|seconds?)[\])]/i.test(axis)
  const unit =
    marker < 0
      ? (lines[0].split(/[,\t;]/)[1]?.match(/\(([^)]*)\)/)?.[1] ?? '')
      : (lines.find((l) => l.startsWith('Intensity Units,'))?.split(',')[1] ?? '')
  const start = marker >= 0 ? marker + 1 : 0
  const points: Point[] = []
  for (let i = start; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line || line.startsWith('#')) continue
    const [a, b] = line
      .split(/[,;\t]/.test(line) ? /[,;\t]/ : /\s+/)
      .map((s) => s.trim().replace(/^"|"$/g, ''))
    if (!points.length && i === 0 && a && b && isNaN(+a) && isNaN(+b)) continue
    if (!a || !b || !Number.isFinite(+a) || !Number.isFinite(+b))
      throw Error('第 ' + (i + 1) + ' 行缺少有效坐标或信号。')
    points.push({ x: seconds ? +a / 60 : +a, y: +b * multiplier })
  }
  if (marker >= 0) {
    const expected = lines.find((l) => l.startsWith('# of Points,'))?.split(',')[1]
    if (expected && Number(expected) !== points.length) throw Error('LabSolutions 采样点数不匹配。')
  }
  return trace(name, unit, points)
}

export function readJcamp(text: string, name: string) {
  let meta: Record<string, string> = {}
  const result: Trace[] = []
  const lines = text.split(/\r?\n/).map((l) => l.split('$$')[0].trim())
  for (let i = 0; i < lines.length; i++) {
    const header = /^##([^=]+)=(.*)$/.exec(lines[i])
    if (!header) continue
    const key = header[1].toUpperCase().replace(/\s/g, '')
    if (key === 'TITLE') meta = {}
    meta[key] = header[2].trim()
    if (!['XYPOINTS', 'XYDATA'].includes(key)) continue
    if (meta.XUNITS && !/^(1\/CM|CM[-^ ]*1|WAVENUMBERS?)$/i.test(meta.XUNITS))
      throw Error('仅支持波数轴（cm⁻¹）。')
    const xf = Number(meta.XFACTOR ?? 1),
      yf = Number(meta.YFACTOR ?? 1)
    const count = Number(meta.NPOINTS),
      first = Number(meta.FIRSTX)
    const dx = Number(meta.DELTAX ?? (Number(meta.LASTX) - first) / (count - 1))
    const points: Point[] = []
    const incremental = key === 'XYDATA' && meta[key].includes('++')
    while (i + 1 < lines.length && !lines[i + 1].startsWith('##')) {
      const row = lines[++i]
      if (!row) continue
      const pattern = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/g
      const values = (row.match(pattern) ?? []).map(Number)
      if (row.replace(pattern, '').replace(/[\s,;]/g, '') || values.length < 2)
        throw Error('仅支持未压缩的 JCAMP-DX 数字记录。')
      if (incremental) {
        if (Math.abs(values[0] * xf - first - dx * points.length) > Math.abs(dx) * 0.51)
          throw Error('谱图的行首坐标不连续。')
        for (const v of values.slice(1)) points.push({ x: first + dx * points.length, y: v * yf })
      } else {
        if (values.length % 2) throw Error('波数与读数未成对。')
        for (let j = 0; j < values.length; j += 2) points.push({ x: values[j] * xf, y: values[j + 1] * yf })
      }
    }
    if (meta.NPOINTS && points.length !== count) throw Error('JCAMP-DX 声明点数与数据不一致。')
    result.push(trace(name + ' · ' + (result.length + 1), meta.YUNITS ?? '', points))
  }
  if (!result.length) throw Error('未找到可读取的 JCAMP-DX 谱块。')
  return result
}

export function readCh(buffer: ArrayBuffer, name: string) {
  const v = new DataView(buffer)
  const word = (at: number) =>
    new TextDecoder('utf-16le')
      .decode(new Uint8Array(buffer, at + 1, 2 * v.getUint8(at)))
      .replace(/\0+$/, '')
      .trim()
  if (
    buffer.byteLength < 0x1802 ||
    v.getUint32(0) !== 0x03313330 ||
    v.getInt32(0x108) !== 13 ||
    !/^DAD/i.test(word(0x1075))
  )
    throw Error('仅支持 ChemStation 130 DAD 单通道 CH。')
  const first = v.getInt32(0x11a),
    last = v.getInt32(0x11e),
    factor = v.getFloat64(0x127c)
  if (last <= first || !(factor > 0)) throw Error('CH 采样参数无效。')
  let at = 0x1800,
    previous = 0
  const values: number[] = []
  while (v.getUint16(at) !== 0) {
    const count = v.getUint8(at + 1)
    if (v.getUint8(at) !== 16 || !count) throw Error('CH 采样段不完整。')
    at += 2
    for (let i = 0; i < count; i++) {
      const d = v.getInt16(at)
      at += 2
      if (d === -32768) {
        previous = v.getInt32(at)
        at += 4
      } else previous += d
      values.push(previous * factor)
    }
  }
  return trace(
    name,
    word(0x104c),
    values.map((y, i) => ({ x: (first + ((last - first) * i) / (values.length - 1)) / 60000, y })),
  )
}

export function measure(points: Point[], lo: number, hi: number, linear: boolean) {
  if (!(lo < hi) || lo < points[0].x || hi > points.at(-1)!.x) return null
  function at(x: number) {
    const j = points.findIndex((p) => p.x >= x)
    const b = points[j]
    if (x === b.x) return b
    const a = points[j - 1]
    return { x, y: a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x) }
  }
  const a = at(lo),
    b = at(hi)
  const window = [a, ...points.filter((p) => p.x > lo && p.x < hi), b]
  let area = 0,
    peak = a,
    trough = a
  for (let i = 1; i < window.length; i++) {
    const p = window[i],
      prior = window[i - 1]
    area += ((p.y + prior.y) * (p.x - prior.x)) / 2
    if (p.y > peak.y) peak = p
    if (p.y < trough.y) trough = p
  }
  if (linear) area -= ((hi - lo) * (a.y + b.y)) / 2
  return { area, peak, trough, window }
}

export function windowReadings(traces: Trace[], low: number, high: number, linear: boolean) {
  return traces.map((t) => {
    const result = measure(t.points, low, high, linear)
    return { name: t.name, unit: t.unit, area: result?.area, peak: result?.peak, trough: result?.trough }
  })
}
