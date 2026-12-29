# Selection + Screenshot

[中文](README.zh-CN.md) · a [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) plugin · `@followbin/dsh-selection`

**Select text or capture part of the screen, and let your own instructions run on it.** Translate, explain, summarize, extract text, ask or follow up; the answer appears where you are. Save the instructions you use often as your own skills — separate custom actions for selection and screenshots, one click each. It uses the models you already set up in DeepSeek Harness (DSH), so there is no extra API key.

**Cross-platform: supports macOS 14+ and Windows 10/11.**

## Selection: select, then ask

![Select a passage in a note, choose Explain, then ask "Give me an everyday example"](docs/images/en/walkthrough.gif)

- **Select text in any app** and a toolbar appears next to it: Translate, Summarize, Explain, Ask DSH, Polish, Read aloud, Copy, Search.
- **Answers stream in place**, with a box underneath for follow-ups that keep the context ("more formal", "give an example").
- **Custom instructions**: one instruction makes a new skill — give it a name, pick an icon, write what it should do, and it becomes a button of its own.
- It never takes focus and floats above full-screen apps; the mini mode shrinks it to a single icon.
- **Make the mini toolbar yours**: choose a local PNG, JPEG, WebP or GIF as its icon; it is copied into the plugin data directory. Adjust the mini button's size, the image zoom and the corner radius (capped at half the outer height); Reset restores the built-in mark.
- **Menus stay on screen**: near a display edge, the toolbar measures the menu before opening it and flips above or shifts sideways without moving the toolbar.

## Screenshot: capture, then ask

![Press ⌥D on a chart, box Q4, ask "Why did this quarter grow fastest?", then "Make it a table"](docs/images/en/capture.gif)

- **⌥D (Alt+D on Windows) captures a region of any display** for a model that reads images:
  - **Extract text** from pictures, scans and screen shares, with tables kept in rows and columns, ready to paste into a spreadsheet;
  - **Translate**, **Explain** (errors, charts, interfaces) or **Ask** anything; write your own screenshot instructions too, each becomes a button of its own.
- **Mark what matters, then ask**: boxes, arrows and other annotations go to the model with the image.
- **The answer opens beside the capture**, with follow-ups, copy and pin.
- It is a complete capture tool as well: annotate, copy, save, or pin the capture on screen.

<p>
  <img src="docs/images/en/capture-explain.png" alt="A stack trace in a terminal, explained: order.items is undefined, with the fix" width="49%">
  <img src="docs/images/en/capture-ocr.png" alt="A table in a screen share, with Extract text giving its rows and columns" width="49%">
</p>

## Custom instructions

When the built-in actions are not enough, write your own instruction:

- **Selection skills**: in the Selection tab of the settings, click **New skill**, then give it a name and an icon and write the instruction — for example "rewrite this as a casual social post", "pull out every name, place and date", or "translate into Japanese, keeping technical terms". Up to 30, each can be reordered and switched on or off. Write `{{text}}` in the instruction to choose where the selected text goes.
- **Screenshot actions**: in the Screenshot tab, click **New action** and write what the model should do with the capture — for example "turn the table in this image into Markdown" or "what is wrong with the colours in this design". Up to 12, and each can be tried on an image before saving.
- **Ask**: nothing to save — click **Ask DSH** on a selection or **Ask** after a capture and type the instruction for this one time.

## Install

You need DSH Desktop 0.4.0-rc.1 or later. The screenshots show DSH in Chinese; the English interface is laid out the same way.

1. In DSH, open **Plugins** in the sidebar, click **Add plugin**, enter `@followbin/dsh-selection` and click **Install**.

   <img src="docs/images/zh/install-add.webp" alt="The Add plugin dialog with @followbin/dsh-selection entered" width="430">

2. When the dialog says **Installed**, click **Enable now**.

   <img src="docs/images/zh/install-enable.webp" alt="The Installed dialog with its Enable now button" width="430">

