// User settings: the defaults, a normalizer that turns any input into a valid value,
// and a file-backed store. Everything the settings page sends goes through normalizeSettings.
import { execFileSync } from 'node:child_process'
import { readFileSync, renameSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { writeFileAtomic } from './files.mjs'
import { CUSTOM_SKILL_ICONS, ICONS } from '../shared/icons.mjs'
import { DEFAULT_HOTKEY } from '../capture/shared/defaults.mjs'
import { CUSTOM_ACTION_ICONS } from '../capture/shared/icons.mjs'
import { parseHotkey } from '../capture/worker/hotkey.mjs'
import { MINI_ICON_FILES, MINI_ICON_MAX_BYTES } from './mini-icon.mjs'

/** Built-in skills in their default order. `kind` decides who handles a click. */
export const BUILTIN_SKILLS = Object.freeze([
  { id: 'translate', kind: 'prompt', icon: 'translate', name: { zh: '翻译', en: 'Translate' } },
  { id: 'summarize', kind: 'prompt', icon: 'summarize', name: { zh: '总结', en: 'Summarize' } },
  { id: 'explain', kind: 'prompt', icon: 'explain', name: { zh: '解释', en: 'Explain' } },
  { id: 'ask', kind: 'ask', icon: 'ask', name: { zh: '问问 DSH', en: 'Ask DSH' } },
  { id: 'speak', kind: 'speak', icon: 'speak', name: { zh: '朗读', en: 'Read aloud' } },
  { id: 'copy', kind: 'copy', icon: 'copy', name: { zh: '复制', en: 'Copy' } },
  { id: 'polish', kind: 'prompt', icon: 'polish', name: { zh: '润色', en: 'Polish' } },
  { id: 'search', kind: 'search', icon: 'search', name: { zh: '搜索', en: 'Search' } },
])

/** Screenshot AI actions in their default order (the second row of the capture toolbar). */
export const CAPTURE_ACTIONS = Object.freeze([
  { id: 'ocr', name: { zh: '提取文字', en: 'Extract text' } },
  { id: 'translate', name: { zh: '翻译', en: 'Translate' } },
  { id: 'explain', name: { zh: '解释', en: 'Explain' } },
  { id: 'ask', name: { zh: '问一问', en: 'Ask' } },
])

export const LANGUAGES = Object.freeze([
  { code: 'zh-CN', name: '简体中文', english: 'Simplified Chinese' },
  { code: 'zh-TW', name: '繁體中文', english: 'Traditional Chinese' },
  { code: 'en', name: 'English', english: 'English' },
  { code: 'ja', name: '日本語', english: 'Japanese' },
  { code: 'ko', name: '한국어', english: 'Korean' },
  { code: 'fr', name: 'Français', english: 'French' },
  { code: 'de', name: 'Deutsch', english: 'German' },
  { code: 'es', name: 'Español', english: 'Spanish' },
  { code: 'ru', name: 'Русский', english: 'Russian' },
  { code: 'pt', name: 'Português', english: 'Portuguese' },
])

export const SEARCH_ENGINES = Object.freeze({
  google: 'https://www.google.com/search?q=%s',
  bing: 'https://www.bing.com/search?q=%s',
  baidu: 'https://www.baidu.com/s?wd=%s',
  duckduckgo: 'https://duckduckgo.com/?q=%s',
})

export const LIMITS = Object.freeze({
  toolbarSize: { min: 1, max: 8 },
  maxTextLength: { min: 200, max: 20000 },
  customSkills: 30,
  customName: 16,
  customPrompt: 4000,
  disabledApps: 200,
  appName: 200,
  captureCustom: 12,
  capturePrompt: 2000,
  saveDir: 1000,
  miniIconBytes: MINI_ICON_MAX_BYTES,
  miniIconSize: { min: 24, max: 48 },
  miniIconScale: { min: 50, max: 300 },
  miniIconRadius: { min: 0, max: 27 },
})

/** How a custom mini icon is drawn: mini button size, image zoom, and outer corner radius. */
export const DEFAULT_MINI_ICON_STYLE = Object.freeze({ size: 30, scale: 100, radius: 10 })

const LANGUAGE_CODES = new Set(LANGUAGES.map((language) => language.code))
const BUILTIN_IDS = new Set(BUILTIN_SKILLS.map((skill) => skill.id))
const CUSTOM_ID = /^custom-[a-z0-9]{4,24}$/
const CAPTURE_IDS = new Set(CAPTURE_ACTIONS.map((action) => action.id))
/** Modifier order of a stored shortcut, one spelling per chord. */
const MODIFIER_ORDER = ['Control', 'Alt', 'Shift', 'Meta']

let desktopDir = null
/**
 * The user's Desktop folder, the default place screenshots are saved. On Windows it is often
 * redirected (OneDrive, another drive), so the shell is asked, once per Host.
 */
function desktopFolder() {
  if (desktopDir) return desktopDir
  desktopDir = join(homedir(), 'Desktop')
  if (process.platform === 'win32') {
    try {
      // UTF-8 output: a redirected Desktop often has a localized name such as 桌面.
      const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; [Environment]::GetFolderPath('Desktop')"],
      { encoding: 'utf8', timeout: 5000, windowsHide: true }).trim()
      if (out && isAbsolute(out)) desktopDir = out
    } catch { /* PowerShell unavailable: the profile's Desktop stands */ }
  }
  return desktopDir
}

