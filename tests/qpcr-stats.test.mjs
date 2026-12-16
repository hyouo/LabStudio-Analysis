import { test } from 'node:test'
import assert from 'node:assert/strict'
import { groupCq, compareCq, exclusionFlag } from '../src/qpcr/model.ts'

function trace(sample, well, cq, excluded = false, target = 'T', channel = 'F') {
  return { sample, well, cq, excluded, target, channel }
}

test('Cq groups separate missing and excluded wells and preserve unnamed observations', () => {
  const traces = [
    trace('A', 'A01', undefined),
    trace('A', 'A02', 80, true),
    trace('A', 'A03', 0),
    trace('A', 'A04', undefined, true),
    trace('A', 'B01', 2),
    trace('A', 'B02', 7),
    trace('B', 'B03', undefined),
    trace('', 'B04', 1),
    trace('', 'B05', 2),
  ]
  const groups = groupCq(traces, '样品')
  assert.equal(groups.length, 4)
  const [a, b] = groups
  assert.equal(a.name, 'A')
  assert.equal(a.first.well, 'A03')
  assert.deepEqual(
    [a.n, a.missing, a.excluded, a.mean, a.sd, a.median, a.min, a.max],
    [3, 1, 2, 3, Math.sqrt(13), 2, 0, 7],
  )
  assert.deepEqual([b.n, b.mean, b.sd, b.median], [0, undefined, undefined, undefined])
  assert.equal(groupCq(traces, '孔位').length, 9)
  assert.deepEqual(
    groupCq(traces, '板行').map((g) => g.n),
    [1, 4],
  )
  assert.equal(groupCq(traces, '板列')[0].mean, 2)
  assert.deepEqual(
    groupCq([...traces, trace('A', 'A01', 17, false, 'T2')], '整板').map((g) => g.n),
    [5, 1],
  )
})
test('Cq comparison pairs by explicit name after averaging, retains unpaired groups, and does not fill missing values', () => {
  const a = groupCq(
    [
      trace('A', 'A01', 20),
      trace('A', 'A02', 22),
      trace('B', 'A03', 30),
      trace('C', 'A04', 25),
      trace('', 'A05', 15),
    ],
    '样品',
  )
  const b = groupCq(
    [
      trace('C', 'B01', 26),
      trace('D', 'B02', 10),
      trace('A', 'B03', 21),
      trace('B', 'B04', 10, true),
      trace('', 'B05', 0),
    ],
    '样品',
  )
  assert.deepEqual(
    compareCq(a, b).map((r) => [r.name, r.value]),
    [
      ['A', 0],
      ['B', undefined],
      ['C', -1],
      ['D', undefined],
    ],
  )
  assert.deepEqual(
    compareCq(a).map((r) => r.value),
    [21, 30, 25],
  )
  assert.deepEqual(
    compareCq(b, a).map((r) => r.value),
    [1, undefined, 0, undefined],
  )
})
test('explicit exclusion flags are applied, unknown flags are not treated as valid', () => {
  assert.equal(exclusionFlag('TRUE', 'A01'), true)
  assert.equal(exclusionFlag('0', 'A01'), false)
  assert.equal(exclusionFlag('', 'A01'), false)
  assert.throws(() => exclusionFlag('uncertain', 'A01'), /A01/)
})
