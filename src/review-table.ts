export type Cell = number | string | undefined
export interface Entry {
  cells: Cell[]
  locate?: () => void
  current?: boolean
}
export interface Sheet {
  columns: string[]
  rows: Entry[]
  scope: string
}
export type Sort = { column: number; descending: boolean }

export function display(value: Cell) {
  if (value === undefined || value === '') return '—'
  return typeof value === 'number' ? String(Number(value.toPrecision(8))) : value
}

const alphabet = new Intl.Collator('zh-CN', { numeric: true })
export function findRows(entries: Entry[], query: string, sort?: Sort) {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const rows = entries.filter(({ cells }) => {
    if (!words.length) return true
    const line = [...cells, ...cells.map(display)].join(' ').toLowerCase()
    return words.every((word) => line.includes(word))
  })
  if (!sort) return rows
  return rows.sort((a, b) => {
    const x = a.cells[sort.column],
      y = b.cells[sort.column]
    const emptyX = x === undefined || x === '',
      emptyY = y === undefined || y === ''
    if (emptyX || emptyY) return Number(emptyX) - Number(emptyY)
    const order =
      typeof x === 'number' && typeof y === 'number' ? x - y : alphabet.compare(String(x), String(y))
    return sort.descending ? -order : order
  })
}

export function asTable(sheet: Sheet, rows: Entry[], files: string) {
  const line = (cells: Cell[]) => cells.map((v) => String(v ?? '').replace(/[\r\n\t]+/g, ' ')).join('\t')
  return [
    line([...sheet.columns, '复核范围', '来源文件']),
    ...rows.map((r) => line([...r.cells, sheet.scope, files])),
  ].join('\r\n')
}
