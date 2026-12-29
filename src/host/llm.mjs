// Calls models through DSH's own `llm` service, so requests use whatever account or API key the user
// already configured in DSH. Each skill click is one request with no tools and thinking off; Ask DSH
// carries the earlier turns of its panel in that request.

const PREFERRED_ROUTES = [
  ['deepseek-account', 'deepseek-flash'],
  ['deepseek-official', 'deepseek-flash'],
]
const MAX_OUTPUT_TOKENS = 4096
// Silence limits rather than a total limit: a long, healthy answer keeps streaming as long as it needs.
// Listing shares the first-token budget. Leave time to call a healthy provider.
const LIST_MODELS_TIMEOUT_MS = 15_000
const FIRST_TOKEN_TIMEOUT_MS = 60_000
const IDLE_TIMEOUT_MS = 45_000
const ROUTE_CACHE_MS = 5 * 60_000

/** @typedef {{ provider: string, providerName: string, model: string, modelName: string }} Route */

export class ModelError extends Error {
  /**
   * @param {'NO_LLM' | 'NO_MODEL' | 'MODEL_UNAVAILABLE' | 'MODEL_FAILED' | 'TRUNCATED' | 'EMPTY' | 'TIMEOUT'} code Stable code the UI translates.
   * @param {string} [detail] Provider message, shown as a secondary line.
   */
  constructor(code, detail = '') {
    super(detail || code)
    this.code = code
    this.detail = detail
  }
}

/**
 * @param {{ getLlm: () => any, log?: (level: string, message: string, fields?: object) => void }} options
 */
