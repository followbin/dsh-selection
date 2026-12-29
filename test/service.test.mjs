import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { BadRequest, createSelectionService } from '../src/host/service.mjs'
import { DEFAULT_MINI_ICON_STYLE } from '../src/host/settings.mjs'

const directory = mkdtempSync(join(tmpdir(), 'dsh-selection-service-'))
after(() => rmSync(directory, { recursive: true, force: true }))

const llm = {
  listProviders: () => [{ id: 'deepseek-account' }],
  listModels: async () => [{ id: 'deepseek-flash' }],
  prepareCall: async (options) => ({ config: options, async *stream() { yield { type: 'text-delta', index: 0, text: 'ok' } } }),
}

describe('selection service (no toolbar process)', () => {
  test('settings patches merge into the current settings', async () => {
    const service = createSelectionService({ getLlm: () => llm, log: () => {}, dataDir: join(directory, 'a'), desktop: false })
    service.saveSettings({ disabledApps: ['Terminal'] })
    const saved = service.saveSettings({ toolbarSize: 3 })
    assert.deepEqual(saved.disabledApps, ['Terminal'], 'a patch without disabledApps keeps them')
    assert.equal(saved.toolbarSize, 3)
    assert.throws(() => service.saveSettings([]), BadRequest)
    await service.dispose()
  })

  test('reports an unsupported Host instead of starting the toolbar', async () => {
    const service = createSelectionService({ getLlm: () => llm, log: () => {}, dataDir: join(directory, 'b'), desktop: false })
    const { status } = service.getState()
    assert.equal(status.supported, false)
    assert.equal(status.worker, 'stopped')
    assert.throws(() => service.restartWorker(), BadRequest)
    await service.dispose()
  })

  test('model and custom-skill tests go through the model client', async () => {
    const service = createSelectionService({ getLlm: () => llm, log: () => {}, dataDir: join(directory, 'c'), desktop: false })
    const model = await service.testModel()
    assert.equal(model.ok, true)
    assert.equal(model.route.model, 'deepseek-flash')
    assert.equal((await service.testSkill({ prompt: 'Shout it', text: 'hi' })).output, 'ok')
    await assert.rejects(async () => service.testSkill({ prompt: '', text: 'hi' }), BadRequest)
    const broken = createSelectionService({ getLlm: () => undefined, log: () => {}, dataDir: join(directory, 'd'), desktop: false })
    assert.deepEqual((await broken.testModel()).error, { code: 'NO_LLM', detail: '' })
    await service.dispose()
    await broken.dispose()
  })

  test('disposing tells event subscribers to close', async () => {
    const service = createSelectionService({ getLlm: () => llm, log: () => {}, dataDir: join(directory, 'e'), desktop: false })
    const events = []
    service.subscribe((event) => events.push(event))
    await service.dispose()
    assert.deepEqual(events, ['closing'])
  })
})

/** A stand-in for the supervisor: records what the Host sends and lets a test speak as the worker. */
function fakeWorker() {
  const worker = { sent: [], restarts: 0, options: null, capture: null }
  worker.start = (options) => {
    // The screenshot worker is started through the same launcher; it is kept apart so these
    // tests drive the selection toolbar's process only.
    if (options.workerPath.endsWith(join('capture', 'worker', 'main.mjs'))) {
      worker.capture = { options, sent: [] }
      options.onState({ state: 'running', pid: 2 })
      return { send: (message) => worker.capture.sent.push(message), restart() {}, stop: async () => options.onState({ state: 'stopped', pid: null }) }
    }
    worker.options = options
    options.onState({ state: 'running', pid: 1 })
    return {
      send: (message) => worker.sent.push(message),
      restart: () => {
        worker.restarts += 1
        options.onState({ state: 'restarting', pid: null })
      },
      stop: async () => options.onState({ state: 'stopped', pid: null }),
    }
  }
  worker.emit = (message) => worker.options.onMessage(message)
  return worker
}

async function until(check, ms = 2000) {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > ms) throw new Error('timed out waiting')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

