---
name: Bug report
about: Something is broken or behaving unexpectedly
title: ''
labels: bug
assignees: ''
---

## Describe the bug

A clear and concise description of what the bug is.

## LinkedIn page where it happened

- [ ] `/feed/` (home feed)
- [ ] `/mynetwork/` (my network)
- [ ] `/jobs/`
- [ ] `/messaging/`
- [ ] `/in/<user>/` (profile)
- [ ] Other (specify URL):

Full URL: `https://www.linkedin.com/...`

## Steps to reproduce

1. Go to '...'
2. Click on '....'
3. Scroll down to '....'
4. See error / blank page / wrong behaviour

## Expected behaviour

A clear and concise description of what you expected to happen.

## Actual behaviour

What actually happened. Screenshots help — especially for "the page is blank"
bugs.

## Diagnostic

Please paste the `[VoidIn] DIAGNOSTIC (auto-dumped on init — copy this back to me)` JSON block from your browser console. To get it:

1. Open the affected LinkedIn page.
2. Open DevTools (F12) → Console tab.
3. In the filter input, type `VoidIn`.
4. Find the line that starts with `[VoidIn v...] DIAGNOSTIC (auto-dumped on init ...)`.
5. Below it there's a JSON block. Copy the entire block and paste it here.

If you don't see the diagnostic, type this in the console and paste the result:

```js
JSON.stringify({
  url: location.href,
  path: location.pathname,
  mainFound: !!document.querySelector('main'),
  mainChildren: Array.from(document.querySelector('main')?.children || []).map(c => ({
    tag: c.tagName,
    className: (c.className || '').toString().slice(0, 80)
  }))
}, null, 2)
```

## Environment

- **Browser**: [e.g. Chrome 126, Firefox 127, Edge 126, Brave 1.67]
- **Operating system**: [e.g. macOS 14.5, Windows 11, Ubuntu 24.04]
- **VoidIn version**: [e.g. 1.6.1 — visible in `chrome://extensions` → VoidIn → Version, or in the popup footer]

## Console errors

If you see any console errors related to VoidIn (look for lines starting with
`[VoidIn] error` or `[VoidIn]` followed by `Uncaught`), paste them here.
**Do not paste unrelated errors** — LinkedIn's own console is noisy.

## Additional context

Anything else that might be relevant. Are you logged in to LinkedIn? Are you
using a free or premium account? Are you on a slow connection?
