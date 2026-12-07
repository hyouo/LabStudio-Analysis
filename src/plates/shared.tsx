import { useEffect, useState } from 'react'
import './plates.css'

export function wellId(raw: string) {
  const m = /^([A-H])0?([1-9]|1[0-2])$/i.exec(raw.trim())
  if (!m) throw Error('无法识别 96 孔板孔位「' + raw + '」。')
  return m[1].toUpperCase() + m[2].padStart(2, '0')
}

export function table(text: string) {
  const lines = text
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.trim())
  const sep = lines[0]?.includes('\t') ? '\t' : ','
  const rows = lines.map((line) => {
    let word = '',
      quoted = false
    const cells: string[] = []
    for (let i = 0; i < line.length; i++) {
      const c = line[i]
      if (c === '"') {
        if (quoted && line[i + 1] === '"') {
          word += c
          i++
        } else quoted = !quoted
      } else if (!quoted && c === sep) {
        cells.push(word.trim())
        word = ''
      } else word += c
    }
    if (quoted) throw Error('表格含未闭合的引号。')
    return [...cells, word.trim()]
  })
  const [header, ...body] = rows
  if (!header || !body.length) throw Error('表格缺少数据行。')
  return { header, body, field: (row: string[], key: string) => row[header.indexOf(key)] ?? '' }
}

export function useSource<T>(files: File[], read: (files: File[]) => Promise<T>) {
  const [state, set] = useState<{ data?: T; error?: string }>({})
  useEffect(() => {
    let active = true
    read(files)
      .then((data) => {
        if (active) set({ data })
      })
      .catch((err) => {
        if (active) set({ error: err instanceof Error ? err.message : String(err) })
      })
    return () => {
      active = false
    }
  }, [files, read])
  return state
}

export function Plate({
  labels,
  selected,
  group,
  onPick,
}: {
  labels: Map<string, string>
  selected: string
  group?: string[]
  onPick: (id: string) => void
}) {
  return (
    <div className="pa-plate" aria-label="96 孔板">
      {Array.from({ length: 96 }, (_, index) => {
        const id =
          String.fromCharCode(65 + Math.floor(index / 12)) + String((index % 12) + 1).padStart(2, '0')
        const label = labels.get(id)
        return (
          <button
            key={id}
            title={label ? id + ' · ' + label : id}
            aria-label={id}
            aria-pressed={id === selected}
            className={group?.includes(id) ? 'pa-group' : ''}
            disabled={!label}
            onClick={() => onPick(id)}
          >
            {id[0]}
            {(index % 12) + 1}
          </button>
        )
      })}
    </div>
  )
}

export function fmt(n: number | undefined, digits = 3) {
  return n != null && Number.isFinite(n) ? n.toFixed(digits) : '—'
}
