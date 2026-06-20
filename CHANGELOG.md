# Changelog

All notable changes to VoidIn will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.6.1] - 2026-06-20

### Fixed
- **CRITICAL**: Extension was hiding the central column on LinkedIn pages that are
  NOT the feed (e.g. `/mynetwork/`, `/jobs/`, `/messaging/`, `/in/<user>/`), causing
  those pages to go blank. These pages share the same 3-column layout as `/feed/`
  but their middle column is "people you may know", "job listings", "message
  threads", etc. — not the feed.
- Added a **URL guard** in `hideFeed()`, `applyState()`, and the `popstate` handler:
  the extension now only runs its hide logic on `/`, `/feed`, and `/feed/`.
  Everything else is a no-op (with a single `[VoidIn] feed_not_applicable` log
  line so the user can see why nothing happened).
- Diagnostic JSON now includes `path` and `shouldHideOnThisPage: true|false` for
  easier debugging.

## [1.6.0] - 2026-06-20

### Added
- **Hard guard** in `hideFeed()`: never hide an element that contains `<aside>`
  descendants. This is the last line of defense against accidentally hiding a page
  layout container.
- **`SECTION` boost** in scoring: `+5000` for `<section>` elements, since modern
  LinkedIn wraps the main feed in a `<section>` between two `<aside>` rails.
- **`unHideAll()` recovery on init**: automatically un-hides anything a previous
  extension version may have wrongly tagged. Refresh = automatic recovery.
- **Diagnostic dump** is now auto-printed to console on init, after 1.5s, and
  after 4s. Content scripts run in MV3's isolated JavaScript world, so
  `window.__voidin` is NOT callable from the page's DevTools console — the
  diagnostic is dumped via `console.log` instead so the user can copy the JSON.

### Changed
- `findLargestChildOfMain()` now keeps diving while it has exactly 1 child that
  contains 2+ asides (signals a layout container), up to 5 levels deep.
- `asidePenalty` is now `-1000` per aside descendant (was `-500` per aside
  descendant above 2 only).
- The diagnostic now includes `mainChildren`, `mainGrandchildren`, and
  `mainGreatGrandchildren` for full visibility of the DOM structure.

## [1.5.0] - 2026-06-20

### Added
- Diagnostic JSON printed to console on init (auto-dump, no helper call needed).
- `__voidin` debug helper installed in the content script's isolated world
  (note: not directly callable from the page's DevTools console because of MV3
  isolated worlds; the auto-dumped diagnostic is the source of truth).

### Changed
- `findLargestChildOfMain()` extended to dive one level deeper when the only
  direct child of `main` has 2+ asides (signals a layout wrapper).

## [1.4.0] - 2026-06-20

### Added
- "Largest-child-of-main" fallback: if no specific feed marker matches, the
  extension picks the largest direct child of `main` and tags it. The element
  must contain feed markers to win.

### Changed
- `findFeedRoot()` strategy 4 uses the new largest-child heuristic instead of
  returning null.

## [1.3.0] - 2026-06-20

### Added
- More feed markers: `[data-urn*="activity"]`, `[data-urn*="ugcPost"]`,
  `[aria-label*="Feed updates" i]`, `[aria-label*="feed posts" i]`,
  `[role="article"]`, `article`, `[class*="feed" i]`, `[class*="post-stream" i]`.
- Stricter aside penalty in scoring.

## [1.2.0] - 2026-06-20

### Added
- `[class*="scaffold-layout__main"]` and other BEM-contains selectors as
  fallbacks for the `main` column detection.

## [1.1.0] - 2026-06-20

### Added
- Multi-strategy main column detection: `main[role="main"]`, `main`,
  `[role="main"]`, `.scaffold-layout__main`, `[class*="scaffold-layout__main"]`,
  `.application-outlet main`, etc.
- Nuclear fallback: if no main column is found, the script searches the whole
  document for any feed marker and walks up to hide the closest non-page-level
  ancestor.
- Defensive structural fallback: when the main column has exactly 1 child, the
  script dives into it to find the actual feed column.
- `unHideAll()` recovery helper (later moved into `init()` in v1.6.0).
- `dumpDiagnosticToConsole()` helper that prints the full DOM diagnostic JSON
  to the console.

## [1.0.0] - 2026-06-20

### Added
- Initial release.
- Manifest V3 Chrome/Firefox extension.
- `content.js` with `findFeedRoot()` and `hideFeed()` based on `.scaffold-layout__main`
  selector.
- `content.css` injected at `document_start` to hide the feed before first paint.
- `popup.html`, `popup.js`, `popup.css` — vanilla JS, dark/charcoal theme.
  Single "Enter the Void" / "Return to Chaos" toggle.
- `MutationObserver` throttled to 120ms, watches DOM changes and re-hides any
  feed chunks the SPA lazy-loads.
- Structured `[VoidIn]` console logging for key lifecycle events.
- Defensive design: every external interaction (storage read, DOM query,
  observer attach) is wrapped in `try/catch`. Errors are logged with `phase`
  context but never propagate — so if LinkedIn renames everything tomorrow, the
  rest of the page keeps working.
- Comprehensive `README.md` with load instructions and technical documentation.
- 16/48/128px toolbar icons (charcoal square with lime ring + void dot).