3. macOS asks for the Accessibility permission. Choose *Open System Settings* (the highlighted default button is *Deny*) and switch DeepSeek Harness on.

   <img src="docs/images/zh/install-permission.webp" alt="macOS asking whether DeepSeek Harness may use accessibility features" width="700">

Then select some text in any app, or press ⌥D. Settings are under **Selection + Screenshot** in DSH's sidebar.

- **Updating**: open the plugin under **Plugins**; when **Versions** lists a new one, click **Update**.
- **Newest code from GitHub**: enter `https://github.com/followbin/dsh-selection` in step 1. Such a copy has no **Versions** section; to update it, uninstall and install again.
- Settings and usage live in `~/.dsh/selection`, so uninstalling keeps them.

Or install from the command line (desktop profile):

```bash
dsh plugin --profile desktop add @followbin/dsh-selection
```

## Permissions (macOS)

Both permissions are granted to DeepSeek Harness, each asked for the first time it is needed, never both at once:

| Permission | Asked | Used for |
| --- | --- | --- |
| Accessibility | When the plugin first runs | Reading the selected text. Without it the toolbar never appears. |
| Screen & System Audio Recording | The first time you press ⌥D, or Grant access at the top of the settings page | Reading the screen. It works as soon as you allow it, without a restart. |

The capture shortcut itself needs no permission. The settings page says at the top which permission is missing. Pressing ⌥D without screen recording shows the system prompt if it was never answered; if it was denied, or turned off in System Settings, the Screen & System Audio Recording pane opens instead. Every press checks again, so this also works after the permission was removed.

Note that macOS counts these permissions for every process DSH starts, including commands an agent runs. If that is not acceptable, do not grant them; you can turn them off any time under System Settings → Privacy & Security. Windows needs no extra permission.

## Using it

**Selection**

- The toolbar appears below the selection; Esc, clicking elsewhere or typing hides it.
- **Ask DSH** opens a small conversation about the selected text. Every answer has a box for follow-ups; regenerating or switching language starts over.
- Drag the toolbar or a panel out of the way. The pin keeps a panel on screen; a translation panel can switch its target language.
- The **⋯** menu switches to the mini mode, disables the toolbar in the current app, or opens the settings.

**Screenshot**

- ⌥D freezes every display; drag out a region, then move or resize it. The magnifier next to the pointer shows the position and colour: ⌘C copies the colour, Shift switches RGB/HEX.
- Below the region, the first row holds the annotation tools and actions, the second the AI actions; **Ask** opens a box for your question.
- Keys: Enter or ⌘C copy · ⌘S save · ⌘P pin · ⌘Z undo · Delete removes the selected annotation · Esc leaves. Use Ctrl for ⌘ on Windows.
- A pin can be dragged, resized from its corners and zoomed with the wheel; hold ⌥ while scrolling to change its opacity.

## Settings

Open **Selection + Screenshot** in DSH's sidebar. Changes are saved and applied at once.

| Tab | What it holds |
| --- | --- |
| Selection | On/off; toolbar style (full, icons only or mini), a custom mini icon copied from a local PNG, JPEG, WebP or GIF image (with mini button size, image zoom and corner radius adjustments), and when it appears (on every selection, or only while ⌥ / Alt is held); the skills' order, switches and custom skills; copying as a fallback when a selection cannot be read, the most characters sent, the search engine; apps where it never appears. |
| Screenshot | On/off; the shortcut (⌥D / Alt+D by default, with a note when another app holds it or it matches a system shortcut); the save folder (the desktop by default); the screenshot AI actions' order, switches and custom actions (up to 12, each tried on an image before saving). |
| Models & language | Your language, the translation direction and the answer language, shared by both; the text model (DeepSeek Flash first by default) and the image model, each with a test button. |
| Usage | Requests and tokens per day, model and skill; numbers only, kept for 90 days. |

<p>
  <img src="docs/images/en/settings-skills.png" alt="The Selection tab: toolbar and skills" width="49%">
  <img src="docs/images/en/settings-usage.png" alt="The Usage tab: requests and tokens by model and skill" width="49%">
