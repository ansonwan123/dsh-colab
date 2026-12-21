/**
 * Pure-Node minimal OOXML (.docx) reader and writer using built-in `node:zlib`.
 *
 * Lets humans create valid `.docx` documents from the "+ New / Upload" menu,
 * edit `.docx` paragraphs directly in the browser or via the agent in
 * folder-only mode, and still upload/download full Word files seamlessly.
 *
 * @module dsh-colab/docx
 */

import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib'

function escapeXml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

function unescapeXml(text) {
  return String(text ?? '')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')
}

const CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`

const ROOT_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`

const DOC_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`

function buildDocumentXml(text) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n')
  const paras = lines.map((line) => {
    if (line === '') return '<w:p/>'
    return `<w:p><w:r><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>`
  }).join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${paras}<w:sectPr/></w:body>
</w:document>`
}

/** Build a standard ZIP buffer from `{ name, data }` entries. */
function buildZip(entries) {
  const locals = []
  const centrals = []
  let offset = 0

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8')
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf8')
    const compressed = deflateRawSync(raw)
    const crc = crc32(raw) >>> 0

    const local = Buffer.alloc(30 + nameBuf.length)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(8, 8)
    local.writeUInt16LE(0, 10)
    local.writeUInt16LE(0x5421, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(compressed.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    local.writeUInt16LE(0, 28)
    nameBuf.copy(local, 30)

    const central = Buffer.alloc(46 + nameBuf.length)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(8, 10)
    central.writeUInt16LE(0, 12)
    central.writeUInt16LE(0x5421, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(compressed.length, 20)
    central.writeUInt32LE(raw.length, 24)
    central.writeUInt16LE(nameBuf.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    central.writeUInt32LE(0, 38)
    central.writeUInt32LE(offset, 42)
    nameBuf.copy(central, 46)

    locals.push(local, compressed)
    centrals.push(central)
    offset += local.length + compressed.length
  }

  const centralBuf = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  return Buffer.concat([...locals, centralBuf, eocd])
}

/** Extract `word/document.xml` from a ZIP buffer by scanning its Central Directory. */
function extractZipEntry(buffer, targetName) {
  let eocdOffset = -1
  const minOffset = Math.max(0, buffer.length - 65557)
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }
  if (eocdOffset < 0) return undefined

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10)
  let pos = buffer.readUInt32LE(eocdOffset + 16)
  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (pos + 46 > buffer.length || buffer.readUInt32LE(pos) !== 0x02014b50) break
    const method = buffer.readUInt16LE(pos + 10)
    const compressedSize = buffer.readUInt32LE(pos + 20)
    const nameLen = buffer.readUInt16LE(pos + 28)
    const extraLen = buffer.readUInt16LE(pos + 30)
    const commentLen = buffer.readUInt16LE(pos + 32)
    const localHeaderOffset = buffer.readUInt32LE(pos + 42)
    const name = buffer.toString('utf8', pos + 46, pos + 46 + nameLen)
    pos += 46 + nameLen + extraLen + commentLen

    if (name !== targetName) continue
    if (localHeaderOffset + 30 > buffer.length || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) return undefined
    const lNameLen = buffer.readUInt16LE(localHeaderOffset + 26)
    const lExtraLen = buffer.readUInt16LE(localHeaderOffset + 28)
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen
    const slice = buffer.subarray(dataStart, dataStart + compressedSize)
    if (method === 0) return slice
    if (method === 8) return inflateRawSync(slice)
    return undefined
  }
  return undefined
}

/**
 * Create a valid `.docx` ZIP buffer containing `text` (one paragraph per newline).
 * @param text - plain document text.
 * @returns binary `.docx` buffer.
 */
export function buildDocx(text) {
  return buildZip([
    { name: '[Content_Types].xml', data: CONTENT_TYPES_XML },
    { name: '_rels/.rels', data: ROOT_RELS_XML },
    { name: 'word/_rels/document.xml.rels', data: DOC_RELS_XML },
    { name: 'word/document.xml', data: buildDocumentXml(text) },
  ])
}

/**
 * Extract readable paragraph text from a `.docx` buffer.
 * Handles 0-byte placeholder files cleanly as empty text.
 * @param buffer - `.docx` bytes.
 * @returns `{ ok: true, text }` or `{ ok: false }`.
 */
export function readDocxText(buffer) {
  if (!Buffer.isBuffer(buffer)) return { ok: false, text: '' }
  if (buffer.length === 0) return { ok: true, text: '' }
  try {
    const xmlBuf = extractZipEntry(buffer, 'word/document.xml')
    if (xmlBuf === undefined) return { ok: false, text: '' }
    const xml = xmlBuf.toString('utf8')
    const paras = xml.match(/<w:p\b[^>]*\/>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) ?? []
    const lines = paras.map((para) => {
      if (para.endsWith('/>')) return ''
      const withBreaks = para
        .replace(/<w:tab\b[^>]*\/>/g, '\t')
        .replace(/<w:(?:br|cr)\b[^>]*\/>/g, '\n')
      const runs = []
      const re = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g
      let match
      while ((match = re.exec(withBreaks)) !== null) {
        runs.push(unescapeXml(match[1]))
      }
      return runs.join('')
    })
    return { ok: true, text: lines.join('\n') }
  } catch {
    return { ok: false, text: '' }
  }
}
