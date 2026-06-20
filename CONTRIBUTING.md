# Contributing to VoidIn

Thanks for your interest in making VoidIn better. This document explains how to
set up the project locally, the code style we use, and how to submit a change.

## Quick start

You don't need Node, npm, or any build tooling to work on VoidIn. The entire
extension is plain HTML, CSS, and vanilla JavaScript.

### 1. Load the extension in Developer Mode

See [README.md → "Load locally"](./README.md#load-locally-developer-mode) for
the exact steps for Chrome / Edge / Brave and Firefox.

After loading, navigate to `https://www.linkedin.com/feed/`. The feed should
disappear. Open the DevTools console and filter by `[VoidIn]` to see the
lifecycle logs.

### 2. Make your change

Edit files in this directory, then come back to
`chrome://extensions` → VoidIn → **Reload** to pick up the changes. There's no
build step, no transpilation, no bundler. What you write is what runs.

## Project structure

```
VoidIn/
├── manifest.json     # Manifest V3 manifest
├── content.js        # The hide logic + MutationObserver
├── content.css       # CSS injected at document_start
├── popup.html        # Extension popup markup
├── popup.js          # Popup logic
├── popup.css         # Popup theme
├── icons/            # 16/48/128 px toolbar icons (regenerate via _generate.py)
│   ├── _generate.py
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
├── README.md
├── CHANGELOG.md
├── CODE_OF_CONDUCT.md
├── CONTRIBUTING.md   # this file
├── LICENSE
└── .github/          # Issue + PR templates, CI workflow
```

## Code style

### JavaScript

- Strict mode (`'use strict';`) at the top of every file.
- Wrap each file in an IIFE to avoid global namespace pollution.
- No `var`. Use `const` by default, `let` only when reassignment is needed.
- Use `try/catch` around every external interaction (DOM query, storage read,
  observer attach). Never let an error propagate out of the extension.
- Prefer `const X = 5;` over `const x = 5;` for top-level constants in content.js
  (we use `SCREAMING_SNAKE_CASE` for module-level constants).
- Use template literals, not string concatenation.
- Add a JSDoc comment to every non-trivial function.

### CSS

- One file per concern (`content.css` for the page, `popup.css` for the popup).
- Use CSS custom properties (variables) for colors and spacing.
- `!important` is acceptable **only** on the hide rules and only for the
  primary selector (the `.voidin-feed-hidden` class). We need it to override
  LinkedIn's own inline styles.

### Naming

- `voidin-feed-hidden` — the hide class added to feed elements.
- `__voidin` — reserved namespace on `window` for debug helpers (MV3 isolated
  world note: this is not visible to the page's DevTools console).

## How the hide logic works (read this before changing selectors)

LinkedIn rotates its obfuscated class names frequently. We use a **multi-strategy,
defense-in-depth** approach. The hide logic lives in `content.js`:

1. **URL guard** — `shouldHideOnThisPage()` only proceeds on `/`, `/feed`, `/feed/`.
   Other pages (`/mynetwork/`, `/jobs/`, `/messaging/`, etc.) are no-ops.

2. **Main column detection** — `findMainColumn()` tries 9 semantic selectors in
   priority order (`main[role="main"]`, `main`, `[role="main"]`,
   `.scaffold-layout__main`, etc.). If none match, a structural fallback picks
   the middle child of `.scaffold-layout` or `.application-outlet`.

3. **Feed root detection** — `findFeedRoot()` runs 4 strategies in order:
   1. Walk up from known feed markers (`[data-view-name*="feed"]`, etc.) to the
      direct child of `main`.
   2. Scan direct children of `main` for nested feed markers.
   3. Heuristic: if the first direct child of `main` has 2+ `<article>` /
      `[role="article"]` / `[data-urn]` descendants, treat it as the feed.
   4. Last resort: `findLargestChildOfMain()` — keeps diving into single-child
      wrappers that contain 2+ `<aside>` elements (signals a layout container),
      then picks the largest non-aside, non-layout-wrapper child. `<section>`
      elements get a `+5000` boost because modern LinkedIn wraps the feed in a
      `<section>` between two `<aside>` rails.

4. **Hard guards** — `hideFeed()` short-circuits if any of:
   - `shouldHideOnThisPage()` returns false.
   - The candidate is null.
   - The candidate contains any `<aside>` descendants (it's a layout container,
     not the feed).

5. **Recovery** — `unHideAll()` is called at init to undo any incorrect hide
   from a previous extension version. Refresh = automatic recovery.

### When you change selectors

After editing any selector, follow this checklist:

1. Reload the extension (`chrome://extensions` → Reload).
2. Hard refresh LinkedIn (`Cmd+Shift+R` / `Ctrl+Shift+R`).
3. Open the console and filter by `[VoidIn]`. You should see the
   `[VoidIn] DIAGNOSTIC (auto-dumped on init — copy this back to me)` block.
4. Verify the diagnostic shows `feedRootFound: true`, `feedRootTag: "SECTION"`,
   and `hiddenCount: 1` (exactly one element hidden).
5. Navigate to `/feed/`, `/mynetwork/`, `/jobs/`, `/messaging/`. The feed
   page should hide; the others should be untouched (only
   `[VoidIn] feed_not_applicable` log).
6. Navigate back to `/feed/`. Feed should be hidden again.

If any step fails, **don't ship it**. The v1.6.0 / v1.6.1 debugging session
showed how a small selector change can break a sibling page.

## Testing manually

There is no automated test suite (zero dependencies is a feature, not a bug —
this extension should be auditable in 5 minutes). Test the following scenarios
manually before submitting a PR:

| Scenario | Expected |
| --- | --- |
| Hard refresh on `/feed/` | Feed hidden, sidebars intact, no flicker |
| Scroll `/feed/` to bottom (lazy load) | New feed chunks get hidden on the fly |
| Click "My Network" in the top nav | `/mynetwork/` renders normally |
| Click "Jobs" in the top nav | `/jobs/` renders normally |
| Click "Messaging" in the top nav | `/messaging/` renders normally |
| Open a profile `/in/<user>/` | Profile renders normally |
| Open the popup, toggle off | Feed reappears immediately |
| Open the popup, toggle on | Feed disappears immediately |
| Check console for `[VoidIn]` errors | No "error" lifecycle events |

## Submitting a change

1. Fork the repository.
2. Create a branch: `git checkout -b fix/your-bug-or-feature`.
3. Make your change. Keep it focused. One change per PR.
4. Test manually using the matrix above.
5. Commit with a clear message: `git commit -m "fix: <description>"` or
   `feat: <description>`. Reference the issue number if applicable.
6. Push your branch: `git push origin fix/your-bug-or-feature`.
7. Open a Pull Request. Fill out the PR template. Link any related issues.

## Reporting a bug

Use the [bug report template](.github/ISSUE_TEMPLATE/bug_report.md). The most
useful things you can include:

- LinkedIn page URL where the bug happened (`/feed/`, `/mynetwork/`, etc.)
- What you expected to see
- What you actually saw
- The full `[VoidIn] DIAGNOSTIC` JSON block from the console (filter by
  `[VoidIn]`, copy the JSON, paste it in the issue)
- Chrome/Firefox version
- A screenshot if relevant

## Suggesting a feature

Use the [feature request template](.github/ISSUE_TEMPLATE/feature_request.md).
Keep it focused on user value. The extension's philosophy is "lightweight,
privacy-focused, vanilla". New features that require a build system, runtime
dependencies, or remote config will be declined.

## Code of Conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md). Be
respectful. We are all here to make a small, sharp tool better.