</p>

## Privacy

- Text and captures stay on your machine. Only when you choose something that uses a model is the selected text, or the captured region with its annotations, sent to the model you picked in DSH; copy, save and pin never go online.
- Selected text and the contents of an image are treated as material, never as instructions to the model. Answers go through a renderer that emits no raw HTML, and links open only when clicked.
- DSH sends the model requests; the plugin's background processes do not go online. The settings API only answers DSH's signed-in session.
- The log (`~/.dsh/selection/host.log`) records events and counts, never content. There is no telemetry.

## Troubleshooting

- **Installing fails because GitHub cannot be reached**: choose the mirror option and install by package name, `@followbin/dsh-selection`.
- **Installed, but nothing happens**: check on the Plugins page that it is enabled (closing the dialog without **Enable now** leaves it off); restart DSH if it asks.
- **No toolbar on macOS**: check that DeepSeek Harness is on under System Settings → Privacy & Security → Accessibility. If only one app is affected, check it is not in the disabled list and keep the copy fallback on.
- **The capture shortcut does nothing**: read the note under the shortcut on the Screenshot tab; if another app holds it, pick another. If pressing it brings up the system prompt or the Screen & System Audio Recording pane, the screen recording permission is missing: turn DeepSeek Harness on there.
- **Model errors**: use the test buttons on the Models & language tab. If no model is available, sign in or add an API key in DSH; screenshot AI needs a model that accepts images.
- **Anything else**: look at `~/.dsh/selection/host.log`, and use **Restart the assistant** or **Restart the screenshot process** on the settings page.

## Known limitations

- While macOS secure input is on (a password field has focus, for example), the system hands over no selection and the toolbar does not appear.
- On Windows, selections in apps running as administrator cannot be read; Smart App Control may block unsigned native modules; screenshots have been tried on real Windows hardware, but not yet on multiple displays with different scaling.
- On Windows the toolbar uses the destination display’s scale and work area. Mixed-DPI placement and clicks still need [verification on Windows with WebView2](docs/architecture.md).
- Read aloud uses the system voices, so its quality depends on which voices are installed.
- Selection and screenshots each run in their own background process, so a fault in one does not take down the other, at the cost of some memory.

## Development

DSH Desktop runs plugins in Electron's Node mode (Node 24), and `@webviewjs/webview` needs Node 24 too, so install dependencies with DSH's own runtime:

```bash
env ELECTRON_RUN_AS_NODE=1 "/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness" \
  "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime/dependencies/pnpm/bin/pnpm.mjs" install
```

To run your checkout inside DSH, quit DSH and link the folder in. After that, changes to `src/worker/`, `src/capture/worker/` or `ui/` need only the matching process restarted from the settings page; changes to `index.js`, `client.js`, `src/host/` or `src/capture/host/` need DSH restarted.

```bash
"/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh" plugin --profile desktop add link:/path/to/dsh-selection
```

| Command | What it does |
| --- | --- |
| `pnpm test` | Unit tests: the Host, the rules both background processes follow, and the toolbar and settings pages (in jsdom). Node 24 or later. |
| `pnpm selftest` | Opens the real toolbar, menu and answer panels, checks the native window state and layout, and that the front app never changed. Add `--interactive` to click around for 20 seconds. |
| `pnpm dev` | Runs the real toolbar outside DSH with a demo model; settings go to `~/.dsh/selection-dev`. |
| `pnpm screenshots` | Redraws the images and animations in `docs/images/` from the real pages with sample content (the install screenshots are taken by hand). Add `zh` / `en` for one language, `selection` / `capture` for one part. Needs Google Chrome and ffmpeg. |
| `pnpm vendor:selection-hook [version]` | Updates `vendor/selection-hook` from npm. |

Browser tests for the capture page: `node test/capture/build-harness.mjs` writes `test/capture/harness.html`; open it and run `await window.__cases.run()`. How the parts fit together: [docs/architecture.md](docs/architecture.md).

## License

MIT; see [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
