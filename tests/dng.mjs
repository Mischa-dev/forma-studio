// A tiny original, uncompressed, RGGB sensor fixture. Sixteen-bit samples,
// 12-bit white point, a neutral ramp and chromatic patches. No camera files.
export function rawFixture(width = 384, height = 256) {
  const offset = 4096
  const out = Buffer.alloc(offset + width * height * 2)
  out.write('II', 0)
  out.writeUInt16LE(42, 2)
  out.writeUInt32LE(8, 4)
  let data = 2048
  const tags = []
  const put = (tag, type, items) => {
    const entry = Buffer.alloc(12)
    entry.writeUInt16LE(tag)
    entry.writeUInt16LE(type, 2)
    entry.writeUInt32LE(items.length, 4)
    const size = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 10: 8 }[type]
    const bytes = Buffer.alloc(size * items.length)
    for (let j = 0; j < items.length; j++) {
      const pos = j * size,
        value = items[j]
      if (type < 3) bytes.writeUInt8(value, pos)
      if (type === 3) bytes.writeUInt16LE(value, pos)
      if (type === 4) bytes.writeUInt32LE(value, pos)
      if (type === 5 || type === 10) {
        bytes.writeInt32LE(Math.round(value * 1000000), pos)
        bytes.writeInt32LE(1000000, pos + 4)
      }
    }
    if (bytes.length <= 4) bytes.copy(entry, 8)
    else {
      entry.writeUInt32LE(data, 8)
      bytes.copy(out, data)
      data += bytes.length + (bytes.length % 2)
    }
    tags.push(entry)
  }
  const str = (k, s) => put(k, 2, Buffer.from(s + '\0'))
  put(254, 4, [0])
  put(256, 4, [width])
  put(257, 4, [height])
  put(258, 3, [16])
  put(259, 3, [1])
  put(262, 3, [32803])
  str(271, 'Forma')
  str(272, 'Studio CFA')
  put(273, 4, [offset])
  put(274, 3, [1])
  put(277, 3, [1])
  put(278, 4, [height])
  put(279, 4, [width * height * 2])
  put(284, 3, [1])
  put(33421, 3, [2, 2])
  put(33422, 1, [0, 1, 1, 2])
  put(50706, 1, [1, 3, 0, 0])
  put(50707, 1, [1, 1, 0, 0])
  str(50708, 'Forma Studio CFA')
  put(50710, 1, [0, 1, 2])
  put(50711, 3, [1])
  put(50713, 3, [1, 1])
  put(50714, 3, [64])
  put(50717, 3, [4095])
  put(50718, 5, [1, 1])
  put(50719, 3, [0, 0])
  put(50720, 3, [width, height])
  put(50721, 10, [3.24045, -1.53714, -0.49853, -0.96926, 1.87601, 0.04156, 0.05564, -0.20403, 1.05722])
  put(50728, 5, [1, 1, 1])
  put(50778, 3, [21])
  put(50829, 4, [0, 0, height, width])
  out.writeUInt16LE(tags.length, 8)
  Buffer.concat(tags).copy(out, 10)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const index = (x & 1) + (y & 1)
      const gain = y < height / 2 ? 1 : Math.floor((x / width) * 3) === index ? 1 : 0.1
      const luma = y < height / 2 ? (x / width) ** 2 : 0.14 + (y / height - 0.5) * 1.4
      out.writeUInt16LE(64 + Math.round(luma * gain * 4031), offset + 2 * (y * width + x))
    }
  return { name: 'Lumen.dng', mimeType: 'image/x-adobe-dng', buffer: out }
}