/** The capture shortcut in its one stored spelling (Control, Alt, Shift, Meta, key), or null. */
export function canonicalHotkey(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  const parsed = parseHotkey(value.trim())
  if (!parsed || parsed.code === undefined) return null
  if (parsed.modifiers.size === 0 && !/^F\d+$/.test(parsed.key)) return null
  const key = parsed.key.length === 1 || /^F\d+$/.test(parsed.key) ? parsed.key : parsed.key[0] + parsed.key.slice(1).toLowerCase()
  return [...MODIFIER_ORDER.filter((name) => parsed.modifiers.has(name)), key].join('+')
}

/** @returns {Settings} */
export function defaultSettings() {
  return {
    version: 1,
    enabled: true,
    trigger: 'auto',
    toolbarSize: 5,
    toolbarStyle: 'full',
    miniIcon: '',
    miniIconStyle: { ...DEFAULT_MINI_ICON_STYLE },
    skills: BUILTIN_SKILLS.map((skill) => ({ id: skill.id, enabled: true })),
    disabledApps: [],
    nativeLanguage: 'zh-CN',
    translateTarget: 'auto',
    answerLanguage: 'native',
    model: { provider: '', model: '' },
    maxTextLength: 4000,
    clipboardFallback: true,
    searchEngine: 'google',
    customSearchUrl: '',
    capture: {
      enabled: true,
      hotkey: DEFAULT_HOTKEY,
      saveDir: desktopFolder(),
      actions: CAPTURE_ACTIONS.map((action) => ({ id: action.id, enabled: true })),
      model: { provider: '', model: '' },
    },
  }
}

/**
 * Coerces any value into valid settings. Unknown fields are dropped, bad values fall back to defaults.
 * @param {unknown} input
 * @returns {Settings}
 */
