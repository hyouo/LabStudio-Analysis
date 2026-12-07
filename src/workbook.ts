import readXlsxFile from 'read-excel-file/browser'

export async function readWorkbook(file: File) {
  const sheets = await readXlsxFile(file)
  return sheets.map(({ sheet, data }) => ({
    name: sheet,
    rows: data.map((row) =>
      row.map((cell) =>
        cell instanceof Date ? cell.toISOString() : typeof cell === 'boolean' ? String(cell) : cell,
      ),
    ),
  }))
}
