import { useState } from 'react'
import { AnalysisResult } from '../Analysis'
import { describe } from '../statistics.ts'
import type { Plate } from './bca-model'
import { plateStats, type Fit } from './bca-stats'

type Selection = { plate: Plate; current: string; pick: (id: string) => void }
type Calibration = Selection & { fit: Fit }

export function SampleQuantities({ plate, fit, current, pick }: Calibration) {
  const [detail, setDetail] = useState('逐孔')
  const [unit, setUnit] = useState('µg/mL')
  const scale = unit === 'mg/mL' ? 1000 : 1
  const grouped = detail === '按样品'
  const scope = plate.name + ' · ' + detail + ' · 扣空白后线性反算 × 稀释倍数 · ' + unit
  const columns = grouped
    ? ['样品', '均值 (' + unit + ')', 'SD (' + unit + ')', 'CV (%)', '孔数', '外推孔数', '孔位']
    : ['孔位', '样品', '原液 (' + unit + ')', '范围', '吸光度', '扣空白', '孔内 (' + unit + ')', '稀释倍数']
  const rows = grouped
    ? fit.samples.map((s) => ({
        cells: [
          s.name,
          s.avg === undefined ? undefined : s.avg / scale,
          s.sd === undefined ? undefined : s.sd / scale,
          s.cv,
          s.ids.length,
          s.outside,
          s.ids.join(' / '),
        ],
        current: s.ids.includes(current),
        locate: () => pick(s.ids[0]),
      }))
    : fit.readings.map((w) => ({
        cells: [w.id, w.name, w.value / scale, w.range, w.od, w.x, w.estimated / scale, w.dilution],
        current: w.id === current,
        locate: () => pick(w.id),
      }))
  return (
    <AnalysisResult
      controls={
        <>
          <label>
            结果
            <select value={detail} onChange={(e) => setDetail(e.target.value)}>
              <option>逐孔</option>
              <option>按样品</option>
            </select>
          </label>
          <label>
            浓度单位
            <select value={unit} onChange={(e) => setUnit(e.target.value)}>
              <option>µg/mL</option>
              <option>mg/mL</option>
            </select>
          </label>
        </>
      }
      summary={[
        ['样品', fit.samples.length],
        ['样品孔', fit.readings.length],
        ['低于范围', fit.readings.filter((w) => w.range === '低于范围').length],
        ['高于范围', fit.readings.filter((w) => w.range === '高于范围').length],
      ]}
      note={
        grouped
          ? '同名样品按逐孔折算的原液浓度汇总，保留外推值。单孔不计算样本 SD，均值非正或缺少 SD 时不计算 CV。'
          : '按标准孔扣空白吸光度的最小值和最大值判断外推。原液浓度为孔内反算浓度乘以各自稀释倍数，保留负值。'
      }
      sheet={{ scope, columns, rows }}
    />
  )
}

export function StandardCheck({ plate, fit, current, pick }: Calibration) {
  const [mode, setMode] = useState('标准孔')
  const blanks = [...plate.wells.values()].filter((w) => w.role === 'blank')
  const blank = mode === '空白孔'
  const columns = blank
    ? ['孔位', '吸光度', '扣空白']
    : ['孔位', '标称 (µg/mL)', '回算 (µg/mL)', '残差 (µg/mL)', '回收率 (%)', '吸光度', '扣空白']
  const rows = blank
    ? blanks.map((w) => ({
        cells: [w.id, w.od, w.od - fit.blank],
        current: w.id === current,
        locate: () => pick(w.id),
      }))
    : fit.points.map((p) => ({
        cells: [p.id, p.y, p.predicted, p.residual, p.recovery, p.od, p.x],
        current: p.id === current,
        locate: () => pick(p.id),
      }))
  return (
    <AnalysisResult
      controls={
        <label>
          核对对象
          <select value={mode} onChange={(e) => setMode(e.target.value)}>
            <option>标准孔</option>
            <option>空白孔</option>
          </select>
        </label>
      }
      summary={
        blank
          ? [
              ['空白孔', blanks.length],
              ['空白均值', fit.blank],
              ['空白 SD', describe(blanks.map((w) => w.od)).sd],
            ]
          : [
              ['标准孔', fit.points.length],
              ['空白均值', fit.blank],
              ['R²', fit.r2],
              ['均方根误差 (µg/mL)', fit.rmse],
            ]
      }
      note={
        blank
          ? '所有已登记的空白孔等权计算均值。扣空白为逐孔吸光度减去该均值。'
          : '以扣空白吸光度为自变量，对各标准孔等权拟合浓度。残差为标称值减回算值，回收率为回算值除以标称值，零标准不计算回收率。'
      }
      sheet={{
        scope: plate.name + ' · ' + mode + ' · ' + (blank ? '空白校正' : '线性反算 · 浓度 (µg/mL)'),
        columns,
        rows,
      }}
    />
  )
}

export function PlateSummary({ plate, current, pick }: Selection) {
  const [mode, setMode] = useState('行')
  const [role, setRole] = useState('')
  const all = [...plate.wells.values()]
  const roles = [
    ['blank', '空白孔'],
    ['std', '标准孔'],
    ['sample', '样品孔'],
    ['unassigned', '未指定用途'],
  ].filter(([key]) => all.some((w) => (w.role || 'unassigned') === key))
  const selected = role ? all.filter((w) => (w.role || 'unassigned') === role) : all
  const summary = describe(selected.map((w) => w.od))
  const rows = plateStats(selected, mode).map((s) => ({
    cells: [s.name, s.n, s.mean, s.sd, s.median, s.min, s.q1, s.q3, s.max, s.ids.join(' / ')],
    current: s.ids.includes(current),
    locate: () => pick(s.ids[0]),
  }))
  return (
    <AnalysisResult
      controls={
        <>
          <label>
            分组
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option>行</option>
              <option>列</option>
              <option>全板</option>
            </select>
          </label>
          {roles.length > 1 && (
            <label>
              孔位用途
              <select value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="">全部孔位</option>
                {roles.map(([value, text]) => (
                  <option value={value} key={value}>
                    {text}
                  </option>
                ))}
              </select>
            </label>
          )}
        </>
      }
      summary={[
        ['有读数的孔', summary.n],
        ['平均吸光度', summary.mean],
        ['中位数', summary.median],
        ['样本 SD', summary.sd],
      ]}
      note="按原始吸光度统计，空孔不补零。四分位数采用线性插值，定位到组内首孔。"
      sheet={{
        scope: [plate.name, '原始吸光度', roles.find(([key]) => key === role)?.[1] || '全部孔位', mode].join(
          ' · ',
        ),
        columns: [mode, '孔数', '均值', 'SD', '中位数', '最小值', 'Q1', 'Q3', '最大值', '孔位'],
        rows,
      }}
    />
  )
}
