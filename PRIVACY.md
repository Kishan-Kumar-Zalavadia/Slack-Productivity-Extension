# Privacy

**Everything stays on your device. Nothing is ever transmitted.**

## What the extension reads from Slack

Only, and only from Slack's visible sidebar and current URL/tab title:

* the **link target** of each conversation (`/client/<workspace-id>/<conversation-id>`), and
* its short **visible name** (e.g. `general`, `Ada Lovelace`).

It additionally uses the page **URL** and **tab title** to identify the conversation you currently have open.

## What it never reads

Message text, threads, history, search, files/attachments, the message composer or drafts, reactions, user profiles,
presence, notification state, unread counts, cookies, tokens, Slack's JavaScript state or network traffic. Links inside
the message area, dialogs and menus are explicitly excluded from discovery.

## What it stores (`chrome.storage.local`, in this browser profile)

| Data | Purpose |
|---|---|
| Section names, order, color, collapsed state | the strip and organizer |
| Conversation id, name (as seen, or your own display name), kind (channel/DM) | dropdown entries |
| Per-conversation color, label, hidden flag | visual customization |
| Pinned ids and order | quick access |
| Preferences (on/off, theme, pinned style, position, fast-switch and reload fallback) | settings |
| `spx:navstats`: two counters (fast in-app switch worked / didn't) | decide whether to keep trying it |

Data is stored **per Slack workspace id**. Conversations you have not organized, pinned or hidden are not stored at all.
Diagnostics are in memory only, hold counters and generic events, and contain **no** conversation names or IDs.

## What is never used

Cloud databases, servers, Chrome sync storage, analytics, telemetry, crash reporting, external APIs, remote JavaScript,
fonts or images from the internet, advertising or tracking identifiers. The extension has no network permission, and its
extension pages are served with `connect-src 'none'`.

## Your controls

* **Off** (⏻ / toolbar popup): removes the extension's visual layer; keeps data.
* **Export / Import**: a JSON file you control. It contains conversation names and ids - treat it as confidential company metadata.
* **Reset preferences** and **Delete data**: separate actions in Settings.
* **Uninstall**: removes everything.

Conversation names and workspace ids can be sensitive company information; your organization's policy for
browser extensions and local data applies. This extension does not copy, sync or upload that information.