export function normalizeSettings(input) {
  const defaults = defaultSettings()
  const value = isObject(input) ? input : {}
  const settings = {
    version: 1,
    enabled: typeof value.enabled === 'boolean' ? value.enabled : defaults.enabled,
    trigger: value.trigger === 'modifier' ? 'modifier' : 'auto',
    toolbarSize: clampInt(value.toolbarSize, LIMITS.toolbarSize, defaults.toolbarSize),
    toolbarStyle: ['icons', 'mini'].includes(value.toolbarStyle) ? value.toolbarStyle : 'full',
    miniIcon: MINI_ICON_FILES.includes(value.miniIcon) ? value.miniIcon : '',
    miniIconStyle: normalizeMiniIconStyle(value.miniIconStyle),
    skills: normalizeSkills(value.skills),
    disabledApps: normalizeApps(value.disabledApps),
    nativeLanguage: LANGUAGE_CODES.has(value.nativeLanguage) ? value.nativeLanguage : defaults.nativeLanguage,
    translateTarget: value.translateTarget === 'auto' || LANGUAGE_CODES.has(value.translateTarget) ? value.translateTarget : 'auto',
    answerLanguage: ['native', 'source'].includes(value.answerLanguage) || LANGUAGE_CODES.has(value.answerLanguage) ? value.answerLanguage : 'native',
    model: {
      provider: shortString(value.model?.provider, 100),
      model: shortString(value.model?.model, 200),
    },
    maxTextLength: clampInt(value.maxTextLength, LIMITS.maxTextLength, defaults.maxTextLength),
    clipboardFallback: typeof value.clipboardFallback === 'boolean' ? value.clipboardFallback : defaults.clipboardFallback,
    searchEngine: value.searchEngine === 'custom' || Object.hasOwn(SEARCH_ENGINES, value.searchEngine) ? value.searchEngine : 'google',
    customSearchUrl: isSearchTemplate(value.customSearchUrl) ? value.customSearchUrl.trim() : '',
    capture: normalizeCapture(value.capture, defaults.capture),
  }
  if (settings.searchEngine === 'custom' && !settings.customSearchUrl) settings.searchEngine = 'google'
  if (!settings.miniIcon) settings.miniIconStyle = { ...DEFAULT_MINI_ICON_STYLE }
  return settings
}

/** URL template for the search skill; `%s` is replaced by the encoded selection. */
export function searchTemplate(settings) {
  return settings.searchEngine === 'custom' ? settings.customSearchUrl : SEARCH_ENGINES[settings.searchEngine]
}

/** Enabled skills in toolbar order, with what the toolbar needs to draw them. */
export function enabledSkills(settings) {
  const builtins = new Map(BUILTIN_SKILLS.map((skill) => [skill.id, skill]))
  return settings.skills.filter((entry) => entry.enabled).map((entry) => {
    if (entry.custom) return { id: entry.id, kind: 'prompt', icon: entry.icon, name: entry.name, custom: true }
    const builtin = builtins.get(entry.id)
    return { id: builtin.id, kind: builtin.kind, icon: builtin.icon, name: builtin.name, custom: false }
  })
}

/** Looks a skill up by id, including disabled ones (a click may race a settings change). */
export function findSkill(settings, id) {
  const entry = settings.skills.find((skill) => skill.id === id)
  if (!entry) return null
  if (entry.custom) return { ...entry, kind: 'prompt' }
  return { ...BUILTIN_SKILLS.find((skill) => skill.id === id), enabled: entry.enabled }
}

const UNREAD_RETRY_MS = 2000

/**
 * File-backed settings. Writes are atomic (temp file + rename). A file that is not valid JSON is moved
 * aside and replaced by defaults instead of blocking startup.
 * @param {{ file: string, log?: (level: string, message: string, fields?: object) => void }} options
 */
