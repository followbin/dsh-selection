import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, test } from 'node:test'
import {
  MINI_ICON_FILES, MINI_ICON_MAX_BYTES, isMiniIconFile, readMiniIcon, removeMiniIcon, removeOtherMiniIcons, saveMiniIcon,
} from '../src/host/mini-icon.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
const GIF = Buffer.from('GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff!\xf9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;', 'binary')
const WEBP = Buffer.alloc(16)
WEBP.write('RIFF', 0, 'ascii')
WEBP.writeUInt32LE(8, 4)
WEBP.write('WEBP', 8, 'ascii')
WEBP.write('VP8 ', 12, 'ascii')
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9])

const dataUrl = (mime, bytes) => `data:${mime};base64,${bytes.toString('base64')}`

describe('mini icon files', () => {
  let dataDir

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), 'dsh-selection-icon-'))
  })

  afterEach(() => {
    rmSync(dataDir, { recursive: true, force: true })
  })

  test('supported image types are copied into the data directory and read back as data URLs', () => {
    for (const [mime, bytes, file] of [
      ['image/png', PNG, 'mini-icon.png'],
      ['image/jpeg', JPEG, 'mini-icon.jpg'],
      ['image/webp', WEBP, 'mini-icon.webp'],
      ['image/gif', GIF, 'mini-icon.gif'],
    ]) {
      const upload = dataUrl(mime, bytes)
      const saved = saveMiniIcon(dataDir, upload)
      assert.equal(saved.file, file)
      assert.equal(saved.mime, mime)
      assert.deepEqual(readFileSync(join(dataDir, file)), bytes)
      assert.deepEqual(readMiniIcon(dataDir, file), { mime, dataUrl: upload })
    }
    assert.deepEqual([...MINI_ICON_FILES].sort(), ['mini-icon.gif', 'mini-icon.jpg', 'mini-icon.png', 'mini-icon.webp'])
  })

  test('only a known copied file name can name an icon', () => {
    for (const file of MINI_ICON_FILES) assert.equal(isMiniIconFile(file), true)
    for (const file of ['', '../mini-icon.png', 'mini-icon.svg', 'mini-icon.png.bak', 'other.png', null, 1]) {
      assert.equal(isMiniIconFile(file), false, String(file))
      assert.equal(readMiniIcon(dataDir, file), null)
      removeMiniIcon(dataDir, file)
    }
  })

  test('bad image data, an unsupported type, a size over the limit, or a missing image are refused', () => {
    for (const image of [
      undefined, null, 1, '', 'not a data url',
      `data:image/png;base64,${JPEG.toString('base64')}`,
      `data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')}`,
      'data:image/png;base64,!!!!',
    ]) {
      assert.throws(() => saveMiniIcon(dataDir, image), /PNG, JPEG, WebP or GIF|invalid/, String(image))
    }
    assert.equal(existsSync(join(dataDir, 'mini-icon.png')), false, 'nothing should have been written')
    const oversized = dataUrl('image/png', Buffer.concat([PNG, Buffer.alloc(MINI_ICON_MAX_BYTES - PNG.length + 1)]))
    assert.throws(() => saveMiniIcon(dataDir, oversized), /too large/)
    assert.deepEqual(readMiniIcon(dataDir, 'mini-icon.png'), null, 'a missing file reads as no icon')
    removeMiniIcon(dataDir, 'mini-icon.png')
  })

  test('removing an icon deletes its file', () => {
    saveMiniIcon(dataDir, dataUrl('image/png', PNG))
    assert.equal(existsSync(join(dataDir, 'mini-icon.png')), true)
    removeMiniIcon(dataDir, 'mini-icon.png')
    assert.equal(existsSync(join(dataDir, 'mini-icon.png')), false)
    assert.equal(readMiniIcon(dataDir, 'mini-icon.png'), null)
  })

  test('removing other icons keeps only the one in use, and reset removes every copy', () => {
    for (const [mime, bytes] of [['image/png', PNG], ['image/jpeg', JPEG], ['image/webp', WEBP], ['image/gif', GIF]]) {
      saveMiniIcon(dataDir, dataUrl(mime, bytes))
    }
    removeOtherMiniIcons(dataDir, 'mini-icon.png')
    assert.equal(existsSync(join(dataDir, 'mini-icon.png')), true)
    for (const file of ['mini-icon.jpg', 'mini-icon.webp', 'mini-icon.gif']) {
      assert.equal(existsSync(join(dataDir, file)), false, `${file} was an old copy`)
    }
    removeOtherMiniIcons(dataDir)
    assert.equal(existsSync(join(dataDir, 'mini-icon.png')), false)
  })
})
