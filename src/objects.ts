export type ObjectStats = { id: number; area: number; mean: number; x: number; y: number }

export function summarize(gray: Uint8Array, labels: Uint32Array, width: number) {
  const counts = new Map<number, ObjectStats>()
  for (let i = 0; i < labels.length; i++) {
    const id = labels[i]
    if (!id) continue
    let v = counts.get(id)
    if (!v) {
      v = { id, area: 0, mean: 0, x: 0, y: 0 }
      counts.set(id, v)
    }
    v.area++
    v.mean += gray[i]
    v.x += i % width
    v.y += Math.floor(i / width)
  }
  return Array.from(counts.values(), (v) => ({
    ...v,
    mean: v.mean / v.area,
    x: v.x / v.area,
    y: v.y / v.area,
  })).sort((a, b) => a.id - b.id)
}

export function components(gray: Uint8Array, width: number, threshold: number) {
  const labels = new Uint32Array(gray.length)
  const queue = new Uint32Array(gray.length)
  let id = 0
  for (let i = 0; i < gray.length; i++) {
    if (labels[i] || gray[i] <= threshold) continue
    labels[i] = ++id
    queue[0] = i
    let length = 1
    for (let k = 0; k < length; k++) {
      const j = queue[k]
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const next = j + width * dy + dx
          if (
            (j % width) + dx < 0 ||
            (j % width) + dx >= width ||
            next < 0 ||
            next >= gray.length ||
            labels[next] ||
            gray[next] <= threshold
          )
            continue
          labels[next] = id
          queue[length++] = next
        }
    }
  }
  return labels
}

export function otsu(gray: Uint8Array) {
  const hist = new Uint32Array(256)
  let total = 0
  for (const v of gray) {
    hist[v]++
    total += v
  }
  let bw = 0,
    bs = 0,
    best = -1,
    threshold = 0
  for (let i = 0; i < 256; i++) {
    bw += hist[i]
    bs += i * hist[i]
    const fw = gray.length - bw
    if (!bw || !fw) continue
    const score = bw * fw * (bs / bw - (total - bs) / fw) ** 2
    if (score > best) {
      best = score
      threshold = i
    }
  }
  return threshold
}

export function borderLabels(labels: Uint32Array, width: number) {
  const ids = new Set<number>()
  for (let x = 0; x < width; x++) {
    ids.add(labels[x])
    ids.add(labels[labels.length - width + x])
  }
  for (let i = width; i < labels.length - width; i += width) {
    ids.add(labels[i])
    ids.add(labels[i + width - 1])
  }
  ids.delete(0)
  return ids
}