export function createModelClient({ getLlm, log }) {
  let cache = null
  let listing = null
  // Bumped by invalidate(), so a listing already under way when DSH's providers change is not cached.
  let generation = 0
  // Routes that reject an "off" reasoning level; without this every click would prepare the call twice.
  const withoutOff = new Set()

  function llmService() {
    const llm = getLlm()
    if (!llm) throw new ModelError('NO_LLM')
    return llm
  }

  /** Every provider/model pair DSH can currently call. Concurrent callers share one listing. */
  function listRoutes({ fresh = false } = {}) {
    if (!fresh && cache && Date.now() - cache.at < ROUTE_CACHE_MS) return Promise.resolve(cache.routes)
    if (!fresh && listing) return listing
    const current = readRoutes(++generation).finally(() => {
      if (listing === current) listing = null
    })
    listing = current
    return current
  }

  async function readRoutes(started) {
    const llm = llmService()
    const providers = llm.listProviders()
    // Each provider looks up its credentials and may fetch its model list, so ask them all at once.
    const results = await Promise.allSettled(providers.map(async (provider) => {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(new ModelError('TIMEOUT')), LIST_MODELS_TIMEOUT_MS)
      timer.unref()
      try {
        return await abortable(llm.listModels(provider.id), controller.signal)
      } finally {
        clearTimeout(timer)
      }
    }))
    const routes = []
    let complete = true
    let timedOut = false
    results.forEach((result, index) => {
      const provider = providers[index]
      if (result.status === 'rejected') {
        complete = false
        const timeout = result.reason?.code === 'TIMEOUT'
        timedOut ||= timeout
        log?.('warn', 'listing models failed', { provider: provider.id, reason: timeout ? 'timeout' : 'error' })
        return
      }
      for (const model of result.value ?? []) {
        routes.push({
          provider: provider.id,
          providerName: provider.displayName ?? provider.name ?? provider.label ?? provider.id,
          model: model.id,
          modelName: model.displayName ?? model.name ?? model.id,
        })
      }
    })
    // An empty or partial list is often minutes from being fixed (a sign-in, a provider hiccup);
    // caching it would keep answering NO_MODEL, or a fallback route, after that.
    if (started === generation) cache = complete && routes.length ? { at: Date.now(), routes } : null
    if (!routes.length && timedOut) throw new ModelError('TIMEOUT')
    return routes
  }

  /** Only Auto may switch providers. A temporarily missing model must not redirect selected text. */
  async function resolveRoute(settings, routes) {
    routes ??= await listRoutes()
    const { provider, model } = settings.model
    const pick = (p, m) => routes.find((route) => route.provider === p && route.model === m)
    if (provider || model) {
      const selected = pick(provider, model)
      if (!selected) throw new ModelError('MODEL_UNAVAILABLE')
      return selected
    }
    if (routes.length === 0) throw new ModelError('NO_MODEL')
    for (const [p, m] of PREFERRED_ROUTES) if (pick(p, m)) return pick(p, m)
    return routes[0]
  }

  /**
   * Streams the reply text.
   * @param {{
   *   settings: import('./settings.mjs').Settings,
   *   prompt: (route: Route) => { system: string, user: string },
   *   signal: AbortSignal,
   *   onUsage?: (usage: object) => void,
   * }} request `prompt` runs once the route is known, so the request can name the model answering it.
   *   `onUsage` receives DSH's token counts for the request, also when it fails or is cancelled.
   * @returns {AsyncGenerator<string>}
   */
  async function* stream({ settings, prompt, signal, onUsage }) {
    const llm = llmService()
    const silence = new AbortController()
    let timer = setTimeout(() => silence.abort(), FIRST_TOKEN_TIMEOUT_MS)
    const combined = AbortSignal.any([signal, silence.signal])
    const failed = (error) => {
      if (signal.aborted) return signal.reason ?? new DOMException('Aborted', 'AbortError')
      if (silence.signal.aborted) return new ModelError('TIMEOUT')
      return error instanceof ModelError ? error : new ModelError('MODEL_FAILED', String(error?.message ?? error))
    }
    let usage = null
    try {
      combined.throwIfAborted()
      const pending = listRoutes()
      const routes = await abortable(pending, combined, () => {
        // listModels has no cancellation parameter. Detach synchronously, before a retry
        // in the same IPC batch can subscribe to the blocked listing.
        if (listing === pending) {
          listing = null
          generation += 1
        }
      })
      const route = await resolveRoute(settings, routes)
      combined.throwIfAborted()
      const { system, user } = prompt(route)
      const prepare = (effort) => abortable(llm.prepareCall({
        provider: route.provider,
        model: route.model,
        maxTokens: MAX_OUTPUT_TOKENS,
        ...effort ? { reasoningEffort: effort } : {},
      }, combined), combined)
      const key = `${route.provider}\u0000${route.model}`
      let prepared
      if (withoutOff.has(key)) prepared = await prepare(null)
      else {
        try {
          prepared = await prepare('off')
        } catch (error) {
          if (combined.aborted || error?.code !== 'UNSUPPORTED_REASONING_EFFORT') throw error
          // Routes without an "off" reasoning level reject it; their own default is the next best choice.
          prepared = await prepare(null)
          withoutOff.add(key)
          log?.('info', 'reasoning effort off unavailable, using route default', { provider: route.provider, model: route.model })
        }
      }
      const messages = [{ role: 'user', content: [{ type: 'text', text: user }] }]
      let produced = false
      combined.throwIfAborted()
      const reply = prepared.stream({ ...prepared.config, system, messages, signal: combined })
      for await (const chunk of interruptible(reply, combined, log)) {
        combined.throwIfAborted()
        clearTimeout(timer)
        timer = setTimeout(() => silence.abort(), IDLE_TIMEOUT_MS)
        if (chunk.type === 'text-delta' && chunk.text) {
          produced = true
          yield chunk.text
        } else if (chunk.type === 'usage') {
          usage = chunk.usage
        } else if (chunk.type === 'finish') {
          if (chunk.reason?.kind === 'error') throw new ModelError('MODEL_FAILED', chunk.reason.failure?.message ?? '')
          if (chunk.reason?.kind === 'aborted') throw new DOMException('Aborted', 'AbortError')
          if (chunk.reason?.kind === 'max-tokens') throw new ModelError('TRUNCATED')
          break
        }
      }
      if (!produced) throw new ModelError('EMPTY')
    } catch (error) {
      throw failed(error)
    } finally {
      clearTimeout(timer)
      if (usage) {
        try {
          onUsage?.(usage)
        } catch (error) {
          log?.('warn', 'recording usage failed', { error: String(error?.message ?? error) })
        }
      }
    }
  }

  /** Forgets what was learned about the routes, after DSH's providers or the chosen model change. */
  function invalidate() {
    generation += 1
    cache = null
    listing = null
    withoutOff.clear()
  }

  return { listRoutes, resolveRoute, stream, invalidate }
}

/** Some adapters don't settle next() or return() after abort. Never block the panel on cleanup. */
async function* interruptible(reply, signal, log) {
  const iterator = reply[Symbol.asyncIterator]()
  let ended = false
  try {
    for (;;) {
      signal.throwIfAborted()
      const step = await abortable(iterator.next(), signal)
      if (step.done) { ended = true; return }
      yield step.value
    }
  } finally {
    if (!ended && iterator.return) {
      // A return queued behind a blocked next() can only finish when that adapter resumes.
      void Promise.resolve().then(() => iterator.return()).catch(() => log?.('warn', 'model stream cleanup failed'))
    }
  }
}

/** Rejects as soon as the signal aborts, even if the work itself cannot be cancelled. */
function abortable(promise, signal, onCancel) {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      onCancel?.()
      reject(signal.reason)
    }
    if (signal.aborted) onAbort()
    else signal.addEventListener('abort', onAbort, { once: true })
    Promise.resolve(promise).then(
      (value) => { signal.removeEventListener('abort', onAbort); resolve(value) },
      (error) => { signal.removeEventListener('abort', onAbort); reject(error) },
    )
  })
}
