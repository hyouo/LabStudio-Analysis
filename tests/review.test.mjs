import { test } from 'node:test'
import assert from 'node:assert/strict'
import { asTable, findRows } from '../src/review-table.ts'
import { replicateSummary } from '../src/qpcr/model.ts'
import { borderLabels } from '../src/objects.ts'
import { windowReadings } from '../src/signal.ts'

test('search uses visible numbers, sorting keeps zeros and empty readings distinct', () => {
  const values = [undefined, 0, 2974.4399842017456, 18]
  const source = values.map((value) => ({ cells: ['Sample A', value] }))
  assert.deepEqual(findRows(source, 'sample 2974.44'), [source[2]])
  const rows = findRows(source, '', { column: 1, descending: true })
  assert.deepEqual(
    rows.map((r) => r.cells[1]),
    [values[2], 18, 0, undefined],
  )
  assert.deepEqual(
    source.map((r) => r.cells[1]),
    values,
  )
  const table = asTable({ columns: ['样品', '读数'], scope: '当前\t范围' }, rows, 'test.csv')
  const lines = table.split('\r\n')
  assert.equal(lines[1], 'Sample A\t2974.4399842017456\t当前 范围\ttest.csv')
  assert.equal(lines.at(-1), 'Sample A\t\t当前 范围\ttest.csv')
})

test('same-sample statistics never join different channels, unknown labels or excluded readings', () => {
  const traces = [0, 2, 100, undefined, 9, 10, 11].map((cq) => ({
    sample: 'S',
    target: 'A',
    channel: 'X',
    cq,
  }))
  traces[2].excluded = true
  traces[4].channel = 'Y'
  traces[5].target = 'B'
  traces[6].sample = ''
  const summary = replicateSummary(traces)
  assert.deepEqual(summary.get(traces[0]), { n: 2, mean: 1, sd: Math.sqrt(2) })
  assert.equal(summary.get(traces[4]).n, 1)
  assert.equal(summary.get(traces[5]).n, 1)
  assert.equal(summary.has(traces[6]), false)
})

test('touching any frame edge counts a label once and excludes background', () => {
  const ids = Uint32Array.of(0, 2, 2, 0, 3, 1, 1, 4, 0, 5, 0, 0)
  assert.deepEqual([...borderLabels(ids, 4)].sort(), [2, 3, 4, 5])
})

test('an incomplete common window stays empty, while a measured zero is reported', () => {
  const a = {
    name: 'first',
    points: [
      { x: 0, y: 2 },
      { x: 1, y: 2 },
      { x: 2, y: 2 },
    ],
  }
  const b = { name: 'second', points: a.points.slice(1) }
  const rows = windowReadings([a, b], 0.5, 1.5, true)
  assert.equal(rows[0].area, 0)
  assert.equal(rows[1].area, undefined)
  assert.equal(windowReadings([a], 0.5, 1.5, false)[0].area, 2)
})
