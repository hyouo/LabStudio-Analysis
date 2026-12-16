interface Channel {
  name: string
  label: string
  offset: number
  width: number
  modulus: number
}

function readText(bytes: Uint8Array) {
  const text = new TextDecoder().decode(bytes)
  const delimiter = text[0],
    end = text.lastIndexOf(delimiter)
  const fields: string[] = []
  let word = ''
  for (let i = 1; i <= end; i++) {
    if (text[i] !== delimiter) word += text[i]
    else if (i + 1 < end && text[i + 1] === delimiter) {
      word += delimiter
      i++
    } else {
      fields.push(word)
      word = ''
    }
  }
  if (!fields.length || fields.length % 2) throw Error('FCS 关键词与取值不匹配。')
  const meta: Record<string, string> = Object.create(null)
  for (let i = 0; i < fields.length; i += 2) meta[fields[i].toUpperCase()] = fields[i + 1]
  return meta
}

export function readFcs(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer)
  const head = new TextDecoder().decode(bytes.subarray(0, 58))
  const version = head.slice(0, 6)
  if (!['FCS2.0', 'FCS3.0', 'FCS3.1'].includes(version)) throw Error('请打开 FCS 2.0、3.0 或 3.1 文件。')
  const offset = (start: number) => Number(head.slice(start, start + 8))
  const tb = offset(10),
    te = offset(18)
  if (!Number.isInteger(tb) || !Number.isInteger(te) || tb < 58 || te < tb || te >= bytes.length)
    throw Error('FCS 文件头或 TEXT 区段不完整。')
  const meta = readText(bytes.subarray(tb, te + 1))
  const type = meta.$DATATYPE
  if (meta.$MODE !== 'L' || !['F', 'D', 'I'].includes(type) || Number(meta.$NEXTDATA || 0) !== 0)
    throw Error('仅支持单数据集的列表模式 FCS 文件（F、D 或 I）。')
  const order = meta.$BYTEORD?.replace(/\s+/g, '')
  const little = order === '1,2,3,4' || order === '1,2'
  if (!little && order !== '4,3,2,1' && order !== '2,1') throw Error('无法识别 FCS 字节序。')

  const n = Number(meta.$PAR),
    count = Number(meta.$TOT)
  if (!Number.isSafeInteger(n) || n < 1 || !Number.isSafeInteger(count) || count < 1)
    throw Error('文件缺少通道或事件。')
  const channels: Channel[] = []
  let stride = 0
  for (let i = 1; i <= n; i++) {
    const prefix = '$P' + i
    const name = meta[prefix + 'N'],
      stain = meta[prefix + 'S']
    const bits = Number(meta[prefix + 'B']),
      range = Number(meta[prefix + 'R'])
    if (!name || (order.length === 3 && bits > 16)) throw Error('第 ' + i + ' 个通道信息不完整。')
    if (type === 'I') {
      if (![8, 16, 24, 32].includes(bits) || !Number.isInteger(range) || range < 1 || range > 2 ** bits)
        throw Error('整数通道需要有效范围和 8、16、24 或 32 位字节对齐。')
    } else if (bits !== (type === 'F' ? 32 : 64)) throw Error('浮点通道位宽与声明不符。')
    channels.push({
      name,
      label: stain && stain !== name ? name + ' · ' + stain : name,
      width: bits / 8,
      modulus: type === 'I' ? 2 ** Math.ceil(Math.log2(range)) : 0,
      offset: stride,
    })
    stride += bits / 8
  }

  const start = offset(26) || Number(meta.$BEGINDATA)
  const end = offset(34) || Number(meta.$ENDDATA)
  const size = stride * count,
    last = start + size - 1
  // 部分采集程序将结束位置写成最后一个字节的下一位。
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(size) ||
    start <= te ||
    last >= bytes.length ||
    (end !== last && end !== last + 1) ||
    (Number(meta.$BEGINDATA) > 0 && Number(meta.$BEGINDATA) !== start) ||
    (Number(meta.$ENDDATA) > 0 && Number(meta.$ENDDATA) !== end)
  )
    throw Error('FCS 数据区大小与事件数不符。')
  const data = new DataView(buffer, start, size)
  function readChannel(index: number) {
    const channel = channels[index]
    const values = new Float64Array(count)
    const { width, modulus } = channel
    let min = Infinity,
      max = -Infinity
    for (let i = 0, pos = channel.offset; i < count; i++, pos += stride) {
      let v = 0
      if (type === 'F') v = data.getFloat32(pos, little)
      else if (type === 'D') v = data.getFloat64(pos, little)
      else {
        for (let j = 0; j < width; j++) v = v * 256 + data.getUint8(pos + (little ? width - 1 - j : j))
        v %= modulus
      }
      if (!Number.isFinite(v)) throw Error(channel.name + ' 含非有限读数，无法绘制。')
      values[i] = v
      min = Math.min(v, min)
      max = Math.max(v, max)
    }
    return { values, min, max }
  }
  const teaching = /^(Teaching derivative|Synthetic)/i.test(meta.LABSTUDIO_SOURCE || '')
  const origin = teaching ? '教学衍生' : meta.$ORIGINALITY === 'DataModified' ? '已修改数据' : ''
  const spill = Boolean(meta.$SPILLOVER || meta.SPILL || meta.SPILLOVER || meta.$SPILL || meta.$COMP)
  return { version, count, channels, readChannel, origin, spill, instrument: meta.$CYT, date: meta.$DATE }
}

export type Sample = ReturnType<typeof readFcs>
export type Axis = ReturnType<Sample['readChannel']>
export type Gate = { left: number; right: number; low: number; high: number }

function inside(x: number, y: number, gate: Gate) {
  return x >= gate.left && x <= gate.right && y >= gate.low && y <= gate.high
}

export function gateRows(x: Axis, y: Axis, gate: Gate) {
  const indices = new Uint32Array(x.values.length)
  let n = 0
  for (let i = 0; i < x.values.length; i++) {
    if (inside(x.values[i], y.values[i], gate)) indices[n++] = i
  }
  return indices.subarray(0, n)
}

export function summarize(x: Axis, y: Axis, gate?: Gate) {
  let n = 0,
    meanX = 0,
    meanY = 0
  for (let i = 0; i < x.values.length; i++) {
    const xv = x.values[i],
      yv = y.values[i]
    if (gate && !inside(xv, yv, gate)) continue
    n++
    meanX += (xv - meanX) / n
    meanY += (yv - meanY) / n
  }
  return { n, meanX, meanY }
}
