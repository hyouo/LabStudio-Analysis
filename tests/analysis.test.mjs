import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readTable, readJcamp, readCh, measure } from '../src/signal.ts'
import { summarize as gate } from '../src/flow/fcs.ts'
import { wellName, run, ordered, mainPeak, derivative, reported } from '../src/qpcr/model.ts'
import { components, summarize, otsu } from '../src/objects.ts'
import { computeNiceTicks } from '../src/niceTicks.ts'

test('plate labels and missing Cq values are unambiguous', () => {
  assert.equal(wellName('d3'), 'D03')
  assert.equal(wellName('P24'), 'P24')
  assert.equal(wellName('P25'), '')
  assert.equal(reported('Undetermined', 'A01'), undefined)
  assert.equal(reported('0', 'A01'), 0)
  const well = { well: 'A01', channel: 'red', target: 'T' }
  assert.throws(() => run('run', [well, well]))
  assert.equal(run('run', [well, { ...well, channel: 'blue' }]).traces.length, 2)
  assert.throws(() => run('run', [{ ...well, well: 'P24' }], 12))
})

test('melt derivative uses temperature spacing and omits ambiguous maxima', () => {
  assert.equal(
    mainPeak(
      derivative([
        [50, 9],
        [52, 8],
        [53, 4],
        [55, 3],
      ]),
    ),
    52.5,
  )
  assert.equal(
    mainPeak([
      [1, 0],
      [2, 3],
      [3, 1],
      [4, 3],
      [5, 0],
    ]),
    undefined,
  )
  assert.throws(() =>
    ordered(
      [
        [1, 1],
        [1, 2],
      ],
      'D03',
    ),
  )
})

test('rectangular gate includes boundaries without changing event order or values', () => {
  const x = { values: Float64Array.of(3, 1, 2) },
    y = { values: Float64Array.of(6, 5, 7) }
  assert.deepEqual(gate(x, y, { left: 1, right: 2, low: 5, high: 7 }), { n: 2, meanX: 1.5, meanY: 6 })
  assert.deepEqual([...x.values], [3, 1, 2])
  assert.deepEqual([...y.values], [6, 5, 7])
})

test('area uses interpolated ends and a signed baseline without mutating readers', () => {
  const points = Object.freeze(
    [
      { x: 0, y: 2 },
      { x: 1, y: 0 },
      { x: 2, y: 2 },
    ].map(Object.freeze),
  )
  assert.equal(measure(points, 0.5, 1.5, true).area, -0.5)
  assert.equal(measure(points, 0.5, 1.5, false).area, 0.5)
  assert.equal(measure(points, -1, 1, true), null)
  assert.equal(measure(points, 1, 1, true), null)
})

test('CSV time conversion, LabSolutions scale, and missing-row rejection', () => {
  assert.equal(readTable('Time (s),value\n0,5\n60,2', 'x').points[1].x, 1)
  const text = '[Header]\nIntensity Multiplier,0.001\n# of Points,2\nR.Time (min),Intensity\n0,3000\n1,1000'
  assert.deepEqual(readTable(text, 'x').points, [
    { x: 0, y: 3 },
    { x: 1, y: 1 },
  ])
  assert.throws(() => readTable('x,y\n0,1\n1,\n2,3', 'x'))
  assert.throws(() => readCh(new ArrayBuffer(8), 'short'))
})

test('JCAMP supports separate descending traces and rejects incomplete data', () => {
  const text =
    '##TITLE=A\n##NPOINTS=3\n##YFACTOR=0.5\n##FIRSTX=3\n##DELTAX=-1\n##XYDATA=(X++(Y..Y))\n3+4+6-8\n##END=\n##TITLE=B\n##XYPOINTS=(XY..XY)\n3,5\n1,2\n##END='
  const [a, b] = readJcamp(text, 'x')
  assert.deepEqual(a.points, [
    { x: 1, y: -4 },
    { x: 2, y: 3 },
    { x: 3, y: 2 },
  ])
  assert.deepEqual(b.points, [
    { x: 1, y: 2 },
    { x: 3, y: 5 },
  ])
  assert.throws(() => readJcamp(text.replace('NPOINTS=3', 'NPOINTS=4'), 'x'))
})

test('objects use eight-neighbour connectivity without wrapping scan lines', () => {
  const gray = Uint8Array.of(0, 0, 0, 200, 100, 0, 200, 0)
  const labels = components(gray, 4, otsu(gray))
  const stats = summarize(gray, labels, 4)
  assert.equal(stats.length, 2)
  assert.deepEqual(stats[0], { id: 1, area: 2, mean: 200, x: 2.5, y: 0.5 })
  assert.equal(stats[1].mean, 100)
  assert.deepEqual([...gray], [0, 0, 0, 200, 100, 0, 200, 0])
})
test('axis labels remain ordered for descending and constant ranges', () => {
  assert.deepEqual(
    computeNiceTicks(889, 2997, { inverted: true, targetCount: 5, fixedDomain: true }).ticks,
    [2500, 2000, 1500, 1000],
  )
  const [lo, hi] = computeNiceTicks(7, 7).domain
  assert.ok(lo < hi && lo <= 7 && hi >= 7)
})