describe('selection service with a toolbar process', () => {
  const start = (name, { getLlm = () => llm, platform = 'darwin' } = {}) => {
    const worker = fakeWorker()
    const logs = []
    const opened = []
    const service = createSelectionService({
      getLlm,
      log: (level, message, fields) => logs.push({ level, message, fields }),
      dataDir: join(directory, name),
      desktop: true,
      platform,
      startWorker: worker.start,
      openExternal: (url) => opened.push(url),
    })
    return { service, worker, logs, opened }
  }

  test('the worker gets only what it draws and how it behaves, again after every change', async () => {
    const { service, worker } = start('w-config')
    service.saveSettings({ skills: [...service.getState().settings.skills, { id: 'custom-x', custom: true, enabled: true, name: 'X', icon: 'sparkles', prompt: 'Secret prompt' }] })
    worker.sent.length = 0
    worker.emit({ type: 'hello' })
    const [{ type, config }] = worker.sent
    assert.equal(type, 'config')
    assert.deepEqual(Object.keys(config).filter((key) => key !== 'locale').sort(), [
      'clipboardFallback', 'disabledApps', 'enabled', 'languages', 'maxTextLength',
      'miniIcon', 'miniIconStyle', 'searchTemplate', 'skills', 'toolbarSize', 'toolbarStyle', 'translateTarget', 'trigger',
    ])
    assert.ok(!JSON.stringify(config).includes('Secret prompt'), 'custom prompts stay in the Host')
    assert.match(config.searchTemplate, /%s/)
    service.saveSettings({ toolbarSize: 3 })
    assert.equal(worker.sent.at(-1).config.toolbarSize, 3)
    await service.dispose()
  })

  test('a chosen local image is copied into the plugin data, replaces the old icon, and reaches the worker', async () => {
    const { service, worker } = start('w-icon')
    const events = []
    service.subscribe((event, data) => events.push([event, data]))
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
    const pngUrl = `data:image/png;base64,${png.toString('base64')}`
    const first = service.setToolbarIcon({ image: pngUrl })
    assert.equal(first.settings.miniIcon, 'mini-icon.png')
    assert.equal(first.miniIcon, pngUrl)
    assert.deepEqual(readFileSync(join(directory, 'w-icon', 'mini-icon.png')), png)
    assert.equal(service.getState().miniIcon, pngUrl)
    assert.equal(worker.sent.at(-1).config.miniIcon, pngUrl)
    assert.equal(events.filter(([event]) => event === 'icon').at(-1)[1], pngUrl)

    const style = { size: 40, scale: 150, radius: 15 }
    service.saveSettings({ miniIconStyle: style })
    assert.deepEqual(service.getState().settings.miniIconStyle, style)
    assert.deepEqual(worker.sent.at(-1).config.miniIconStyle, style)

    const replacement = Buffer.concat([png, Buffer.from([0])])
    const replacementUrl = `data:image/png;base64,${replacement.toString('base64')}`
    const sentBefore = worker.sent.length
    service.setToolbarIcon({ image: replacementUrl })
    assert.equal(worker.sent.length, sentBefore + 1, 'the same file name still updates the worker')
    assert.equal(worker.sent.at(-1).config.miniIcon, replacementUrl)
    assert.equal(events.filter(([event]) => event === 'icon').at(-1)[1], replacementUrl)
    assert.deepEqual(readFileSync(join(directory, 'w-icon', 'mini-icon.png')), replacement)

    const jpegUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2w=='
    const jpeg = service.setToolbarIcon({ image: jpegUrl })
    assert.equal(jpeg.settings.miniIcon, 'mini-icon.jpg')
    assert.equal(jpeg.miniIcon, jpegUrl)
    assert.equal(worker.sent.at(-1).config.miniIcon, jpegUrl)
    assert.equal(existsSync(join(directory, 'w-icon', 'mini-icon.png')), false, 'the old icon is cleaned up')
    assert.equal(existsSync(join(directory, 'w-icon', 'mini-icon.jpg')), true)

    const cleared = service.setToolbarIcon({ image: null })
    assert.equal(cleared.settings.miniIcon, '')
    assert.equal(cleared.miniIcon, null)
    assert.deepEqual(cleared.settings.miniIconStyle, DEFAULT_MINI_ICON_STYLE, 'reset restores the default icon adjustments')
    assert.equal(worker.sent.at(-1).config.miniIcon, null)
    assert.deepEqual(worker.sent.at(-1).config.miniIconStyle, DEFAULT_MINI_ICON_STYLE)
    assert.equal(existsSync(join(directory, 'w-icon', 'mini-icon.jpg')), false)
    await service.dispose()
  })

  test('bad icon uploads are refused without touching the current icon, and restoring defaults removes it', async () => {
    const { service, worker } = start('w-icon-reset')
    const pngUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
    service.setToolbarIcon({ image: pngUrl })
    writeFileSync(join(directory, 'w-icon-reset', 'mini-icon.gif'), 'an old copy')
    assert.throws(() => service.setToolbarIcon({ image: 'data:image/svg+xml;base64,PHN2Zy8+' }), BadRequest)
    assert.throws(() => service.setToolbarIcon({ image: 'not an image' }), BadRequest)
    assert.throws(() => service.setToolbarIcon({}), BadRequest)
    assert.equal(service.getState().settings.miniIcon, 'mini-icon.png')
    assert.equal(service.getState().miniIcon, pngUrl)
    service.resetSettings()
    assert.equal(service.getState().settings.miniIcon, '')
    assert.equal(service.getState().miniIcon, null)
    assert.equal(worker.sent.at(-1).config.miniIcon, null)
    assert.equal(existsSync(join(directory, 'w-icon-reset', 'mini-icon.png')), false)
    assert.equal(existsSync(join(directory, 'w-icon-reset', 'mini-icon.gif')), false, 'old copies are cleaned too')
    await service.dispose()
  })

  test('a skill run streams back to the worker and the log names the route, never the text', async () => {
    const { service, worker, logs } = start('w-run')
    worker.emit({ type: 'run', requestId: 'r1', skillId: 'translate', text: 'PRIVATE-SELECTION-42' })
    await until(() => worker.sent.some((message) => message.done))
    assert.deepEqual(worker.sent.filter((message) => message.type === 'result'), [
      { type: 'result', requestId: 'r1', chunk: 'ok' },
      { type: 'result', requestId: 'r1', done: true },
    ])
    const finished = logs.find((entry) => entry.message === 'skill finished')
    assert.equal(finished.fields.provider, 'deepseek-account')
    assert.equal(finished.fields.model, 'deepseek-flash')
    assert.ok(!JSON.stringify(logs).includes('PRIVATE-SELECTION-42'))
    await service.dispose()
  })

  test('model errors can reach the panel without logging an echoed selection', async (t) => {
    const failing = { ...llm, prepareCall: async () => { throw new Error('synthetic selection') } }
    const { service, worker, logs } = start('w-private-error', { getLlm: () => failing })
    t.after(() => service.dispose())
    worker.emit({ type: 'run', requestId: 'err', skillId: 'translate', text: 'synthetic selection' })
    await until(() => worker.sent.some((message) => message.done))
    assert.equal(worker.sent.at(-1).error.detail, 'synthetic selection')
    assert.equal(logs.find((entry) => entry.message === 'skill failed').fields.code, 'MODEL_FAILED')
    assert.ok(!JSON.stringify(logs).includes('synthetic selection'))
  })

  test('an unknown skill comes back as a coded failure', async () => {
    const { service, worker } = start('w-unknown')
    worker.emit({ type: 'run', requestId: 'r2', skillId: 'no-such-skill', text: 'x' })
    await until(() => worker.sent.some((message) => message.requestId === 'r2'))
    assert.deepEqual(worker.sent.find((message) => message.requestId === 'r2'), {
      type: 'result', requestId: 'r2', error: { code: 'MODEL_FAILED', detail: 'unknown skill: no-such-skill' }, done: true,
    })
    await service.dispose()
  })

  test('cancelling a run, or restarting the worker, stops answers in flight without reporting them', async () => {
    const started = []
    const hanging = {
      ...llm,
      prepareCall: async (options) => ({
        config: options,
        async *stream({ signal }) {
          started.push(signal)
          await new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
        },
      }),
    }
    const { service, worker, logs } = start('w-cancel', { getLlm: () => hanging })
    worker.emit({ type: 'run', requestId: 'a', skillId: 'translate', text: 'x' })
    worker.emit({ type: 'run', requestId: 'b', skillId: 'explain', text: 'x' })
    await until(() => started.length === 2)
    worker.emit({ type: 'cancel', requestId: 'a' })
    service.restartWorker()
    await until(() => logs.filter((entry) => entry.message === 'skill cancelled').length === 2)
    assert.equal(worker.restarts, 1)
    assert.deepEqual(worker.sent.filter((message) => message.type === 'result'), [])
    await service.dispose()
  })

  test('recent apps are newest first, without duplicates, and capped', async () => {
    const { service, worker } = start('w-recent')
    for (const app of ['Safari', 'Notes', 'Safari', '', 7]) worker.emit({ type: 'selection', app })
    assert.deepEqual(service.getState().recentApps, ['Safari', 'Notes'])
    for (let i = 0; i < 20; i++) worker.emit({ type: 'selection', app: `App ${i}` })
    assert.equal(service.getState().recentApps.length, 12)
    assert.equal(service.getState().recentApps[0], 'App 19')
    await service.dispose()
  })

  test('a style switched on the toolbar is saved, ignoring unknown styles, and sent back to the worker', async () => {
    const { service, worker } = start('w-style')
    const events = []
    service.subscribe((event, data) => events.push([event, data]))
    for (const style of ['mini', 'icons']) {
      for (const ignored of ['tiny', 7, 'ICONS']) {
        const current = service.getState().settings.toolbarStyle
        worker.emit({ type: 'toolbar-style', style: ignored })
        assert.equal(service.getState().settings.toolbarStyle, current, `unknown style ${JSON.stringify(ignored)} is ignored`)
      }
      worker.emit({ type: 'toolbar-style', style })
      assert.equal(service.getState().settings.toolbarStyle, style)
      assert.equal(worker.sent.at(-1).config.toolbarStyle, style)
      assert.ok(events.some(([event, data]) => event === 'settings' && data.toolbarStyle === style), 'the settings page follows')
    }
    await service.dispose()
  })

  test('disabling an app from the toolbar saves it once and tells the settings page', async () => {
    const { service, worker } = start('w-disable')
    const events = []
    service.subscribe((event, data) => events.push([event, data]))
    for (const app of ['Terminal', 'Terminal', '', 42]) worker.emit({ type: 'disable-app', app })
    assert.deepEqual(service.getState().settings.disabledApps, ['Terminal'])
    assert.ok(events.some(([event, data]) => event === 'settings' && data.disabledApps.includes('Terminal')))
    await service.dispose()
  })

  test('status follows the worker process, the permission and the hook', async () => {
    const { service, worker } = start('w-status')
    assert.equal(service.getState().status.worker, 'running')
    assert.equal(service.getState().status.permission, 'unknown')
    worker.emit({ type: 'permission', trusted: false })
    assert.equal(service.getState().status.permission, 'denied')
    worker.emit({ type: 'permission', trusted: true })
    worker.emit({ type: 'ready', hookStarted: true })
    assert.equal(service.getState().status.permission, 'granted')
    assert.equal(service.getState().status.hook, true)
    await service.dispose()
    assert.equal(service.getState().status.worker, 'stopped')
  })

  test('"More settings" opens the page inside DSH; the permission button opens System Settings', async () => {
    const { service, worker, opened } = start('w-open')
    const events = []
    service.subscribe((event, data) => events.push([event, data]))
    worker.emit({ type: 'open-settings' })
    assert.deepEqual(events, [['navigate', { panel: 'dsh-selection' }]])
    assert.deepEqual(opened, ['dsh://open'])
    service.openPermissionSettings()
    assert.match(opened.at(-1), /^x-apple\.systempreferences:.*Privacy_Accessibility$/)
    await service.dispose()
  })

  test('worker log lines are forwarded with their level and fields', async () => {
    const { service, worker, logs } = start('w-log')
    worker.emit({ type: 'log', level: 'debug', message: 'overlay dismissed', fields: { reason: 'escape' } })
    assert.deepEqual(logs.at(-1), { level: 'debug', message: 'worker: overlay dismissed', fields: { reason: 'escape' } })
    await service.dispose()
  })

  test('Windows needs no permission; other desktops do not start the toolbar', async () => {
    const windows = start('w-win32', { platform: 'win32' })
    assert.equal(windows.service.getState().status.permission, 'granted')
    assert.throws(() => windows.service.openPermissionSettings(), BadRequest)
    await windows.service.dispose()
    const linux = start('w-linux', { platform: 'linux' })
    assert.equal(linux.service.getState().status.supported, false)
    assert.equal(linux.worker.options, null, 'no worker was started')
    await linux.service.dispose()
  })

  test('custom-skill tests tell the model who is answering', async () => {
    const requests = []
    const named = {
      ...llm,
      listModels: async () => [{ id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash' }],
      prepareCall: async (options) => ({
        config: options,
        async *stream(request) {
          requests.push(request)
          yield { type: 'text-delta', index: 0, text: 'ok' }
        },
      }),
    }
    const { service } = start('w-identity', { getLlm: () => named })
    const result = await service.testSkill({ prompt: 'Who are you?', text: 'hi' })
    assert.equal(result.route.modelName, 'DeepSeek-V4.1-Flash')
    assert.match(requests[0].system, /generated by the model DeepSeek-V4\.1-Flash\./)
    await service.dispose()
  })
})
