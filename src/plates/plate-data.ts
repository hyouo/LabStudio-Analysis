import { delimited } from '../delimited.ts'

export function wellId(raw: string) {
  const m = /^([A-H])0?([1-9]|1[0-2])$/i.exec(raw.trim())
  if (!m) throw Error('无法识别 96 孔板孔位「' + raw + '」。')
  return m[1].toUpperCase() + m[2].padStart(2, '0')
}

export function table(text: string) {
  const [header, ...body] = delimited(text.replace(/^\s*\r?\n/, ''))
    .filter((row) => row.length > 1 || row[0].trim())
    .map((row) => row.map((word) => word.trim()))
  if (!header || !body.length) throw Error('表格缺少数据行。')
  return { header, body, field: (row: string[], key: string) => row[header.indexOf(key)] ?? '' }
}
