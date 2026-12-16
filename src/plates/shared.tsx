import { useEffect, useState } from 'react'
import './plates.css'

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
