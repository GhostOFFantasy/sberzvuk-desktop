// Из одного оригинала создаём ресурсы Tauri, значок окна и PNG для интерфейса.
// node scripts/render-brand.mjs [папка для промежуточных PNG]
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const icons = join(root, 'src-tauri', 'icons')
const dest = mkdtempSync(join(process.argv[2] || tmpdir(), 'nova-icon-'))
const sizes = [16, 20, 24, 28, 32, 36, 40, 44, 48, 56, 60, 64, 72, 80, 96, 128, 256]
execFileSync(process.execPath, [
  'node_modules/@tauri-apps/cli/tauri.js', 'icon', 'assets/icon.png', '-o', dest,
  ...sizes.flatMap(size => ['-p', String(size)]),
], { cwd: root, stdio: 'inherit' })

// ICO хранит исходные PNG с альфа-каналом. Для 256 пикселей в каталоге записывается 0.
const directory = Buffer.alloc(6 + 16 * sizes.length)
directory.writeUInt16LE(1, 2)
directory.writeUInt16LE(sizes.length, 4)
let offset = directory.length
const images = new Map()
for (const [i, size] of sizes.entries()) {
  const png = readFileSync(join(dest, `${size}x${size}.png`))
  if (png.readUInt32BE(16) !== size || png.readUInt32BE(20) !== size || png[24] !== 8 || png[25] !== 6) {
    throw new Error(`Ожидается PNG RGBA8 размером ${size}×${size}`)
  }
  const entry = 6 + 16 * i
  directory[entry] = directory[entry + 1] = size === 256 ? 0 : size
  directory.writeUInt16LE(1, entry + 4)
  directory.writeUInt16LE(32, entry + 6)
  directory.writeUInt32LE(png.length, entry + 8)
  directory.writeUInt32LE(offset, entry + 12)
  offset += png.length
  images.set(size, png)
}
const ico = Buffer.concat([directory, ...images.values()])
writeFileSync(join(icons, 'icon.ico'), ico)
writeFileSync(join(root, 'assets', 'icon.ico'), ico)
writeFileSync(join(icons, '32x32.png'), images.get(32))
writeFileSync(join(icons, '128x128.png'), images.get(128))
writeFileSync(join(icons, '128x128@2x.png'), images.get(256))
writeFileSync(join(root, 'src', 'renderer', 'brand.png'), images.get(256))
