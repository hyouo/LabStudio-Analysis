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
      ? (lines[0].split(/[,\t;]/)[1]?.match(/[\[(]([^\])]+)[\])]/)?.[1] ?? '')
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
  return trace(name, unit.trim(), points)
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

function lowerBound(points: Point[], x: number) {
  let a = 0,
    b = points.length - 1
  while (a < b) {
    const mid = (a + b) >> 1
    if (points[mid].x < x) a = mid + 1
    else b = mid
  }
  return a
}

export function nearestIndex(points: Point[], x: number) {
  const i = lowerBound(points, x)
  return i > 0 && Math.abs(points[i - 1].x - x) < Math.abs(points[i].x - x) ? i - 1 : i
}

function at(points: Point[], x: number, i = lowerBound(points, x)) {
  const b = points[i]
  if (x === b.x) return b
  const a = points[i - 1]
  return { x, y: a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x) }
}

export function measure(points: Point[], lo: number, hi: number, linear: boolean) {
  if (!(lo < hi) || lo < points[0].x || hi > points.at(-1)!.x) return null
  const a = at(points, lo),
    b = at(points, hi)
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

export function sameUnit(a: Trace, b: Trace) {
  return !!a.unit && a.unit === b.unit
}

export function spectrumWindow(trace: Trace, lo: number, hi: number, linear: boolean) {
  const ps = measure(trace.points, lo, hi, false)!.window
  if (!linear) return ps
  return ps.map((p) => ({ x: p.x, y: netReading(ps, p) }))
}

export function netReading(points: Point[], p: Point) {
  const a = points[0],
    b = points.at(-1)!
  const difference = p.y - (a.y + (b.y - a.y) * ((p.x - a.x) / (b.x - a.x)))
  const roundoff = 4 * Number.EPSILON * Math.max(Math.abs(a.y), Math.abs(b.y), Math.abs(p.y))
  return Math.abs(difference) <= roundoff ? 0 : difference
}

interface ProfileComparison {
  status: string
  low?: number
  high?: number
  counts?: [number, number]
  correlation?: number
  rms?: number
  maxDelta?: number
  at?: number
}

export function compareSpectra(
  a: Trace,
  b: Trace,
  low: number,
  high: number,
  linear: boolean,
  overlap: boolean,
): ProfileComparison {
  if (!a.unit || !b.unit) return { status: '响应单位未标注' }
  if (!sameUnit(a, b)) return { status: '响应单位不同' }
  const lo = Math.max(low, a.points[0].x, b.points[0].x)
  const hi = Math.min(high, a.points.at(-1)!.x, b.points.at(-1)!.x)
  if (!(lo < hi)) return { status: '无共同区间' }
  const partial = lo !== low || hi !== high
  if (!overlap && partial) return { status: '未完整覆盖选区' }
  const count = (trace: Trace) => trace.points.reduce((n, p) => n + Number(p.x >= lo && p.x <= hi), 0)
  const counts: [number, number] = [count(a), count(b)]
  const range = { low: lo, high: hi, counts }
  if (Math.min(...counts) < 3) return { ...range, status: '实测点不足 3 个' }

  // Integrate a product of two piecewise-linear signals exactly on their combined grid.
  const left = spectrumWindow(a, lo, hi, linear)
  const right = spectrumWindow(b, lo, hi, linear)
  let i = 0,
    j = 0,
    previous = lo
  let lastA = left[0].y,
    lastB = right[0].y
  let maxDelta = Math.abs(lastA - lastB),
    position = lo
  let sum = 0,
    meanA = 0,
    meanB = 0,
    varA = 0,
    varB = 0,
    covariance = 0,
    squareDiff = 0
  while (previous < hi) {
    if (left[i].x === previous) i++
    if (right[j].x === previous) j++
    const x = Math.min(left[i].x, right[j].x)
    const nextA = at(left, x, i).y,
      nextB = at(right, x, j).y
    const dx = x - previous
    const d0 = lastA - lastB,
      d1 = nextA - nextB
    squareDiff += (dx * (d0 * d0 + d0 * d1 + d1 * d1)) / 3
    if (Math.abs(d1) > maxDelta) {
      maxDelta = Math.abs(d1)
      position = x
    }
    // Combine each segment's mean and within-segment covariance with the preceding range.
    const deltaA = (lastA + nextA) / 2 - meanA,
      deltaB = (lastB + nextB) / 2 - meanB
    const slopeA = nextA - lastA,
      slopeB = nextB - lastB
    const weight = (sum * dx) / (sum + dx)
    varA += (dx * slopeA * slopeA) / 12 + weight * deltaA * deltaA
    varB += (dx * slopeB * slopeB) / 12 + weight * deltaB * deltaB
    covariance += (dx * slopeA * slopeB) / 12 + weight * deltaA * deltaB
    sum += dx
    meanA += (dx * deltaA) / sum
    meanB += (dx * deltaB) / sum
    previous = x
    lastA = nextA
    lastB = nextB
  }
  const r = varA > 0 && varB > 0 ? covariance / Math.sqrt(varA * varB) : undefined
  return {
    ...range,
    status: r == null ? '信号恒定，相关未定义' : partial ? '共同区间' : '完整选区',
    correlation: r == null ? undefined : Math.max(-1, Math.min(1, r)),
    rms: Math.sqrt(squareDiff / sum),
    maxDelta,
    at: position,
  }
}

export interface Feature {
  index: number
  prominence: number
  width?: number
}

function halfWidth(points: Point[], values: number[], index: number, half: number) {
  function crossing(direction: number) {
    for (let i = index + direction; i >= 0 && i < values.length; i += direction) {
      if (values[i] > half) continue
      const j = i - direction
      return points[j].x + ((half - values[j]) * (points[i].x - points[j].x)) / (values[i] - values[j])
    }
  }
  const left = crossing(-1)
  const right = crossing(1)
  return left != null && right != null ? right - left : undefined
}

// Each stack entry carries the minimum up to the next higher sample on this side.
function flank(values: number[], direction: 1 | -1) {
  const stack: number[] = []
  const minima = new Float64Array(values.length)
  for (let i = direction > 0 ? 0 : values.length - 1; i >= 0 && i < values.length; i += direction) {
    let floor = values[i]
    while (stack.length && values[stack.at(-1)!] <= values[i]) {
      floor = Math.min(floor, minima[stack.pop()!])
    }
    minima[i] = floor
    stack.push(i)
  }
  return minima
}

function maxima(points: Point[], values: number[], percent: number) {
  const peaks: Feature[] = []
  if (!(percent >= 0 && percent <= 100) || values.length < 3) return peaks
  let min = Infinity,
    max = -Infinity
  for (const value of values) {
    min = Math.min(min, value)
    max = Math.max(max, value)
  }
  const threshold = (max - min) * (percent / 100)
  const left = flank(values, 1)
  const right = flank(values, -1)
  for (let i = 1; i + 1 < values.length; i++) {
    if (values[i] <= values[i - 1]) continue
    const start = i
    while (i + 1 < values.length && values[i + 1] === values[i]) i++
    if (i === values.length - 1 || values[i] <= values[i + 1]) continue
    const index = Math.floor((start + i) / 2)
    const prominence = values[index] - Math.max(left[index], right[index])
    if (prominence > 0 && prominence >= threshold) {
      peaks.push({
        index,
        prominence,
        width: halfWidth(points, values, index, values[index] - prominence / 2),
      })
    }
  }
  return peaks
}

export function spectralFeatures(points: Point[], valleys: boolean, percent: number) {
  return maxima(
    points,
    points.map((p) => (valleys ? -p.y : p.y)),
    percent,
  )
}

function netSignal(points: Point[], linear: boolean) {
  return points.map((p) => (linear ? netReading(points, p) : p.y))
}

export interface ChromPeak {
  apex: Point
  start: Point
  end: Point
  height: number
  area: number
  percent?: number
  width?: number
}

export function integratePeaks(points: Point[], linear: boolean, percent: number) {
  const values = netSignal(points, linear)
  const peaks = maxima(points, values, percent)
  const rows: ChromPeak[] = []
  let left = 0,
    total = 0
  for (const [i, peak] of peaks.entries()) {
    const next = peaks[i + 1]
    let right = points.length - 1
    if (next) {
      right = peak.index + 1
      for (let j = right + 1; j < next.index; j++) if (values[j] < values[right]) right = j
    }
    const segment = points.slice(left, right + 1)
    const net = netSignal(segment, linear)
    let area = 0,
      highest = peak.index - left
    for (let j = 1; j < net.length; j++) {
      area += ((net[j] + net[j - 1]) * (segment[j].x - segment[j - 1].x)) / 2
      if (net[j] > net[highest]) highest = j
    }
    const height = net[highest]
    if (height > 0 && highest > 0 && highest < segment.length - 1) {
      rows.push({
        start: points[left],
        end: points[right],
        apex: segment[highest],
        area,
        height,
        width: halfWidth(segment, net, highest, height / 2),
      })
      if (area > 0) total += area
    }
    left = right
  }
  for (const row of rows) if (row.area > 0) row.percent = 100 * (row.area / total)
  return rows
}
