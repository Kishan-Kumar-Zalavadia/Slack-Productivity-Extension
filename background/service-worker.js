/*
 * Minimal background service worker. It has exactly one job: open the options page when the content script asks
 * (content scripts cannot call chrome.runtime.openOptionsPage themselves).
 * No network, no storage access, no tabs/history/cookies access.
 */
'use strict';

chrome.runtime.onMessage.addListener((msg, sender) => {
  // Only accept messages from our own extension's content scripts, with a known type.
  if (sender.id !== chrome.runtime.id) return;
  if (msg && msg.type === 'spx:open-options') chrome.runtime.openOptionsPage();
});
