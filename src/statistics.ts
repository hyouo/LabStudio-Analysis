// Center at the first observation to retain small differences on large offsets.
function meanOf(values: ArrayLike<number>) {
  const origin = values[0]
  let sum = 0
  for (let i = 0; i < values.length; i++) sum += values[i] - origin
  return origin + sum / values.length
}

export function describe(values: readonly number[] | Float64Array) {
  const buffer = new Float64Array(values.length)
  let n = 0
  for (const value of values) if (Number.isFinite(value)) buffer[n++] = value
  const data = buffer.subarray(0, n).sort()
  const mean = n ? meanOf(data) : undefined
  let ss = 0
  if (mean !== undefined) for (const value of data) ss += (value - mean) ** 2
  function quantile(p: number) {
    if (!n) return undefined
    const position = (n - 1) * p,
      low = Math.floor(position)
    return data[low] + (data[Math.ceil(position)] - data[low]) * (position - low)
  }
  return {
    n,
    mean,
    sd: n > 1 ? Math.sqrt(ss / (n - 1)) : undefined,
    min: quantile(0),
    q1: quantile(0.25),
    median: quantile(0.5),
    q3: quantile(0.75),
    max: quantile(1),
  }
}

// Positive arguments only. Shift to the accurate range of the Stirling expansion.
function logGamma(x: number) {
  let offset = 0
  while (x < 12) {
    offset -= Math.log(x)
    x++
  }
  const r = 1 / (x * x)
  return (
    offset +
    (x - 0.5) * Math.log(x) -
    x +
    0.5 * Math.log(2 * Math.PI) +
    (1 / 12 - r * (1 / 360 - r * (1 / 1260 - r * (1 / 1680 - r / 1188)))) / x
  )
}

// Regularized incomplete beta, using the smaller tail and a continued fraction.
function betaTail(x: number, a: number, b: number, swap = true): number {
  if (x <= 0) return 0
  if (x >= 1) return 1
  if (swap && x > (a + 1) / (a + b + 2)) return 1 - betaTail(1 - x, b, a, false)
  const logFactor = a * Math.log(x) + b * Math.log1p(-x) + logGamma(a + b) - logGamma(a) - logGamma(b)
  const guard = (v: number) => (Math.abs(v) < 1e-290 ? 1e-290 : v)
  let c = 1,
    d = 1 / guard(1 - ((a + b) * x) / (a + 1)),
    fraction = d
  for (let i = 1; i <= 500; i++) {
    const k = a + 2 * i
    const even = (i * (b - i) * x) / ((k - 1) * k)
    const odd = (-(a + i) * (a + b + i) * x) / (k * (k + 1))
    for (const term of [even, odd]) {
      d = 1 / guard(1 + term * d)
      c = guard(1 + term / c)
      fraction *= c * d
    }
    if (Math.abs(c * d - 1) < 2e-14) return Math.min(1, (Math.exp(logFactor) * fraction) / a)
  }
  return NaN
}
function probability(p: number) {
  if (!Number.isFinite(p)) return undefined
  return p === 0 ? '< 1e-300' : p
}
function studentP(t: number, df: number) {
  return betaTail(df / (df + t * t), df / 2, 0.5)
}
function margin95(df: number, se: number) {
  let low = 0,
    high = 16 // df >= 1
  for (let i = 0; i < 48; i++) {
    const mid = (low + high) / 2
    const p = studentP(mid, df)
    if (!Number.isFinite(p)) return undefined
    if (p > 0.05) low = mid
    else high = mid
  }
  return (low + high) * 0.5 * se
}

