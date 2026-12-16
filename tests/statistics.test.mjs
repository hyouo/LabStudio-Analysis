import { test } from 'node:test'
import assert from 'node:assert/strict'
import { anova, compare, describe, histogram, regression } from '../src/statistics.ts'
import { prepare, grouped, completePairs, numeric } from '../src/data-table.ts'
import { asTable } from '../src/review-table.ts'
import { delimited } from '../src/delimited.ts'

const a = [1, 2, 2, 4, 6],
  b = [3, 4, 5, 8, 13]
const near = (value, want) =>
  assert.ok(Math.abs(value - want) <= 1e-10 * Math.abs(want), value + ' vs ' + want)

test('Quartiles interpolate, preserve the input, and never count non-finite records', () => {
  const raw = Float64Array.of(6, NaN, 0, 4, Infinity, 2)
  const s = describe(raw)
  assert.equal(s.n, 4)
  assert.equal(s.mean, 3)
  near(s.sd, 2.581988897471611)
  assert.deepEqual([s.min, s.q1, s.median, s.q3, s.max], [0, 1.5, 3, 4.5, 6])
  assert.equal(raw[0], 6)
  assert.equal(describe([0]).sd, undefined)
  assert.equal(describe([]).mean, undefined)
  assert.equal(describe([1e12 + 1, 1e12 + 2, 1e12 + 3]).sd, 1)
})

// Reference values from scipy.stats 1.18.1 on the vectors above.
test('Welch and paired t tests use distinct denominators and two-sided 95% intervals', () => {
  const w = compare(a, b.slice(0, -1), false)
  near(w.t, -1.426148065624585)
  near(w.df, 6.3023536511768254)
  near(w.p, 0.20142620440411635)
  near(w.lower, -5.3919843578969875)
  near(w.upper, 1.3919843578969875)
  const paired = compare(a, b, true)
  near(paired.t, -3.8819798353237833)
  near(paired.p, 0.01781132547795687)
  near(paired.lower, -6.1747692679290775)
  near(paired.upper, -1.025230732070923)
  const x = Array.from({ length: 100 }, (_, i) => i)
  near(
    compare(
      x,
      x.map((v) => v + 120),
      false,
    ).p,
    8.492286966797928e-74,
  )
  assert.equal(compare(a, a, false).p, 1)
})

test('One-way ANOVA and centered simple regression agree with reference statistics', () => {
  const test = anova([a, b, [6, 12, 13, 15]])
  near(test.f, 7.001697985057732)
  near(test.p, 0.010931135442486315)
  assert.deepEqual([test.df1, test.df2], [2, 11])
  const fit = regression(a.map((x, i) => ({ x, y: b[i] })))
  near(fit.slope, 2)
  near(fit.intercept, 0.6)
  near(fit.r, 0.9907548092361398)
  near(fit.lower, 1.4968110572057949)
  near(fit.upper, 2.503188942794205)
  near(fit.p, 0.0010656252081574131)
  near(fit.predict(4), 8.6)
})

test('Degenerate cases do not imply a significant difference or defined correlation', () => {
  assert.equal(compare(a, b.slice(1), true), undefined)
  assert.equal(compare([1, 1], [2, 2], false), undefined)
  assert.equal(compare([1, 2], [3, 4], true), undefined)
  assert.equal(compare([1], [1, 2], false), undefined)
  assert.equal(
    anova([
      [1, 1],
      [3, 3],
    ]),
    undefined,
  )
  assert.equal(anova([[1], [2]]), undefined)
  assert.equal(
    regression([
      { x: 1, y: 2 },
      { x: 1, y: 3 },
    ]),
    undefined,
  )
  const flat = regression([
    { x: 1, y: 0 },
    { x: 2, y: 0 },
    { x: 3, y: 0 },
  ])
  assert.equal(flat.r, undefined)
  assert.equal(flat.p, undefined)
  assert.equal(flat.slope, 0)
})

test('Last observation at the right endpoint and single-value distributions are counted once', () => {
  assert.deepEqual(
    histogram([-2, -1, 0, 1, 2, NaN], 4).map((r) => r.count),
    [1, 1, 1, 2],
  )
  assert.deepEqual(histogram([0, 0, 0], 5), [{ low: 0, high: 0, count: 3 }])
  assert.deepEqual(histogram([], 10), [])
})

test('Identifiers, repeated headers, missing pairs and unlabelled rows are handled independently', () => {
  const rows = delimited(
    'ID,组别,值,值\r\n001,A,1,\r\n002,A,,2\r\n003,B,0,3\r\n004,,1e-2,NA\r\n005,"B,B",4,-1',
  )
  const data = prepare({ name: '读数', rows }, 1)
  assert.equal(data.value, 2)
  assert.equal(data.group, 1)
  assert.equal(data.columns[3], '值 (2)')
  assert.equal(data.rows[0].raw[0], '001')
  const g = grouped(data, 2, 1)
  assert.equal(g.unlabelled, 1)
  assert.deepEqual(g.groups.get('A'), { values: [1], missing: 1 })
  assert.deepEqual(g.groups.get('B').values, [0])
  assert.deepEqual(completePairs(data, 2, 3), [
    { x: 0, y: 3, index: 4 },
    { x: 4, y: -1, index: 6 },
  ])
  assert.equal(
    prepare(
      {
        name: 'ID',
        rows: [
          ['ID', '值'],
          ['001', '123'],
        ],
      },
      1,
    ).second,
    -1,
  )
  assert.equal(numeric('0x10'), undefined)
  assert.equal(numeric(''), undefined)
  assert.equal(numeric('1e-2'), 0.01)
  assert.equal(prepare({ name: 'N', rows: [['1'], ['2']] }, 0).rows.length, 2)
})

test('CSV exports round-trip quoted cells, source names, formula-like text and precise numbers', () => {
  const rows = [{ cells: ['=A1', 'a,"b"\nline', -1.23456789123, undefined] }]
  const table = { columns: ['编号', '样品', '读数', '缺失'], scope: '全部', rows }
  const csv = asTable(table, rows, 'test,1.csv', 'csv')
  assert.equal(delimited(asTable(table, rows, 'test.csv', 'internal'))[1][0], '=A1')
  assert.deepEqual(delimited(csv)[1], ["'=A1", 'a,"b"\nline', '-1.23456789123', '', '全部', 'test,1.csv'])
  assert.ok(asTable(table, rows, 'test.csv').includes("'=A1\t"))
})
