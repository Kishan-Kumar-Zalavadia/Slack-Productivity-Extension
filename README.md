<div align="center">

<img src="docs/hero.png" alt="Slack Productivity Strip: a bookmarks-style top bar for Slack on the web with custom sections, colors, labels and pinned channels" width="100%">

# Slack Productivity Strip

**A Chrome extension that adds a bookmarks-style top bar to Slack on the web.**<br>
Group your channels and DMs into your own sections, open them from dropdowns, and jump anywhere in one click.<br>
Local-only. No tracking. It never reads your messages.

[![GitHub stars](https://img.shields.io/github/stars/Kishan-Kumar-Zalavadia/Slack-Productivity-Extension?style=flat&logo=github&label=stars)](https://github.com/OWNER/REPO/stargazers)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white)](manifest.json)
[![Tests](https://img.shields.io/badge/tests-102%20passing-brightgreen)](TESTING.md)
[![No tracking](https://img.shields.io/badge/telemetry-none-success)](PRIVACY.md)
[![Dependencies](https://img.shields.io/badge/runtime%20dependencies-0-success)](ARCHITECTURE.md)

[Install](#install-in-2-minutes) · [Features](#features) · [Privacy & security](#privacy--security) · [FAQ](#faq) · [Known limitations](KNOWN_LIMITATIONS.md)

</div>

> **Unofficial.** This project is not affiliated with, endorsed by, or sponsored by Slack Technologies or Salesforce. "Slack" is a trademark of its owner.

---

## Why this exists

If you live in Slack all day, the sidebar becomes a long scroll of channels and DMs. **Slack Productivity Strip** puts the
conversations you actually use in a slim, Chrome-bookmarks-style bar at the top of Slack: sections like *Important*,
*Development* or *Meetings*, each opening into a dropdown of channels, DMs and groups, with colors, labels and pinned quick-access chips.

It is a **visual layer only**. It does not change your Slack account, workspace, messages, notifications or read state, and it
stores everything in your own browser.

## Features

| | |
|---|---|
| **Bookmark-style top bar** | Every section is a button; click it for a dropdown of its channels and DMs. Works with dozens of sections (scroll arrows + an "all sections" menu). |
| **Your own sections** | Create, rename, delete, reorder and collapse sections. Add channels, DMs and group DMs by drag & drop **or** menus (keyboard friendly). |
| **Fast switching** | Conversations in Slack's sidebar open instantly with no page reload. Others open by loading their Slack URL. |
| **Pinned quick access** | Pin your top conversations as chips on the bar, or fold them into a single "Pinned" menu. |
| **Colors & labels** | Color-code sections and conversations and add short labels like *Urgent* or *Follow up*. |
| **Hide without side effects** | Hide a conversation *from the extension only*. It is never archived, muted, left or marked as read. |
| **Light, dark, or automatic theme** | Follows your system theme by default. |
| **One-click OFF switch** | Removes the whole visual layer instantly. Your data stays saved. |
| **Backup & restore** | Export/import your setup as a JSON file. Reset preferences and delete data are separate actions. |
| **Quiet by design** | No persistent warning banners. A small ⓘ popover holds status, rescan and diagnostics. |

<table>
<tr>
<td width="50%"><b>Dropdown of conversations</b><br><img src="docs/screenshots/dropdown-light.png" alt="Slack top bar extension: Important section dropdown listing channels and DMs with color dots and labels"></td>
<td width="50%"><b>Organizer (dark theme)</b><br><img src="docs/screenshots/organizer-dark.png" alt="Organizer drawer for creating, renaming, reordering and color-coding Slack sections"></td>
</tr>
</table>

<sub>Screenshots are rendered from the project's mock-Slack test page with sample data, not from a real workspace.</sub>

## Install in 2 minutes

The extension is not on the Chrome Web Store yet, so you install it as an unpacked extension. There is **no build step** and **no dependencies**.

1. **Download** this repository (green **Code** button → **Download ZIP**) and unzip it, or `git clone https://github.com/OWNER/REPO.git`.
2. Open `chrome://extensions` in Chrome (or another Chromium browser).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the folder that contains `manifest.json`.
5. Open Slack in the browser (`https://app.slack.com/client/...`) and reload the tab once.

Chrome may show a "disable developer mode extensions" notice at startup for unpacked extensions. That is normal. Pin the toolbar
icon for a quick on/off switch. More detail: [INSTALL.md](INSTALL.md).

### First use (30 seconds)

1. Click the `≡` button at the right end of the bar to open the **Organizer**.
2. Type a section name (for example *Important*) and press **Add**.
3. Drag a conversation from **In Slack's sidebar** onto the section, or press its **+**.
4. Close the organizer, open the section from the bar, and click a conversation to jump to it.

## Privacy & security

Built to be boring in the right ways. Every claim below is backed by a test or by the code; see [SECURITY.md](SECURITY.md) for the full table.

- **Local only.** Data lives in `chrome.storage.local` on your device. No cloud, no sync storage, no analytics, no telemetry, no remote code, no external requests (the extension's Content Security Policy blocks network connections).
- **Reads the minimum.** Only the *visible names and links of conversations in Slack's sidebar*, plus the tab title and URL. Never message text, history, the composer, drafts or attachments.
- **Doesn't touch Slack's internals.** No cookies or tokens, no network interception, no private Slack APIs, no patching of Slack's JavaScript or React state, no Slack-owned DOM moved or modified.
- **Doesn't act on your account.** It never sends, deletes, archives, mutes, leaves or marks anything.
- **Minimal permissions.** Only `storage`, and a content script on `https://app.slack.com/client/*`. No `tabs`, `cookies`, `history`, `webRequest` or `scripting`.
- **Isolated UI.** Everything lives in one closed Shadow DOM host, so Slack's styles and scripts cannot reach it and vice versa.

The one place the extension affects Slack's layout: by default it adds a single CSS rule that moves Slack 28 px down so the bar never covers Slack's header. You can switch that to a floating overlay in the ⓘ popover or Settings. Details in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## Honest status

- **Automated tests:** 102 tests (31 unit, 71 end-to-end in real Chrome) run against a **local mock Slack**, never a real workspace. See [TESTING.md](TESTING.md).
- **Real Slack:** Slack's web client changes over time and I can't test every account type. If something looks wrong, ⓘ → *Copy diagnostics* and open an issue.
- **Reloads for unlisted conversations:** Slack's web app only lets an extension open a conversation without a reload if Slack itself lists it in the sidebar. For other conversations the page reloads, and the load time is Slack's own. Full explanation in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## FAQ

<details>
<summary><b>Does this work with the Slack desktop app?</b></summary>
No. It is a browser extension and works with Slack's web client at <code>app.slack.com</code> in Chrome. It is a standard Manifest V3 extension, so other Chromium browsers should work too, but only Chrome has been tested.
</details>

<details>
<summary><b>Can my employer or Slack see what I organize?</b></summary>
The extension sends nothing anywhere. Your sections are stored only in your browser. Whether your workplace restricts browser extensions is a separate matter, so check your organization's policy before installing.
</details>

<details>
<summary><b>Will it mark messages as read, mute or archive my channels?</b></summary>
No. Opening a conversation from the bar is the same as clicking it in Slack. Hiding a conversation hides it from the extension only and changes nothing in Slack.
</details>

<details>
<summary><b>Why does Slack reload when I open some conversations?</b></summary>
If Slack isn't currently listing a conversation in its sidebar, the extension can only open it by loading its Slack URL. Conversations that Slack lists open instantly with no reload. You can turn the reload off in Settings to get a short message instead.
</details>

<details>
<summary><b>The bar doesn't show my conversations / names are missing.</b></summary>
Open ⓘ and press <b>Rescan</b>. If Slack's markup changed and the sidebar isn't recognized, add conversations by hand with the bookmark-plus button or the organizer's <b>Add by link</b>, then use <b>Copy diagnostics</b> in an issue.
</details>

<details>
<summary><b>How do I turn it off, reset it, or delete my data?</b></summary>
<b>Off:</b> the ⏻ button (or the toolbar popup) removes the whole visual layer and keeps your data. <b>Reset preferences</b> and <b>Delete data</b> are separate buttons in Settings. Uninstalling removes everything.
</details>

<details>
<summary><b>Does it work with multiple workspaces?</b></summary>
Yes. Sections, pins, colors and labels are stored separately for each Slack workspace.
</details>

## How it's built

Vanilla JavaScript, Manifest V3, no framework and no build step. A closed Shadow DOM UI, a single source-of-truth store, a read-only Slack adapter, and a navigation module that uses Slack's own links. Modules, data model and design decisions: [ARCHITECTURE.md](ARCHITECTURE.md).

```text
manifest.json     MV3, permissions: storage only
src/shared/       data model, constants, storage, helpers
src/core/         store (single source of truth), safety (error budget, teardown)
src/slack/        read-only adapter, navigator
src/ui/           strip, organizer, panels, drag & drop, styles
options/ popup/   settings page and toolbar popup
tests/            unit tests + end-to-end tests (real Chrome, mock Slack)
```

## Run the tests

```bash
node --test tests/unit/*.test.js                       # fast unit + static checks
node --test --test-concurrency=1 tests/e2e/*.test.js   # real Chrome via Playwright (needs Playwright + Chrome)
```

## Contributing

Issues and pull requests are welcome.

- **Bug report:** include your Chrome version, what you clicked, what you expected, and the text from ⓘ → *Copy diagnostics* (it contains counters only, no message content).
- **Pull request:** keep it small and focused, add or update a test, and run both test commands above. Anything that touches Slack's DOM, network or internals will be declined; see the rules in [SECURITY.md](SECURITY.md).
- **Ideas:** open an issue first so we can agree on the approach before you write code.

## Documentation

[INSTALL](INSTALL.md) · [ARCHITECTURE](ARCHITECTURE.md) · [SECURITY](SECURITY.md) · [PRIVACY](PRIVACY.md) · [TESTING](TESTING.md) · [KNOWN LIMITATIONS](KNOWN_LIMITATIONS.md) · [CHANGELOG](CHANGELOG.md)

## License

[MIT](LICENSE). If this saves you scrolling, a ⭐ helps other Slack users find it.

<sub>Keywords: Slack Chrome extension, Slack bookmarks bar, Slack sidebar organizer, Slack custom sections, Slack channel bookmarks, Slack favorites bar, Slack productivity, Slack top navigation bar, organize Slack channels and DMs.</sub>
