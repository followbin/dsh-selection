# Changelog

## 0.3.7 (2026-12-29)

- Selection settings: the tabs now stick to the top of the scroll area instead of leaving the window-clearance strip above them.
- Mini toolbar: choose a local PNG, JPEG, WebP or GIF image as its icon. The image is copied into the plugin data directory; the mini button's size, the image zoom and the corner radius can be adjusted in the settings. The radius maximum follows the button size so every value remains visible. Reset restores the built-in mark and default adjustments. The preview matches the actual toolbar size, and hover/open-menu highlights cover the whole outer card with an opaque tint.
- The toolbar menu is measured before it opens. Near a screen edge it flips above or shifts sideways so the mini button stays put while the pointer moves into the menu.
- Usage opens on Today by default.

## 0.3.6 (2026-12-29)

- Selection recovers after the capture process exits: queued selections while the hook is suspended are ignored, and a restarted toolbar stays suspended during capture.
- Model requests are bounded and cancelable: model discovery times out per provider while keeping healthy routes, cancellation detaches blocked listings, stream cleanup never blocks the panel, `max-tokens` replies report `TRUNCATED`, and failed or truncated replies stay out of follow-up history.
- An explicitly selected text model is no longer silently replaced when unavailable: it reports `MODEL_UNAVAILABLE`, while Auto mode still falls back.
- Pinned answer panels stay open when text is selected in another window.
- Windows toolbar placement and click mapping use the destination monitor's DPI and work area, with native Win32 placement covered by tests.
- Added an "Icons only" toolbar style (`toolbarStyle: 'icons'`) alongside full and mini, with icon buttons, localized tooltips and labels, a 4-column overflow grid, and settings support.

## 0.3.5 (2026-12-28)

- Supports DSH 0.4.0-rc.1: the compatibility range is now `^0.4.0-rc.1`, and the README requirement matches.
- Reads DSH's interface-language preference through the 0.4 settings form API and refreshes it on `settings/document-updated`, replacing the removed `settings.get()` read and `settings/updated` event.

## 0.3.4 (2026-12-21)

- README (both languages), npm description and plugin metadata now lead with custom instructions: your own skills for selection and your own actions for screenshots, plus Ask.
- README: added the `dsh plugin --profile desktop add @followbin/dsh-selection` command-line install line.

## 0.3.3 (2026-12-15)

- Trimmed the npm keywords to the most relevant terms.

## 0.3.2 (2026-12-15)

- Works with DSH 0.3 again: the settings page now relies on DSH WebServer's route authentication instead of the removed `connection.requestRejection` gate, so opening it no longer fails with HTTP 400.

## 0.3.1 (2026-11-24)

- macOS screen recording is read anew whenever a capture cannot start, so a permission removed while DSH runs is noticed at once instead of the capture silently doing nothing. A press without it shows the system prompt if the permission was never answered, and otherwise opens the Screen & System Audio Recording pane; before, only the first press of a session asked, and the settings page button opened a pane where DSH was not listed yet. macOS answers each process from what it first read, so a short-lived process does the reading.
- A grant made while DSH runs is picked up within two seconds of asking, and a press granted since the screenshot process started restarts that process and captures right away.
- The settings page asks for screen recording the same way ("Grant access" for a permission never answered, "Open System Settings" after a denial) and reads it again when it opens, when the Screenshot tab is chosen, when the window comes back, and every two seconds while it is missing.

## 0.3.0 (2026-11-20)

- Screenshots join the plugin, now called 划词+截图 (Selection + Screenshot). Alt+D (⌥D) freezes every display; drag a region, annotate it (rectangle, circle, arrow, line, pen, text, numbered markers, blur), copy it with Enter, save it, pin it on screen, or run an AI action on it: Extract text, Translate, Explain, Ask, or your own. Answers open beside the capture as a short conversation with follow-ups. The shortcut is registered with the system, so the front app never receives it, and the settings page says when another app holds it or it matches a macOS system shortcut. Screenshots run in their own worker process; the screen-recording grant is asked for on the first capture only.
- The settings page is regrouped: Selection and Screenshot each have a tab, and Models & language and Usage are shared. The vision model for screenshots is chosen and tested next to the text model; usage counts screenshot actions alongside skills.
- The toolbar, the capture overlay, pins and answer panels follow DSH's interface language, as the settings page already did.
- While the capture overlay is up, the toolbar stops reading selections, so dragging out a region is not taken for a text selection.
- ⌘C, ⌘S, ⌘Z and ⌘P work in the capture overlay and on pins on macOS. A copy keystroke that another app's selection tool posts after a drag is still ignored: the screenshot process checks whether ⌘ is held on the keyboard itself.
- Installing on a Mac asks for at most one permission at once: Accessibility for the toolbar. The screenshot process listens for its shortcut only once DSH has that grant (the system-registered shortcut needs none), and screen recording is asked for on the first capture.
- The README opens with what selection and screenshots can do: a screenshot walk-through (box part of a chart, ask about it, follow up) and two AI examples (an error explained, a shared table read out), drawn from the real pages by `pnpm screenshots`.
- Answers render bold around inline code (`` **`x`** ``), which models write often; before, the asterisks showed.
- Extract text lines up the columns of a Tab-separated table in the answer panel.
- The settings page and the mini toolbar no longer use the old name 划词助手.
- On Windows, resizing a pin from its corner or zooming it with the wheel applies one size per display frame, so the page inside keeps up with the window instead of trailing the pointer.
- Windows has been tried on real hardware; the README no longer calls it untested.

## 0.2.2 (2026-11-09)

- The settings page no longer has its own version and update row: DSH's Plugins page already shows the version and finds updates.

## 0.2.1 (2026-11-09)

- Hover works on macOS: resting the pointer on the mini icon opens its menu, and buttons light up under the pointer. macOS sends no mouse moves to the window of a background process, so while the toolbar shows, the worker passes the pointer on from its global mouse hook.
- The follow-up box lines up with its send button before anything is typed.
- The settings page shows the installed version and updates the plugin in one click (General → Version), through DSH's own plugin manager, as its Plugins page does.

## 0.2.0 (2026-11-09)

- New icon, drawn for the plugin in the colours of DSH's own plugin icons: a selection frame around a spark. It marks the plugin, its sidebar entry and the mini toolbar.
- Mini toolbar: a single icon whose menu, opened by resting the pointer on it, holds every skill. Switch between it and the full toolbar from the toolbar's menu or the settings page.
- Windows: no border around the toolbar and its panels; the system shadow tao gave the transparent window is off.
- The follow-up box never shows a scrollbar (Windows drew one with arrow buttons); past four lines it still scrolls.

## 0.1.0 (2026-11-06)

- First release: toolbar with ⋯ menu, result panel with streaming Markdown, Ask DSH chat, read aloud, search.
- Built-in skills: Translate, Summarize, Explain, Ask DSH, Read aloud, Copy, Polish, Search; custom prompt skills.
- Settings page inside DSH, in tabs: skill order and visibility, custom skills with a test run, trigger mode, languages, model choice and test, clipboard fallback, search engine, disabled apps, token usage per day, model and skill.
- Follow-up questions after every skill's answer.
- Model calls through DSH's own `llm` service (DeepSeek Flash preferred, thinking off). Ask DSH and custom skills tell the model which model is answering.
- macOS: non-activating overlay panel, no Dock icon, accessibility permission attributed to DeepSeek Harness.
- Windows: implemented, not yet tested on hardware.
