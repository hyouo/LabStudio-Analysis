export function delimited(input: string) {
  const data = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const sep = data.split('\n', 1)[0].includes('\t') ? '\t' : ','
  const rows: string[][] = []
  let row: string[] = [],
    token = '',
    quoted = false
  for (let i = 0; i < data.length; i++) {
    const c = data[i]
    if (c === '"') {
      if (quoted && data[i + 1] === '"') {
        token += '"'
        i++
      } else quoted = !quoted
    } else if (!quoted && (c === sep || c === '\n')) {
      row.push(token)
      token = ''
      if (c === '\n') {
        rows.push(row)
        row = []
      }
    } else token += c
  }
  if (quoted) throw Error('结果表中的引号未闭合。')
  if (token || row.length) rows.push([...row, token])
  return rows
}
