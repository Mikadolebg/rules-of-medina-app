import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { crc32, gunzipSync } from 'node:zlib'
import { expect, test } from 'vitest'
import { bytesToDownload, describePieces, needsInstall, packedFiles } from '../scripts/pieces.mjs'

// shared with RecipeTest.java, which rebuilds new.zip from old.zip with this list
const file = (name) => `android/app/src/testGithub/resources/${name}`
const apk = readFileSync(file('new.zip'))

/** Reads the list back: each part is either bytes, or the hash and length of a packed file. */
function read(list) {
  const parts = []
  let at = 4
  while (true) {
    const between = list.readUInt32BE(at)
    parts.push(list.subarray(at + 4, at + 4 + between))
    at += 4 + between
    const length = list.readUInt32BE(at)
    if (length === 0) return { format: list.readUInt32BE(0), parts, end: at + 4 }
    parts.push({ length, hash: list.subarray(at + 4, at + 36).toString('hex') })
    at += 36
  }
}

test('the list of pieces describes the whole APK', () => {
  const list = gunzipSync(describePieces(apk))
  const { format, parts, end } = read(list)
  expect(format).toBe(1)
  expect(end).toBe(list.length)
  let at = 0
  for (const part of parts) {
    const content = apk.subarray(at, at + part.length)
    if (Buffer.isBuffer(part)) expect(content.equals(part)).toBe(true)
    else expect(createHash('sha256').update(content).digest('hex')).toBe(part.hash)
    at += part.length
  }
  expect(at).toBe(apk.length)
  expect(parts.filter((part) => !Buffer.isBuffer(part))).toHaveLength(7) // the empty file is not worth a hash
})

test('the list used by the Android tests is up to date', () => {
  if (process.env.UPDATE_PIECES) writeFileSync(file('new.pieces'), describePieces(apk))
  expect(gunzipSync(readFileSync(file('new.pieces'))).equals(gunzipSync(describePieces(apk)))).toBe(true)
})

test('counts only what changed', () => {
  const changed = packedFiles(apk).slice(0, 5).filter((_, i) => [0, 2, 4].includes(i)) // classes.dex, a.webp and b.webp
  expect(bytesToDownload(readFileSync(file('old.zip')), apk)).toBe(changed.reduce((total, { start, end }) => total + end - start, 0))
  expect(bytesToDownload(apk, apk)).toBe(0)
})

test('refuses a file that is not an APK', () => {
  expect(() => packedFiles(Buffer.from('x'))).toThrow()
  expect(() => packedFiles(Buffer.alloc(1000))).toThrow()
})

/** Smallest possible APK: files that are not compressed. */
function apkOf(files) {
  const parts = Object.entries(files).map(([name, content]) => ({ name: Buffer.from(name), content: Buffer.from(content) }))
  let at = 0
  const [locals, list] = [[], []]
  for (const { name, content } of parts) {
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50)
    local.writeUInt16LE(name.length, 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50)
    entry.writeUInt32LE(crc32(content), 16)
    entry.writeUInt32LE(content.length, 20)
    entry.writeUInt16LE(name.length, 28)
    entry.writeUInt32LE(at, 42)
    locals.push(local, name, content)
    list.push(entry, name)
    at += 30 + name.length + content.length
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(parts.length, 10)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...locals, ...list, end])
}

test('knows which versions Android has to install', () => {
  const files = { 'AndroidManifest.xml': '1.0.5', 'classes.dex': 'code', 'META-INF/commit': 'a', 'assets/public/index.html': 'home', 'assets/capacitor.config.json': '{}' }
  const next = (changes) => needsInstall(apkOf(files), apkOf({ ...files, ...changes }))
  expect(next({ 'AndroidManifest.xml': '1.0.6', 'META-INF/commit': 'b', 'assets/public/index.html': 'new home', 'assets/public/new.js': 'x' })).toBe(false)
  expect(next({ 'classes.dex': 'new code' })).toBe(true)
  expect(next({ 'res/icon.png': 'icon' })).toBe(true)
  expect(next({ 'assets/capacitor.config.json': '{"a":1}' })).toBe(true)
})
