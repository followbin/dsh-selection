import assert from 'node:assert/strict'
import { test } from 'node:test'
import { windowsTweaks } from '../src/worker/native-window.mjs'

test('Windows uses the destination work area and DPI for a non-activating move', () => {
  const moves = []
  let dpi = 144
  const api = {
    MonitorFromRect(area, flags) {
      assert.deepEqual(area, { left: -900, top: 300, right: -899, bottom: 301 })
      assert.equal(flags, 2)
      return 7
    },
    GetMonitorInfoW(handle, info) {
      assert.equal(handle, 7)
      assert.equal(info.size, 40)
      info.work = { left: -1920, top: 60, right: 0, bottom: 1080 }
      return true
    },
    GetDpiForMonitor(handle, type, x, y) {
      assert.deepEqual([handle, type], [7, 0])
      x[0] = y[0] = dpi
      return dpi ? 0 : -1
    },
    GetWindowLongPtrW: () => 0,
    SetWindowLongPtrW() {},
    SetWindowPos: (...args) => moves.push(args),
  }
  const tweaks = windowsTweaks({
    struct: (name) => name,
    sizeof: () => 40,
    load: () => ({ func: (signature) => api[signature.match(/(\w+)\(/)[1]] }),
  })
  const point = { x: -900, y: 300 }
  const display = tweaks.displayBoundsAt(point)
  assert.deepEqual(display, { x: -1280, y: 40, width: 1280, height: 680, scale: 1.5 })
  const window = tweaks.adopt({ getNativeHandle: () => 42 })
  window.setBounds({ x: -600, y: 200, width: 200, height: 48 }, display.scale)
  assert.deepEqual(moves, [[42, 0, -900, 300, 300, 72, 0x14]])
  dpi = 0
  assert.equal(tweaks.displayBoundsAt(point), null)
})