export function createSettingsStore({ file, log }) {
  const listeners = new Set()
  // The file exists but could not be read (locked, no permission, out of descriptors). Until a read
  // succeeds the defaults stand in, nothing is written over the file, and it is read again now and
  // then; when that works, every listener (the worker among them) gets the real settings.
  let unread = false
  let retry = null
  let current = load()

  function load() {
    let text
    try {
      text = readFileSync(file, 'utf8')
    } catch (error) {
      if (error?.code === 'ENOENT') return defaultSettings()
      if (!unread) log?.('warn', 'settings file could not be read, using defaults for now', { error: String(error?.message ?? error) })
      unread = true
      retry ??= setTimeout(() => {
        retry = null
        latest()
      }, UNREAD_RETRY_MS)
      retry.unref?.()
      return defaultSettings()
    }
    unread = false
    try {
      return normalizeSettings(JSON.parse(text))
    } catch (error) {
      log?.('warn', 'settings file is not valid JSON, moved aside', { error: String(error?.message ?? error) })
      try { renameSync(file, `${file}.broken-${Date.now()}`) } catch { /* nothing left to preserve */ }
      return defaultSettings()
    }
  }

  function latest() {
    if (!unread) return current
    const next = load()
    if (unread) return current
    current = next
    for (const listener of listeners) listener(current)
    return current
  }

  function save(next) {
    latest()
    if (unread) throw new Error('the settings file cannot be read right now, so it was left unchanged')
    const normalized = normalizeSettings(next)
    // A change that normalization undid, or no change at all: nothing to write or announce.
    if (JSON.stringify(normalized) === JSON.stringify(current)) return current
    writeFileAtomic(file, `${JSON.stringify(normalized, null, 2)}\n`)
    current = normalized
    for (const listener of listeners) listener(current)
    return current
  }

  return {
    get: latest,
    save,
    update: (change) => save(change(structuredClone(latest()))),
    reset: () => save(defaultSettings()),
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

function normalizeSkills(input) {
  const skills = []
  const seen = new Set()
  let customCount = 0
  for (const entry of Array.isArray(input) ? input : []) {
    if (!isObject(entry) || typeof entry.id !== 'string' || seen.has(entry.id)) continue
    const enabled = typeof entry.enabled === 'boolean' ? entry.enabled : true
    if (BUILTIN_IDS.has(entry.id)) {
      skills.push({ id: entry.id, enabled })
      seen.add(entry.id)
      continue
    }
    if (!CUSTOM_ID.test(entry.id) || customCount >= LIMITS.customSkills) continue
    const name = shortString(entry.name, LIMITS.customName)
    const prompt = shortString(entry.prompt, LIMITS.customPrompt)
    if (!name || !prompt) continue
    const icon = CUSTOM_SKILL_ICONS.includes(entry.icon) && Object.hasOwn(ICONS, entry.icon) ? entry.icon : 'sparkles'
    skills.push({ id: entry.id, custom: true, enabled, name, icon, prompt })
    seen.add(entry.id)
    customCount += 1
  }
  // Skills added in a newer release show up enabled at the end of an existing list.
  for (const builtin of BUILTIN_SKILLS) {
    if (!seen.has(builtin.id)) skills.push({ id: builtin.id, enabled: true })
  }
  return skills
}

function normalizeCapture(input, defaults) {
  const value = isObject(input) ? input : {}
  const saveDir = shortString(value.saveDir, LIMITS.saveDir)
  return {
    enabled: typeof value.enabled === 'boolean' ? value.enabled : defaults.enabled,
    hotkey: canonicalHotkey(value.hotkey) ?? defaults.hotkey,
    saveDir: saveDir && isAbsolute(saveDir) ? saveDir : defaults.saveDir,
    actions: normalizeCaptureActions(value.actions),
    model: {
      provider: shortString(value.model?.provider, 100),
      model: shortString(value.model?.model, 200),
    },
  }
}

/** Built-ins once each (a missing one is appended, enabled), custom actions with a known icon. */
function normalizeCaptureActions(input) {
  const actions = []
  const seen = new Set()
  let customCount = 0
  for (const entry of Array.isArray(input) ? input : []) {
    if (!isObject(entry) || typeof entry.id !== 'string' || seen.has(entry.id)) continue
    const enabled = typeof entry.enabled === 'boolean' ? entry.enabled : true
    if (CAPTURE_IDS.has(entry.id)) {
      actions.push({ id: entry.id, enabled })
      seen.add(entry.id)
      continue
    }
    if (!CUSTOM_ID.test(entry.id) || customCount >= LIMITS.captureCustom) continue
    const name = shortString(entry.name, LIMITS.customName)
    const prompt = shortString(entry.prompt, LIMITS.capturePrompt)
    if (!name || !prompt) continue
    const icon = Object.hasOwn(CUSTOM_ACTION_ICONS, entry.icon) ? entry.icon : 'sparkles'
    actions.push({ id: entry.id, custom: true, enabled, name, icon, prompt })
    seen.add(entry.id)
    customCount += 1
  }
  for (const action of CAPTURE_ACTIONS) {
    if (!seen.has(action.id)) actions.push({ id: action.id, enabled: true })
  }
  return actions
}

function normalizeApps(input) {
  const apps = new Set()
  for (const entry of Array.isArray(input) ? input : []) {
    const app = shortString(entry, LIMITS.appName)
    if (app) apps.add(app)
    if (apps.size >= LIMITS.disabledApps) break
  }
  return [...apps]
}

function isSearchTemplate(value) {
  if (typeof value !== 'string' || value.length > 500 || !value.includes('%s')) return false
  try {
    const url = new URL(value.trim().replace('%s', 'x'))
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

function clampInt(value, { min, max }, fallback) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.round(number)))
}

function normalizeMiniIconStyle(value) {
  const style = isObject(value) ? value : {}
  const size = clampInt(style.size, LIMITS.miniIconSize, DEFAULT_MINI_ICON_STYLE.size)
  return {
    size,
    scale: clampInt(style.scale, LIMITS.miniIconScale, DEFAULT_MINI_ICON_STYLE.scale),
    // The outer toolbar is the button plus its 3 px padding on each side. Beyond half its height,
    // CSS border-radius saturates and further changes would have no visible effect.
    radius: clampInt(style.radius, { min: 0, max: Math.floor((size + 6) / 2) }, DEFAULT_MINI_ICON_STYLE.radius),
  }
}

function shortString(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * @typedef {object} Settings
 * @property {1} version
 * @property {boolean} enabled Show the toolbar when text is selected.
 * @property {'auto' | 'modifier'} trigger `modifier` shows it only while ⌥ / Alt is held.
 * @property {number} toolbarSize How many enabled skills sit on the toolbar; the rest go to the ⋯ menu.
 * @property {'full' | 'icons' | 'mini'} toolbarStyle Labelled buttons, icon buttons or a single expandable icon.
 * @property {string} miniIcon A `mini-icon.*` file in the data directory, or '' for the default mark.
 * @property {{ size: number, scale: number, radius: number }} miniIconStyle
 *   Custom mini icon adjustments: the mini button size, image zoom (percent), and outer corner radius in px.
 * @property {Array<{ id: string, enabled: boolean, custom?: true, name?: string, icon?: string, prompt?: string }>} skills
 * @property {string[]} disabledApps Program names (as reported by the OS) where the toolbar never shows.
 * @property {string} nativeLanguage Language the user reads best; auto translation flips around it.
 * @property {string} translateTarget `auto` or a language code.
 * @property {string} answerLanguage `native`, `source` or a language code, for summaries, explanations and answers.
 * @property {{ provider: string, model: string }} model Empty strings pick a route automatically.
 * @property {number} maxTextLength Longer selections are cut before being sent anywhere.
 * @property {boolean} clipboardFallback Simulate a copy when accessibility APIs cannot read the selection.
 * @property {string} searchEngine A key of SEARCH_ENGINES or `custom`.
 * @property {string} customSearchUrl http(s) URL containing `%s`.
 * @property {{
 *   enabled: boolean,
 *   hotkey: string,
 *   saveDir: string,
 *   actions: Array<{ id: string, enabled: boolean, custom?: true, name?: string, icon?: string, prompt?: string }>,
 *   model: { provider: string, model: string },
 * }} capture Screenshots: the global shortcut, where Save writes, the AI row of the capture toolbar,
 *   and the image-capable route (empty strings pick one automatically).
 */
