import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { ModelError, createModelClient } from '../src/host/llm.mjs'
import { normalizeSettings } from '../src/host/settings.mjs'

function fakeLlm({ routes = { 'deepseek-account': ['deepseek-pro', 'deepseek-flash'], other: ['m1'] }, chunks = [], rejectOff = false, calls = [] } = {}) {
  return {
    listProviders: () => Object.keys(routes).map((id) => ({ id })),
    listModels: async (provider) => routes[provider].map((id) => ({ id })),
    prepareCall: async (options) => {
      calls.push(options)
      if (rejectOff && options.reasoningEffort === 'off') throw Object.assign(new Error('unsupported effort'), { code: 'UNSUPPORTED_REASONING_EFFORT' })
      return {
        config: { ...options },
        async *stream(request) {
          calls.push(request)
          for (const chunk of chunks) yield chunk
        },
      }
    },
  }
}

const settings = normalizeSettings({})
const collect = async (iterable) => {
  let text = ''
  for await (const chunk of iterable) text += chunk
  return text
}

describe('model client', () => {
  test('only Auto may fall back to Flash or another available route', async () => {
    const client = createModelClient({ getLlm: () => fakeLlm() })
    assert.deepEqual(await client.resolveRoute(settings).then(({ provider, model }) => [provider, model]), ['deepseek-account', 'deepseek-flash'])
    const chosen = normalizeSettings({ model: { provider: 'other', model: 'm1' } })
    assert.equal((await client.resolveRoute(chosen)).model, 'm1')
    const gone = normalizeSettings({ model: { provider: 'other', model: 'deleted' } })
    await assert.rejects(client.resolveRoute(gone), { code: 'MODEL_UNAVAILABLE' })
    let prompted = false
    const prompt = () => { prompted = true; return { system: '', user: 'private' } }
    await assert.rejects(collect(client.stream({ settings: gone, prompt, signal: new AbortController().signal })), { code: 'MODEL_UNAVAILABLE' })
    assert.equal(prompted, false)
    const plain = createModelClient({ getLlm: () => fakeLlm({ routes: { a: ['x'], b: ['y'] } }) })
    assert.equal((await plain.resolveRoute(settings)).model, 'x')
  })

  test('streams text deltas with thinking off and the system prompt attached', async () => {
    const calls = []
    const client = createModelClient({ getLlm: () => fakeLlm({ calls, chunks: [
      { type: 'block-start', index: 0, blockType: 'text' },
      { type: 'text-delta', index: 0, text: 'Hel' },
      { type: 'text-delta', index: 0, text: 'lo' },
      { type: 'finish', reason: { kind: 'stop' } },
    ] }) })
    const text = await collect(client.stream({ settings, prompt: () => ({ system: 'S', user: 'U' }), signal: new AbortController().signal }))
    assert.equal(text, 'Hello')
    assert.equal(calls[0].reasoningEffort, 'off')
    assert.equal(calls[1].system, 'S')
    assert.deepEqual(calls[1].messages, [{ role: 'user', content: [{ type: 'text', text: 'U' }] }])
  })

  test('builds the prompt for the route that will answer', async () => {
    const calls = []
    const seen = []
    const client = createModelClient({ getLlm: () => fakeLlm({ calls, chunks: [{ type: 'text-delta', index: 0, text: 'ok' }] }) })
    const prompt = (route) => {
      seen.push([route.provider, route.model])
      return { system: `S ${route.modelName}`, user: 'U' }
    }
    await collect(client.stream({ settings, prompt, signal: new AbortController().signal }))
    assert.deepEqual(seen, [['deepseek-account', 'deepseek-flash']])
    assert.equal(calls[1].system, 'S deepseek-flash')
  })

  test('providers are listed at once, and callers waiting together share one listing', async () => {
    let calls = 0
    let open = 0
    let most = 0
    const llm = {
      listProviders: () => [{ id: 'a' }, { id: 'b' }],
      listModels: async (provider) => {
        calls += 1
        most = Math.max(most, ++open)
        await new Promise((resolve) => setTimeout(resolve, 10))
        open -= 1
        return [{ id: `${provider}-model` }]
      },
    }
    const client = createModelClient({ getLlm: () => llm })
    const [first, second] = await Promise.all([client.listRoutes(), client.listRoutes()])
    assert.equal(first, second)
    assert.equal(calls, 2, 'one listing for both callers')
    assert.equal(most, 2, 'both providers at the same time')
    assert.deepEqual(first.map((route) => route.model), ['a-model', 'b-model'])
  })

  test('an empty or partial list is not cached, so a sign-in shows up on the next click', async () => {
    let routes = {}
    let failing = false
    const llm = {
      listProviders: () => Object.keys(routes).map((id) => ({ id })),
      listModels: async (provider) => {
        if (failing && provider === 'b') throw new Error('offline')
        return routes[provider].map((id) => ({ id }))
      },
    }
    const client = createModelClient({ getLlm: () => llm, log: () => {} })
    assert.deepEqual(await client.listRoutes(), [])
    routes = { a: ['m1'], b: ['m2'] }
    failing = true
    assert.deepEqual((await client.listRoutes()).map((route) => route.model), ['m1'])
    failing = false
    assert.deepEqual((await client.listRoutes()).map((route) => route.model), ['m1', 'm2'])
  })

  test('a listing under way when DSH announces new providers is neither joined nor cached', async () => {
    let routes = { old: ['m-old'] }
    let release
    const gate = new Promise((resolve) => { release = resolve })
    const llm = {
      listProviders: () => Object.keys(routes).map((id) => ({ id })),
      listModels: async (provider) => {
        const models = routes[provider].map((id) => ({ id }))
        if (provider === 'old') await gate
        return models
      },
    }
    const client = createModelClient({ getLlm: () => llm })
    const stale = client.listRoutes()
    routes = { fresh: ['m-new'] }
    client.invalidate()
    assert.deepEqual((await client.listRoutes()).map((route) => route.model), ['m-new'], 'a new listing, not the old one')
    release()
    assert.deepEqual((await stale).map((route) => route.model), ['m-old'])
    assert.deepEqual((await client.listRoutes()).map((route) => route.model), ['m-new'], 'the old result was not cached')
  })

  test('only an unsupported-effort rejection is remembered, and invalidate forgets it', async () => {
    const calls = []
    let reason = 'UNSUPPORTED_REASONING_EFFORT'
    const llm = fakeLlm({ calls, chunks: [{ type: 'text-delta', index: 0, text: 'ok' }] })
    llm.prepareCall = async (options) => {
      calls.push(options.reasoningEffort ?? 'default')
      if (options.reasoningEffort === 'off') throw Object.assign(new Error('no'), { code: reason })
      return { config: options, async *stream() { yield { type: 'text-delta', index: 0, text: 'ok' } } }
    }
    const client = createModelClient({ getLlm: () => llm, log: () => {} })
    const run = () => collect(client.stream({ settings, prompt: () => ({ system: '', user: '' }), signal: new AbortController().signal }))
    await run()
    await run()
    assert.deepEqual(calls, ['off', 'default', 'default'], 'the second click skips "off"')
    client.invalidate()
    calls.length = 0
    reason = 'NETWORK'
    await assert.rejects(run(), { code: 'MODEL_FAILED' })
    await assert.rejects(run(), { code: 'MODEL_FAILED' })
    assert.deepEqual(calls, ['off', 'off'], 'a network failure never changes the requested effort')
  })

  test('routes without an "off" effort use their default', async () => {
    const calls = []
    const client = createModelClient({ getLlm: () => fakeLlm({ calls, rejectOff: true, chunks: [{ type: 'text-delta', index: 0, text: 'ok' }] }), log: () => {} })
    assert.equal(await collect(client.stream({ settings, prompt: () => ({ system: '', user: '' }), signal: new AbortController().signal })), 'ok')
    assert.equal(calls[1].reasoningEffort, undefined)
  })

  test('failures map to stable codes', async () => {
    const signal = new AbortController().signal
    const code = (getLlm, chunks) => collect(createModelClient({ getLlm }).stream({ settings, prompt: () => ({ system: '', user: '' }), signal, chunks }))
      .then(() => 'none', (error) => (error instanceof ModelError ? error.code : String(error)))
    assert.equal(await code(() => undefined), 'NO_LLM')
    assert.equal(await code(() => fakeLlm({ routes: {} })), 'NO_MODEL')
    assert.equal(await code(() => fakeLlm({ chunks: [{ type: 'finish', reason: { kind: 'error', failure: { message: 'quota' } } }] })), 'MODEL_FAILED')
    assert.equal(await code(() => fakeLlm({ chunks: [{ type: 'finish', reason: { kind: 'stop' } }] })), 'EMPTY')
  })

  test('a cancelled request rejects with the caller’s reason', async () => {
    const controller = new AbortController()
    const llm = fakeLlm({ chunks: [{ type: 'text-delta', index: 0, text: 'a' }] })
    llm.prepareCall = async (options, signal) => {
      controller.abort(new Error('user dismissed'))
      signal.throwIfAborted()
    }
    await assert.rejects(collect(createModelClient({ getLlm: () => llm }).stream({ settings, prompt: () => ({ system: '', user: '' }), signal: controller.signal })), /user dismissed/)
  })

  test('cancel and retry in one turn detach the old listing before its late result', async () => {
    let release
    const first = new Promise((resolve) => { release = resolve })
    const llm = fakeLlm({ routes: { provider: ['current'] }, chunks: [{ type: 'text-delta', text: 'ok' }] })
    let count = 0
    llm.listModels = async () => ++count === 1 ? first : [{ id: 'current' }]
    const client = createModelClient({ getLlm: () => llm })
    const run = (signal) => collect(client.stream({ settings, prompt: () => ({ system: '', user: '' }), signal }))
    const controller = new AbortController()
    const cancelled = assert.rejects(run(controller.signal), { name: 'AbortError' })
    controller.abort()
    const retry = run(new AbortController().signal)
    assert.equal(count, 2)
    release([{ id: 'stale' }])
    await cancelled
    assert.equal(await retry, 'ok')
    assert.equal((await client.resolveRoute(settings)).model, 'current')
  })

  for (const stage of ['prepare', 'first chunk', 'next chunk']) {
    test(`a stalled ${stage} cannot hold cancellation or timeout open`, async (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] })
      for (const cancel of [true, false]) {
        const llm = fakeLlm()
        const controller = new AbortController()
        const stuck = () => new Promise(() => {})
        llm.prepareCall = stage === 'prepare' ? stuck : async (config) => ({
          config,
          async *stream() {
            if (stage === 'next chunk') yield { type: 'text-delta', text: 'partial' }
            await stuck()
          },
        })
        const client = createModelClient({ getLlm: () => llm })
        const pending = collect(client.stream({ settings, signal: controller.signal, prompt: () => ({ system: '', user: 'x' }) }))
        const rejected = assert.rejects(pending, cancel ? { name: 'AbortError' } : { code: 'TIMEOUT' })
        await new Promise((resolve) => setImmediate(resolve))
        if (cancel) controller.abort()
        else t.mock.timers.tick(stage === 'next chunk' ? 45_000 : 60_000)
        await rejected
      }
    })
  }

  test('an answer cut short by the output limit is not a success', async () => {
    const llm = fakeLlm({ chunks: [
      { type: 'text-delta', text: 'partial' },
      { type: 'finish', reason: { kind: 'max-tokens' } },
    ] })
    const client = createModelClient({ getLlm: () => llm })
    const prompt = () => ({ system: '', user: 'x' })
    await assert.rejects(collect(client.stream({ settings, prompt, signal: new AbortController().signal })), { code: 'TRUNCATED' })
  })
})

