---
name: Pull request
about: Propose a change to VoidIn
title: ''
labels: ''
assignees: ''
---

## What does this PR do?

One or two sentences. Example: "Fix the /mynetwork/ blank-page bug by adding a
URL guard before the hide logic."

## Why is this change needed?

Link the related issue (if any). Describe the user-visible problem.

## How did you verify it?

Manual test results. At minimum, verify:

- [ ] Hard refresh on `/feed/` hides the feed, sidebars intact, no flicker
- [ ] `/mynetwork/`, `/jobs/`, `/messaging/`, `/in/<user>/` render normally
- [ ] Popup toggle ON/OFF still works
- [ ] Console shows no new `[VoidIn] error` events

## Diagnostic

If your change affects the hide logic, paste a fresh `[VoidIn] DIAGNOSTIC`
JSON block from a `/feed/` reload. For the page types your change touches, paste
diagnostics from each.

## Screenshots / recordings

For UI changes, before/after screenshots help. For hide-logic changes, a short
screen recording showing `/feed/`, then `/mynetwork/`, then back to `/feed/`
proves the fix in 15 seconds.

## Checklist

- [ ] My change is scoped (no drive-by refactors, no unrelated formatting)
- [ ] I followed the project code style (strict mode, IIFE, try/catch, no
  `var`)
- [ ] I tested the scenarios in [CONTRIBUTING.md → "Testing manually"](./CONTRIBUTING.md#testing-manually)
- [ ] I bumped the version in `manifest.json` and the `VERSION` constant in
  `content.js`
- [ ] I added an entry to `CHANGELOG.md`

## Breaking changes

- [ ] No breaking changes
- [ ] Breaking change (describe below)

## Notes for the reviewer

Anything the reviewer should know: tricky logic, edge cases you considered,
things you intentionally left for follow-up.
