# Security Policy

## Scope

VoidIn is a Manifest V3 browser extension that runs on `https://*.linkedin.com/*`
only. It does not collect, transmit, or store any user data.

## What VoidIn accesses

- The DOM of pages under `*.linkedin.com` — to find and hide the main feed
  stream.
- `chrome.storage.sync` — to persist the on/off toggle across devices.
- `chrome.runtime.onChanged` — to react to toggle changes from the popup.

## What VoidIn does NOT do

- It does not make any network requests of its own.
- It does not read or transmit page content, posts, profiles, messages, or any
  other LinkedIn data.
- It does not run any analytics, telemetry, or tracking.
- It does not run any background code beyond the `chrome.storage.onChanged`
  listener and the popup's UI logic.
- It does not use `chrome.tabs`, `chrome.cookies`, `chrome.history`,
  `chrome.bookmarks`, or any other sensitive API.

## Permissions

The manifest requests only the minimum:

- `storage` — for the toggle state (synced via `chrome.storage.sync`).
- `host_permissions: ["*://*.linkedin.com/*"]` — to inject `content.js` and
  `content.css` on LinkedIn pages only.

You can audit these in `manifest.json`.

## Reporting a vulnerability

If you discover a security issue in VoidIn, please report it privately:

1. **Do not** open a public GitHub issue.
2. Email the maintainer (see `package.json` or repo profile) or use GitHub's
   [private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)
   if the repo has it enabled.
3. Include: description, reproduction steps, impact, and any proposed fix.

We will acknowledge within 72 hours and aim to ship a fix within 14 days for
critical issues.

## Audit checklist for reviewers

- Read `manifest.json` — confirm the permission set is minimal.
- Read `content.js` — confirm there are no `fetch`, `XMLHttpRequest`, `WebSocket`,
  `navigator.sendBeacon`, or any other network call.
- Read `popup.js` — confirm it only reads/writes `chrome.storage.sync` and
  renders DOM.
- Read `content.css` and `popup.css` — confirm no external resources are loaded
  (`@import url(...)`, `background-image: url(...)`, etc.).
- Confirm no third-party scripts are bundled or referenced.
