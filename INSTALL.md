# Installation

## Requirements

* Chrome 105+ or another Chromium browser with Manifest V3 support (Edge, Brave, Arc, Vivaldi, …).
* Slack in the browser: `https://app.slack.com/client/...`. (The Slack desktop app is not supported.)

## Install

1. Extract `Slack-Productivity-Extension-Complete.zip`. You get a folder named `Slack-Productivity-Extension`.
2. Open `chrome://extensions` (Edge: `edge://extensions`).
3. Enable **Developer mode**.
4. Click **Load unpacked** and choose the `Slack-Productivity-Extension` folder - the one that directly contains `manifest.json`.
5. Open (or reload) your Slack tab. A 28 px strip appears at the very top.

Keep the extracted folder where it is: Chrome loads the extension from it. Moving or deleting it disables the extension.

## Update

Replace the folder contents with the new version, then click the reload icon on the extension's card in
`chrome://extensions` and reload Slack. Saved sections are kept (they live in the browser profile, not the folder).

## Uninstall

`chrome://extensions` → **Remove**. This deletes the saved data too. Export a backup first if you want to keep it
(toolbar icon → *Settings & backup* → *Export…*).

## Moving to another browser/computer

Settings do not sync (Chrome sync storage is deliberately not used). Use *Export…* on one browser and *Import…* on the other.

## Troubleshooting

| Symptom | What to do |
|---|---|
| No strip appears | Reload the Slack tab. Check the extension is enabled and the toolbar popup switch is **On**. The strip only loads on `app.slack.com/client/…` URLs. |
| The strip covers Slack's search bar | By design the default "overlay" mode changes nothing in Slack. Click ⓘ → tick *Make room* (experimental), or see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). |
| My conversations aren't listed in the organizer | Click ⓘ → *Rescan*. Otherwise open a conversation in Slack and use the bookmark-plus button, or *Add by link*. |
| Clicking a conversation reloads Slack | Only conversations Slack is not listing in its sidebar (or when Slack ignores the click) open by loading their URL. Keep frequently used conversations visible in Slack's sidebar for reload-free switching, or turn the fallback off in Settings to get a message instead. |
| Something looks wrong | ⓘ → *Copy diagnostics* (contains counters and generic events only - no names). Turn the strip off with ⏻; Slack is then exactly as without the extension. |
