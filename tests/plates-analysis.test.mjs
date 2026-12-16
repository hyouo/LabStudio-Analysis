import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadDpcr } from '../src/plates/dpcr-model.ts'
import { fitBca, plateStats } from '../src/plates/bca-stats.ts'
import { amplitudeStats, positiveShare, proportionGroups } from '../src/plates/dpcr-stats.ts'

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-11, actual + ' != ' + expected)
}

test('Wilson interval handles all-positive, all-negative and unclassified partitions distinctly', () => {
  // Independent roots of (k - n p)^2 = z^2 n p (1 - p) at z = Φ⁻¹(0.975).
  const share = positiveShare(2, 8)
  assert.equal(share.percent, 20)
  near(share.low, 5.668215145437527)
  near(share.high, 50.983752846335825)
  assert.equal(positiveShare(0, 8).low, 0)
  near(positiveShare(0, 8).high, 32.44075648838801)
  assert.equal(positiveShare(1, 0).high, 100)
  near(positiveShare(1, 0).low, 20.654931437723747)
  assert.deepEqual(positiveShare(0, 0), { n: 0, percent: undefined, low: undefined, high: undefined })
})

test('pool only fully identified reports from the same sample, target and channel, weighted by count', () => {
  function well(id, sample, target, channel = 1, positive = 1, negative = 0) {
    return {
      id,
      channels: [channel],
      rows: Array(positive + negative + 1),
      reports: new Map([[channel, { sample, target, positive, negative }]]),
    }
  }
  const wells = [
    well('A01', 'S', 'T'),
    well('A02', 'S', 'T', 1, 1, 8),
    well('A03', 'S', 'T', 2),
    well('A04', 'S', 'U'),
    well('A05', '', 'T'),
    well('A06', '', 'T'),
    well('A07', 'S', 'Unknown'),
    well('A08', 'S', 'Unknown'),
    { id: 'A09', channels: [1], rows: [{}], reports: new Map(), sample: 'S', target: 'T' },
    well('A10', 'Z', 'T', 1, 0, 0),
  ]
  assert.equal(proportionGroups(wells, false).length, 10)
  const groups = proportionGroups(wells, true)
  assert.equal(groups.length, 9)
  assert.deepEqual(groups[0].ids, ['A01', 'A02'])
  assert.equal(groups[0].acquired, 12)
  assert.deepEqual(groups[0].share, positiveShare(2, 8))
  assert.equal(groups[7].share, undefined)
  assert.equal(groups[8].share.n, 0)
})

test('amplitude statistics use source clusters and retain zero, missing and channel-specific counts', () => {
  const well = {
    id: 'A01',
    channels: [1, 2],
    rows: [
      { a: 0, b: 1, cluster: '1' },
      { a: null, b: 0, cluster: '1' },
      { a: 6, b: null, cluster: '2' },
    ],
  }
  const joined = amplitudeStats([well], false)
  assert.equal(joined[0].median, 3)
  assert.equal(joined[0].missing, 1)
  near(joined[0].sd, Math.sqrt(18))
  const split = amplitudeStats([well], true)
  assert.equal(split.length, 4)
  assert.equal(split[0].mean, 0)
  assert.equal(split[0].seen, 2)
  assert.equal(split[0].n, 1)
  near(split[0].share, 200 / 3)
  assert.equal(split[2].mean, 0.5)
  assert.equal(split[3].median, undefined)
  assert.equal(split[3].n, 0)
})

const calibration = [
  { id: 'A01', role: 'blank', od: 0.5 },
  { id: 'A02', role: 'blank', od: 1.5 },
  { id: 'B01', role: 'std', od: 1, standard: 0 },
  { id: 'B02', role: 'std', od: 2, standard: 10 },
  { id: 'B03', role: 'std', od: 3, standard: 23 },
]

