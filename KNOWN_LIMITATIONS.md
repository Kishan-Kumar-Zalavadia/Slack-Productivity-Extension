# Known limitations

Ordered by how likely they are to matter to you.

1. **Not yet verified against the real Slack web client.** The automated tests use a mock Slack page with Slack-like
   markup. Slack's real markup, routing and event handling can differ. Do the checklist in
   [TESTING.md](TESTING.md#manual-verification-in-your-real-workspace) first. If Slack's sidebar isn't recognized, the strip
   still works with manually added conversations; if Slack ignores the synthetic click, you get a short message and nothing changes.

2. **Slack is moved down 28 px (default since 1.0.6) - the one place the extension affects Slack's layout.** So that the strip never
   covers Slack's header (search, history arrows, help), one removable CSS rule (`html { padding-top: 28px }`, in an adopted
   stylesheet; no Slack element is touched) pushes the page down. It is **unverified on the real Slack**: if Slack sizes its layout in
   `100vh` units, the page becomes 28 px taller than the window (the document scrollbar is hidden, so nothing is cropped, but the
   bottom 28 px are reachable only by scrolling). Untick ⓘ → *Make room* (or Settings → Strip position → Overlay) to float the strip
   over Slack instead, which changes nothing in Slack but covers its top 28 px.

3. **Conversations Slack isn't listing reload the page (the optional fast path is off by default, as it did not work on a real Slack).** Conversations in Slack's sidebar open by clicking
   Slack's own link (instant). For others (collapsed/hidden sections, older DMs, a channel added by link) the strip pushes the
   conversation's URL with the standard History API and fires `popstate`, so Slack's own router can open it in well under a second,
   and checks that Slack's tab title really changed. **Only the mock Slack was tested; whether the real Slack's router reacts is
   unverified.** If it doesn't (checked after ~1.2 s), the strip loads the URL, which **reloads the page** (~Slack's own load time, about
   5 s on your machine), and after two failures with no success it stops trying the fast path (so later clicks go straight to the reload). This is on by default; Settings → "Open conversations Slack isn't listing by loading the page"
   turns the reload off, in which case you get a short message and nothing happens. I deliberately did not add any other trick (driving
   Slack's quick switcher with simulated typing, or calling/patching Slack's router) because each would interfere with Slack or
   its composer-adjacent UI. Tip: keep the conversations you use most visible in Slack's own sidebar.

4. **Real Slack may treat synthetic clicks differently.** Slack's router could, in principle, ignore events that are not user
   initiated. If so, the strip detects that Slack did not handle the click (and cancels the browser's default action) and falls
   back to loading the URL as in (3), so every click still opens the conversation - but with a reload. Check with the console
   probe in TESTING.md step 4 to see which path you get.

5. **Names depend on Slack's sidebar text.** If Slack's markup changes, names may be wrong or missing (falling back to the
   id). Use *Rename (display only)* on any item.

6. **Discovery lists what Slack renders in its sidebar.** Conversations never shown there can only be added through the
   open-conversation button or *Add by link*. Message permalinks (`/archives/<id>/p…`) resolve to their conversation.

7. **Group DMs and Enterprise Grid.** Channels (`C…`), DMs (`D…`) and group conversations (`G…`) are recognized, as are
   `/client/<enterprise>/<workspace>/<id>` paths. Other id shapes are ignored. Untested on real Enterprise Grid.

8. **Scope.** Only `https://app.slack.com/client/*` in a normal tab. Not the Slack desktop app, mobile, other domains, or
   embedded/pop-out windows.

9. **No sync.** Chrome sync storage is intentionally not used. Use *Export / Import* to move data between browsers.

10. **Unread/mention badges are not shown in the strip.** Reading them would mean reading more of Slack's state than the
    "names and links only" rule allows.

11. **Strip reordering of sections/pins is menu-based; drag and drop lives in the organizer.** (The strip is for navigation.)

12. **Limits:** 100 sections, 3000 stored conversations, 80-character names, 24-character labels, 5 MB imports.

13. **Developer-mode installation:** Chrome shows a developer-mode notice at startup, and the extension is not auto-updated.

14. **Browser support:** tested on Chrome for Testing 153 (Chromium). Other Chromium browsers should work (Navigation API,
    constructable stylesheets, Manifest V3 required); Firefox/Safari are not supported.
