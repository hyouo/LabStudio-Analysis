import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gateRows, summarize } from '../src/flow/fcs.ts'
import { channelStats, histogram } from '../src/flow/distribution.ts'

const axis = (...values) => ({
  values: Float64Array.from(values),
  min: Math.min(...values),
  max: Math.max(...values),
})

test('original event indices select a third channel and retain negative intensities', () => {
  const x = axis(1, 2, 2, 3, 4),
    y = axis(2, 1, 2, 3, 4),
    z = axis(-7, 100, 1, 5, 6)
  const gate = { left: 1, right: 3, low: 2, high: 3 }
  const ids = gateRows(x, y, gate)
  assert.deepEqual([...ids], [0, 2, 3])
  assert.equal(ids.length, summarize(x, y, gate).n)
  const { full, gated } = channelStats(z, ids)
  assert.deepEqual([full.n, full.q1, full.median, full.q3], [5, 1, 5, 6])
  assert.deepEqual([gated.n, gated.q1, gated.median, gated.q3], [3, -3, 1, 3])
  assert.ok(Math.abs(gated.sd - Math.sqrt(112 / 3)) < 1e-12)
  assert.deepEqual([...z.values], [-7, 100, 1, 5, 6])
})
test('histogram intervals include left boundaries and conserve counts for both populations', () => {
  const a = axis(-2, -1, 0, 0, 1, 2),
    ids = Uint32Array.of(1, 4, 5)
  const bins = histogram(a, 4, false, ids)
  assert.deepEqual(
    bins.map((b) => b.all.n),
    [1, 1, 2, 2],
  )
  assert.deepEqual(
    bins.map((b) => b.gated.n),
    [0, 1, 0, 2],
  )
  assert.equal(bins[1].gated.share, 100 / 3)
  assert.equal(bins.at(-1).gated.cumulative, 100)
  const transformed = histogram(a, 16, true, ids)
  assert.equal(transformed[0].left, -2)
  assert.equal(transformed.at(-1).right, 2)
  assert.equal(
    transformed.reduce((n, b) => n + b.all.n, 0),
    6,
  )
  assert.equal(
    transformed.reduce((n, b) => n + b.gated.n, 0),
    3,
  )
})
test('single event, constant values and an empty gate do not fabricate dispersion or percentages', () => {
  const a = axis(0, 0),
    ids = new Uint32Array()
  const bins = histogram(a, 32, true, ids)
  assert.equal(bins.length, 1)
  assert.deepEqual(bins[0].all, { n: 2, share: 100, cumulative: 100 })
  assert.deepEqual(bins[0].gated, { n: 0, share: undefined, cumulative: undefined })
  assert.equal(channelStats(a, ids).gated.median, undefined)
  assert.equal(channelStats(a, Uint32Array.of(1)).gated.sd, undefined)
  assert.equal(channelStats(a).full.sd, 0)
})
