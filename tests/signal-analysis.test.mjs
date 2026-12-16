import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  compareSpectra,
  measure,
  readJcamp,
  readTable,
  integratePeaks,
  spectralFeatures,
} from '../src/signal.ts'

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, a + ' ≠ ' + b)
const profile = (values, unit = 'A') => ({
  name: 'trace',
  unit,
  points: values.map(([x, y]) => ({ x, y })),
})

test('a sloping baseline and nonuniform samples yield two disjoint triangular peaks', () => {
  const trace = readTable('time (s),signal [mV]\n0,10\n30,15.5\n120,16\n180,21\n300,25', 'irregular')
  assert.equal(trace.unit, 'mV')
  const [a, b] = integratePeaks(trace.points, true, 2)
  assert.deepEqual([a.apex.x, b.apex.x], [0.5, 3])
  assert.equal(a.end.x, 2)
  assert.equal(a.end.x, b.start.x)
  assert.deepEqual([a.area, b.area, a.height, b.height], [4, 3, 4, 2])
  assert.deepEqual([a.width, b.width], [1, 1.5])
  close(a.percent, 400 / 7)
  close(a.percent + b.percent, 100)
  close(a.area + b.area, measure(trace.points, 0, 5, true).area)
})

test('boundary peaks and linear drift do not produce spurious width or area', () => {
  const onEdge = profile([
    [0, 2],
    [1, 1],
    [2, 0],
    [3, 1],
  ])
  assert.deepEqual(integratePeaks(onEdge.points, false, 1), [])
  const ramp = profile([
    [0, 0],
    [1, 0.1],
    [2, 0.2],
    [3, 0.3],
  ])
  assert.deepEqual(integratePeaks(ramp.points, true, 1), [])
  const high = profile([
    [0, 9],
    [1, 10],
    [2, 9],
  ])
  const [peak] = integratePeaks(high.points, false, 0)
  assert.equal(peak.width, undefined)
  assert.equal(peak.area, 19)
  assert.equal(integratePeaks(high.points, true, 0)[0].width, 1)
  assert.throws(() => readTable('time,signal\n0,5\n1,\n2,1', 'missing'))
})

test('JCAMP valleys use their actual descending wave coordinates and a single plateau center', () => {
  const [t] = readJcamp(
    '##TITLE=T\n##XUNITS=1/CM\n##YUNITS=%T\n##XYPOINTS=(XY..XY)\n9,90 8,85 7,90 5,30 4,30 3,30 1,90\n##END=',
    'sample',
  )
  const rows = spectralFeatures(t.points, true, 10)
  assert.equal(rows.length, 1)
  assert.equal(t.points[rows[0].index].x, 4)
  assert.equal(rows[0].prominence, 60)
  assert.equal(rows[0].width, 4)
  assert.equal(spectralFeatures(t.points, true, 5).length, 2)
})

test('linear interpolation on different grids preserves the continuous correlation and RMS', () => {
  const a = profile([
    [0, 0],
    [1, 1],
    [2, 0],
  ])
  const b = profile([
    [0, 1],
    [0.5, 0.5],
    [1, 0],
    [1.75, 0.75],
    [2, 1],
  ])
  const result = compareSpectra(a, b, 0, 2, false, false)
  close(result.correlation, -1)
  close(result.rms, Math.sqrt(1 / 3))
  close(result.maxDelta, 1)
  assert.deepEqual(result.counts, [3, 5])
  const sloped = profile([
    [0, 1],
    [0.5, 2.5],
    [1, 4],
    [2, 5],
  ])
  const corrected = compareSpectra(a, sloped, 0, 2, true, false)
  close(corrected.correlation, 1)
  close(corrected.rms, 0)
})

test('comparison distinguishes overlap from coverage, unit uncertainty, and constant curves', () => {
  const a = profile([
    [0, 1],
    [1, 2],
    [2, 1],
    [3, 1],
  ])
  const b = profile([
    [1, 1],
    [2, 1],
    [3, 1],
  ])
  assert.equal(compareSpectra(a, b, 0, 3, false, false).rms, undefined)
  const partial = compareSpectra(a, b, 0, 3, false, true)
  assert.deepEqual([partial.low, partial.high], [1, 3])
  assert.equal(partial.correlation, undefined)
  close(partial.rms, Math.sqrt(1 / 6))
  assert.equal(compareSpectra(a, b, 0, 2, false, true).rms, undefined)
  for (const unit of ['%T', '']) {
    assert.equal(compareSpectra(a, { ...b, unit }, 0, 3, false, true).rms, undefined)
  }
})
