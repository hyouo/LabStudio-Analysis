export interface NiceTicksOptions {
  targetCount?: number
  padRatio?: number
  includeZero?: boolean
  clampMinZero?: boolean
  minStep?: number
  inverted?: boolean
  compactThreshold?: number
  /** Retain the exact viewport for zoomed plots, calibrated images and fixed bins. */
  fixedDomain?: boolean
}

export interface NiceTicksResult {
  domain: [number, number]
  step: number
  ticks: number[]
  labels: string[]
  decimals: number
}

export function tickCount(size: number, axis: 'x' | 'y') {
  return Math.max(2, Math.round(size / (axis === 'x' ? 84 : 54)) + 1)
}

function majorStep(rough: number, minimum: number) {
  const power = 10 ** Math.floor(Math.log10(Math.max(rough, minimum)))
  const candidates = [1, 2, 2.5, 5, 10].map((m) => m * power)
  // Counts remain integral, and a minimum of 100 keeps full-range wavenumbers on whole hundreds.
  const quantum = Number.isInteger(minimum) && minimum > 0 ? 10 ** Math.floor(Math.log10(minimum)) : 0
  const allowed = candidates.filter(
    (step) => step >= minimum && (!quantum || Number.isInteger(step / quantum)),
  )
  return allowed.reduce((best, step) =>
    Math.abs(Math.log(step / rough)) < Math.abs(Math.log(best / rough)) ? step : best,
  )
}

function scaledLabels(ticks: number[], step: number, threshold: number) {
  const largest = Math.max(0, ...ticks.map(Math.abs))
  const compact = largest >= threshold
  const unit = !compact ? 1 : largest >= 1e6 ? 1e6 : 1000
  const suffix = unit === 1 ? '' : unit === 1e6 ? 'M' : 'K'
  const [mantissa, power] = (step / unit).toExponential(1).split('e')
  const decimals = Math.max(0, (mantissa.endsWith('.5') ? 1 : 0) - Number(power))
  // A precise zoom can require more decimals than fit in a compact label.
  if (compact && decimals > 3) return scaledLabels(ticks, step, Infinity)
  if (decimals > 6 || largest >= 1e12) {
    const exponent = Math.floor(Math.log10(largest || step))
    const digits = Math.max(0, exponent - Math.floor(Math.log10(step)) + (mantissa.endsWith('.5') ? 1 : 0))
    return { decimals: digits, labels: ticks.map((value) => value.toExponential(digits)) }
  }
  const labels = ticks.map((value) =>
    value === 0 && !decimals ? '0' : (value / unit).toFixed(decimals) + suffix,
  )
  return { decimals, labels }
}

export function computeNiceTicks(min: number, max: number, opts: NiceTicksOptions = {}): NiceTicksResult {
  let lo = Number.isFinite(min) ? min : 0,
    hi = Number.isFinite(max) ? max : 1
  if (lo > hi) [lo, hi] = [hi, lo]
  if (opts.includeZero) {
    lo = Math.min(0, lo)
    hi = Math.max(0, hi)
  }
  if (opts.clampMinZero) {
    lo = Math.max(0, lo)
    hi = Math.max(0, hi)
  }
  const pad =
    hi === lo ? Math.abs(lo) * 0.1 || 1 : (hi - lo) * (opts.padRatio ?? (opts.fixedDomain ? 0 : 0.05))
  lo = opts.clampMinZero ? Math.max(0, lo - pad) : lo - pad
  hi += pad
  const count = Math.max(2, Math.min(40, opts.targetCount ?? 5))
  const step = majorStep((hi - lo) / (count - 1), opts.minStep ?? 0)
  const start = Number((lo / step).toPrecision(15)),
    end = Number((hi / step).toPrecision(15))
  const first = opts.fixedDomain ? Math.ceil(start) : Math.floor(start)
  const last = opts.fixedDomain ? Math.floor(end) : Math.ceil(end)
  const ticks = Array.from({ length: last - first + 1 }, (_, i) =>
    Number(((first + i) * step).toPrecision(15)),
  )
  const domain: [number, number] = opts.fixedDomain ? [lo, hi] : [ticks[0], ticks[ticks.length - 1]]
  if (opts.inverted) {
    domain.reverse()
    ticks.reverse()
  }
  return { domain, step, ticks, ...scaledLabels(ticks, step, opts.compactThreshold ?? 10000) }
}

const superscripts = '⁰¹²³⁴⁵⁶⁷⁸⁹'
export function powerLabel(exponent: number) {
  return '10' + String(exponent).replace(/[-0-9]/g, (d) => (d === '-' ? '⁻' : superscripts[Number(d)]))
}
