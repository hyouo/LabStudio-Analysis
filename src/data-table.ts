export type Raw = string | number | null
export type SourceTable = { name: string; rows: Raw[][] }
export type DataTable = ReturnType<typeof prepare>

export function numeric(cell: Raw | undefined) {
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : undefined
  const text = cell?.trim()
  if (!text || !/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return undefined
  const n = Number(text)
  return Number.isFinite(n) ? n : undefined
}

export function prepare(table: SourceTable, header: number) {
  // The header number refers to a record in the decoded sheet, zero means no header.
  const body = table.rows.slice(header)
  const labels = table.rows[header - 1] ?? []
  const width = body.reduce((w, r) => Math.max(w, r.length), labels.length)
  const used = new Set<string>()
  const columns = Array.from({ length: width }, (_, i) => {
    const base = String(labels[i] ?? '').trim() || '列 ' + (i + 1)
    let name = base,
      suffix = 1
    while (used.has(name)) name = base + ' (' + ++suffix + ')'
    used.add(name)
    return name
  })
  const rows = body
    .map((raw, i) => ({ raw, index: i + header + 1 }))
    .filter(({ raw }) => raw.some((v) => String(v ?? '').trim()))
  const measures = columns.flatMap((_, i) => (rows.some((r) => numeric(r.raw[i]) !== undefined) ? [i] : []))
  const group = columns.findIndex((c) =>
    /^(condition|group|category|treatment|分组|组别|类别|组|处理组)$/i.test(c),
  )
  const id =
    /^(id|#|no\.?|index|row|well|sample([ _]?id)?|subject|序号|孔号|编号|行号|样[品本](编号|号|id)?)$/i
  const ordered = measures.filter((i) => !id.test(columns[i]) && i !== group)
  const value = ordered[0] ?? measures[0] ?? -1
  const category =
    group >= 0 && group !== value
      ? group
      : columns.findIndex((c, i) => !id.test(c) && !measures.includes(i) && i !== value)
  const scope = table.name + ' · ' + (header ? '第 ' + header + ' 条为表头' : '无表头')
  return {
    columns,
    rows,
    measures,
    scope,
    value,
    second: ordered[1] ?? -1,
    group: group === value ? -1 : group,
    category,
  }
}

export function grouped(data: DataTable, measure: number, by: number) {
  const groups = new Map<string, { values: number[]; missing: number }>()
  let unlabelled = 0
  for (const { raw } of data.rows) {
    const key = by < 0 ? '全部' : String(raw[by] ?? '').trim()
    if (!key) {
      unlabelled++
      continue
    }
    let group = groups.get(key)
    if (!group) {
      group = { values: [], missing: 0 }
      groups.set(key, group)
    }
    const value = numeric(raw[measure])
    if (value === undefined) group.missing++
    else group.values.push(value)
  }
  return { groups, unlabelled }
}

export function completePairs(data: DataTable, a: number, b: number) {
  const points: { x: number; y: number; index: number }[] = []
  for (const { raw, index } of data.rows) {
    const x = numeric(raw[a]),
      y = numeric(raw[b])
    if (x !== undefined && y !== undefined) points.push({ x, y, index })
  }
  return points
}