export function compare(a: readonly number[], b: readonly number[], paired: boolean) {
  if (paired && a.length !== b.length) return undefined
  const left = describe(a),
    right = describe(b)
  if (left.n !== a.length || right.n !== b.length || left.sd === undefined || right.sd === undefined)
    return undefined
  let se: number, df: number, delta: number
  if (paired) {
    const diffs = describe(a.map((v, i) => v - b[i]))
    delta = diffs.mean!
    se = diffs.sd! / Math.sqrt(left.n)
    df = left.n - 1
  } else {
    const x = left.sd ** 2 / left.n,
      y = right.sd ** 2 / right.n
    se = Math.sqrt(x + y)
    df = (x + y) ** 2 / ((x * x) / (left.n - 1) + (y * y) / (right.n - 1))
    delta = left.mean! - right.mean!
  }
  if (!se || !Number.isFinite(se) || !Number.isFinite(df)) return undefined
  const t = delta / se
  const margin = margin95(df, se)
  if (margin === undefined) return undefined
  return { delta, se, t, df, p: probability(studentP(t, df)), lower: delta - margin, upper: delta + margin }
}

export function anova(groups: readonly (readonly number[])[]) {
  const k = groups.length,
    n = groups.reduce((s, g) => s + g.length, 0)
  if (k < 2 || n <= k || groups.some((g) => !g.length || g.some((v) => !Number.isFinite(v)))) return undefined
  const centers = groups.map(meanOf)
  const mean = centers[0] + groups.reduce((s, g, i) => s + g.length * (centers[i] - centers[0]), 0) / n
  let within = 0,
    between = 0
  groups.forEach((g, i) => {
    between += g.length * (centers[i] - mean) ** 2
    for (const v of g) within += (v - centers[i]) ** 2
  })
  const df1 = k - 1,
    df2 = n - k
  if (!within || !Number.isFinite(within + between)) return undefined
  const f = between / df1 / (within / df2)
  const p = betaTail(df2 / (df2 + df1 * f), df2 / 2, df1 / 2)
  return { f, df1, df2, within, between, p: probability(p), eta2: between / (between + within) }
}

export type Point = { x: number; y: number }
export function regression(points: readonly Point[]) {
  const n = points.length
  if (n < 2) return undefined
  const mx = meanOf(points.map((p) => p.x)),
    my = meanOf(points.map((p) => p.y))
  let xx = 0,
    xy = 0,
    yy = 0
  for (const { x, y } of points) {
    xx += (x - mx) ** 2
    xy += (x - mx) * (y - my)
    yy += (y - my) ** 2
  }
  if (!xx || !Number.isFinite(xx + yy)) return undefined
  const slope = xy / xx,
    intercept = my - mx * slope
  const r = yy ? Math.max(-1, Math.min(1, xy / Math.sqrt(xx) / Math.sqrt(yy))) : undefined
  const predict = (x: number) => my + (x - mx) * slope
  const sse = points.reduce((s, p) => s + (p.y - predict(p.x)) ** 2, 0)
  const se = n > 2 ? Math.sqrt(sse / (n - 2) / xx) : undefined
  const margin = se && margin95(n - 2, se)
  return {
    slope,
    intercept,
    predict,
    r,
    r2: r === undefined ? undefined : r * r,
    p: se ? probability(studentP(slope / se, n - 2)) : undefined,
    lower: margin === undefined ? undefined : slope - margin,
    upper: margin === undefined ? undefined : slope + margin,
  }
}

export function histogram(values: readonly number[], bins: number) {
  let min = Infinity,
    max = -Infinity
  for (const v of values)
    if (Number.isFinite(v)) {
      min = Math.min(min, v)
      max = Math.max(max, v)
    }
  if (min > max || !Number.isInteger(bins) || bins < 1) return []
  if (max === min) return [{ low: min, high: max, count: values.filter(Number.isFinite).length }]
  const step = (max - min) / bins
  if (!step || !Number.isFinite(step)) return []
  const intervals = Array.from({ length: bins }, (_, i) => ({
    low: min + i * step,
    high: i === bins - 1 ? max : min + (i + 1) * step,
    count: 0,
  }))
  for (const v of values)
    if (Number.isFinite(v)) {
      let i = Math.min(bins - 1, Math.floor((v - min) / step))
      if (i > 0 && v < intervals[i].low) i--
      else if (i < bins - 1 && v >= intervals[i].high) i++
      intervals[i].count++
    }
  return intervals
}