test('a stalled provider does not block Auto or redirect an explicit selection', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const calls = []
  const warnings = []
  const llm = fakeLlm({ routes: { slow: [], broken: [], healthy: ['m'] }, calls, chunks: [{ type: 'text-delta', text: 'ok' }] })
  llm.listModels = (id) => {
    if (id === 'slow') return new Promise(() => {})
    if (id === 'broken') throw new Error('offline')
    return [{ id: 'm' }]
  }
  const client = createModelClient({ getLlm: () => llm, log: (_, message, fields) => warnings.push(fields) })
  const run = (signal) => collect(client.stream({ settings, signal, prompt: () => ({ system: '', user: 'x' }) }))
  const controller = new AbortController()
  const reason = new Error('cancel listing')
  const cancelled = assert.rejects(run(controller.signal), (error) => error === reason)
  const answer = run(new AbortController().signal)
  const listing = client.listRoutes()
  controller.abort(reason)
  await cancelled
  t.mock.timers.tick(15_000)
  assert.equal(await answer, 'ok')
  assert.equal(calls[0].provider, 'healthy')
  assert.deepEqual(warnings, [{ provider: 'slow', reason: 'timeout' }, { provider: 'broken', reason: 'error' }])
  const chosen = normalizeSettings({ model: { provider: 'slow', model: 'm' } })
  await assert.rejects(client.resolveRoute(chosen, await listing), { code: 'MODEL_UNAVAILABLE' })
})

test('a listing with only stalled providers still reports TIMEOUT', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const llm = fakeLlm()
  llm.listModels = () => new Promise(() => {})
  const pending = createModelClient({ getLlm: () => llm }).listRoutes()
  t.mock.timers.tick(15_000)
  await assert.rejects(pending, { code: 'TIMEOUT' })
})
