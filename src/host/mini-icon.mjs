// The mini toolbar's custom icon: validated image bytes kept in the plugin's own data directory.
// Settings store only the file name, so the file can be replaced alongside settings writes.
import { readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { writeFileAtomic } from './files.mjs'

export const MINI_ICON_MAX_BYTES = 2 * 1024 * 1024

const TYPES = Object.freeze([
  {
    mime: 'image/png',
    ext: 'png',
    matches: (bytes) => bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  {
    mime: 'image/jpeg',
    ext: 'jpg',
    matches: (bytes) => bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  },
  {
    mime: 'image/webp',
    ext: 'webp',
    matches: (bytes) => bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP',
  },
  {
    mime: 'image/gif',
    ext: 'gif',
    matches: (bytes) => bytes.length >= 6 && ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6)),
  },
])

/** The file names a normalized setting may carry. */
export const MINI_ICON_FILES = Object.freeze(TYPES.map((type) => `mini-icon.${type.ext}`))
const BY_FILE = new Map(TYPES.map((type) => [`mini-icon.${type.ext}`, type]))
const BY_MIME = new Map(TYPES.map((type) => [type.mime, type]))

export class MiniIconError extends Error {}

export function isMiniIconFile(value) {
  return typeof value === 'string' && BY_FILE.has(value)
}

function decodeMiniIcon(value) {
  if (typeof value !== 'string') throw new MiniIconError('choose a PNG, JPEG, WebP or GIF image')
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(value)
  if (!match) throw new MiniIconError('choose a PNG, JPEG, WebP or GIF image')
  const declared = BY_MIME.get(match[1].toLowerCase())
  if (!declared || match[2].length % 4 !== 0) throw new MiniIconError('the image data is invalid')
  const bytes = Buffer.from(match[2], 'base64')
  if (!bytes.length) throw new MiniIconError('the image data is invalid')
  if (bytes.length > MINI_ICON_MAX_BYTES) throw new MiniIconError('the image is too large (2 MB maximum)')
  if (!declared.matches(bytes)) throw new MiniIconError('the image data is invalid')
  return { bytes, type: declared }
}

/** Writes a validated upload as `mini-icon.<ext>` and returns the name to put in settings. */
export function saveMiniIcon(dataDir, image) {
  const { bytes, type } = decodeMiniIcon(image)
  const file = `mini-icon.${type.ext}`
  writeFileAtomic(join(dataDir, file), bytes)
  return { file, mime: type.mime }
}

/** The current custom icon as a data URL, or null when there is none (or its file is gone). */
export function readMiniIcon(dataDir, file) {
  const type = BY_FILE.get(file)
  if (!type) return null
  try {
    const bytes = readFileSync(join(dataDir, file))
    return { mime: type.mime, dataUrl: `data:${type.mime};base64,${bytes.toString('base64')}` }
  } catch (error) {
    if (error?.code === 'ENOENT') return null
    throw error
  }
}

/** Removes an icon file that is no longer in use; a missing file is already cleaned up. */
export function removeMiniIcon(dataDir, file) {
  if (!isMiniIconFile(file)) return
  try {
    unlinkSync(join(dataDir, file))
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
}

/** Removes every copied mini icon except the file currently in use (all of them when none is). */
export function removeOtherMiniIcons(dataDir, keep = '') {
  for (const file of MINI_ICON_FILES) {
    if (file !== keep) removeMiniIcon(dataDir, file)
  }
}