test('BCA fits concentration on blank-corrected absorbance with signed residuals and no division by zero', () => {
  const fit = fitBca(calibration)
  assert.equal(fit.blank, 1)
  assert.equal(fit.slope, 11.5)
  assert.equal(fit.offset, -0.5)
  near(fit.r2, 1 - 1.5 / 266)
  near(fit.rmse, Math.sqrt(0.5))
  assert.deepEqual(
    fit.points.map((p) => p.residual),
    [0.5, -1, 0.5],
  )
  assert.equal(fit.points[0].recovery, undefined)
  assert.equal(fit.points[1].recovery, 110)
  assert.equal(fitBca(calibration.slice(2)), undefined)
  assert.equal(fitBca(calibration.slice(0, 3)), undefined)
  assert.equal(fitBca(calibration.map((w) => ({ ...w, od: 1 }))), undefined)
  assert.equal(fitBca(calibration.map((w) => ({ ...w, od: 4 - w.od }))), undefined)
})

test('BCA applies per-well factors before aggregation, flags extrapolation and preserves negative values', () => {
  function sample(id, name, od, dilution = 1) {
    return { id, name, od, dilution, role: 'sample' }
  }
  const fit = fitBca([
    ...calibration,
    sample('C01', 'x', 2, 2),
    sample('C02', 'x', 3),
    sample('C03', 'y', 0),
    sample('C04', 'z', 4),
    sample('C05', 'y', 1),
  ])
  assert.deepEqual(
    fit.readings.map((w) => w.value),
    [22, 22.5, -12, 34, -0.5],
  )
  const [x, y, z] = fit.samples
  assert.equal(x.avg, 22.25)
  near(x.sd, Math.sqrt(0.125))
  near(x.cv, (100 * Math.sqrt(0.125)) / 22.25)
  assert.equal(x.outside, 0)
  assert.equal(y.outside, 1)
  assert.equal(y.cv, undefined)
  assert.equal(z.sd, undefined)
  assert.equal(z.cv, undefined)
  assert.equal(z.extrapolated, true)
})

test('plate summaries work without a layout and skip absent wells', () => {
  const wells = [
    { id: 'A01', od: 1 },
    { id: 'A02', od: 3 },
    { id: 'B01', od: 0 },
  ]
  const rows = plateStats(wells, '行')
  assert.equal(rows[0].mean, 2)
  assert.equal(rows[1].mean, 0)
  assert.equal(rows[1].sd, undefined)
  assert.equal(plateStats(wells, '列')[0].median, 0.5)
  assert.equal(plateStats(wells, '全板')[0].n, 3)
})

test('standalone dPCR reports retain channels, statuses and unquantified concentrations without inventing amplitudes', async () => {
  const header = 'Well,Sample,TypeAssay,Assay,Status,Concentration,Positives,Negatives,AcceptedDroplets'
  const first = 'A1,S,Ch1Unknown,T,CHECK,No Call,0,10,10'
  const second = 'A01,S,Ch2Unknown,U,OK,13.5,2,8,10'
  const read = (...rows) => loadDpcr([new File([[header, ...rows].join('\n')], 'report.csv')])
  const [well] = await read(first, second)
  assert.equal(well.id, 'A01')
  assert.deepEqual(well.channels, [1, 2])
  assert.equal(well.rows.length, 0)
  assert.equal(well.reports.get(1).status, 'CHECK')
  assert.equal(well.reports.get(1).concentration, 'No Call')
  assert.equal(well.reports.get(2).concentration, 13.5)
  assert.equal(proportionGroups([well], false)[0].share.percent, 0)
  await assert.rejects(read(first, first), /重复/)
  await assert.rejects(read(first.replace('Ch1', 'Ch10')), /通道/)
  await assert.rejects(read(second.replace('2,8,10', '2,8,9')), /不一致/)
  await assert.rejects(read(second.replace('2,8,10', ',8,8')), /缺失/)
})

test('a paired report still requires a matching well and partition count', async () => {
  const amplitude = new File(['Assay2 Amplitude,Cluster\n3.5,1\n0,1'], 'x_A01_Amplitude.csv')
  const read = (row) =>
    loadDpcr([
      amplitude,
      new File(['Well,TypeAssay,Positives,Negatives,AcceptedDroplets\n', row], 'report.csv'),
    ])
  const [well] = await read('A01,Ch2Unknown,0,2,2')
  assert.equal(well.rows.length, 2)
  await assert.rejects(read('A02,Ch2Unknown,0,2,2'), /没有与/)
  await assert.rejects(read('A01,Ch2Unknown,0,1,1'), /不匹配/)
})
