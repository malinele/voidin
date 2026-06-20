/*
 * VoidIn — content.js
 *
 * Hides the LinkedIn main feed stream while keeping the rest of the page (nav, messaging,
 * notifications, sidebars, job search) intact.
 *
 * Design principles:
 *   - IIFE + namespace → no global pollution.
 *   - Pure CSS path (content.css, applied at document_start) handles the first paint so users
 *     never see a flicker.
 *   - MutationObserver is the fallback for SPA route changes and lazy-loaded feed chunks.
 *   - Defense in depth: if LinkedIn renames everything overnight, we log and degrade silently
 *     instead of throwing.
 *   - Structured `[VoidIn]` logging with `lifecycle` + `context` keys for easy filtering.
 */
(function voidInContentScript() {
  'use strict';

  // ---------------------------------------------------------------------------
  // Constants & configuration
  // ---------------------------------------------------------------------------

  const LOG_PREFIX = '[VoidIn]';
  const VERSION = '2.6.1';
  const STORAGE_KEY = 'voidin_enabled';
  const DEBUG_KEY = 'voidin_debug';
  const HIDDEN_CLASS = 'voidin-feed-hidden';
  const OBSERVER_THROTTLE_MS = 120;
  const DEBUG_FLAG = '__voidin';

  // Main column selectors — ordered by stability. We try semantic / role-based first,
  // then BEM contains, then structural fallback.
  const MAIN_COLUMN_SELECTORS = [
    'main[role="main"]',
    'main',
    '[role="main"]',
    '.scaffold-layout__main',
    '[class*="scaffold-layout__main"]',
    '.application-outlet main',
    '.application-outlet > main',
    '#main',
    '.main'
  ];

  // Feed markers — ordered by stability. The more generic the selector, the later it appears.
  // We use `*=` substring matches as fallbacks because LinkedIn occasionally appends
  // obfuscation suffixes to long-standing class names.
  const FEED_MARKERS = [
    '[data-view-name="feed-container"]',
    '[data-view-name*="feed"]',
    '.feed-shared-update-list',
    '.feed-shared-update-v2',
    '.feed-shared-news-module',
    '.feed-shared-news',
    '[class*="feed-shared-update-v2"]',
    '[class*="feed-shared-update-list"]',
    '[class*="feed-shared-news"]',
    '[class*="scaffold-finite-scroll"]',
    // URN-based: LinkedIn URNs for posts (urn:li:activity:..., urn:li:ugcPost:...) are
    // a stable, semantic anchor that survives obfuscation of class names.
    '[data-urn*="activity"]',
    '[data-urn*="ugcPost"]',
    // ARIA labels.
    '[aria-label*="Feed updates" i]',
    '[aria-label*="feed posts" i]',
    // Generic article anchors — modern LinkedIn likely uses role="article" or <article>.
    '[role="article"]',
    'article',
    // Last-resort markers for any class with "feed" or "post" in it.
    '[class*="feed" i]',
    '[class*="post-stream" i]'
  ];

  // ---------------------------------------------------------------------------
  // Logging — structured, filterable, production-grade
  // ---------------------------------------------------------------------------

  let debugMode = false;

  function log(lifecycle, context) {
    if (!debugMode && lifecycle !== 'error' && lifecycle !== 'feed_hidden' && lifecycle !== 'initialized') {
      return;
    }
    const safeContext = context && typeof context === 'object' ? context : {};
    try {
      // Stringify defensively — never let logging throw.
      const payload = {
        lifecycle,
        ts: Date.now(),
        ...safeContext
      };
      // eslint-disable-next-line no-console
      console.log(LOG_PREFIX, lifecycle, payload);
    } catch (_) {
      // eslint-disable-next-line no-console
      console.log(LOG_PREFIX, lifecycle);
    }
  }

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------

  let enabled = true;
  let observer = null;
  let observerTimer = null;
  let observedBody = null;

  /**
   * URL guard: only attempt to hide on pages that actually have the main feed
   * stream. LinkedIn has many pages with a similar 3-column layout (mynetwork,
   * jobs, messaging, profile) where the central column is NOT the feed — it's
   * "people you may know", job listings, message threads, etc. Hiding those by
   * mistake makes the page go blank.
   *
   * We only run the hide logic on the home feed pages. Everything else is a no-op
   * (with a single log line so the user can see why we didn't act).
   */
  function shouldHideOnThisPage() {
    try {
      const path = (location && location.pathname) ? location.pathname.toLowerCase() : '';
      return path === '/' || path === '/feed' || path === '/feed/';
    } catch (_) {
      return false;
    }
  }

  // ---------------------------------------------------------------------------
  // DOM detection — multi-strategy, never throws
  // ---------------------------------------------------------------------------

  /**
   * Find the LinkedIn main content column using a chain of fallback selectors.
   * LinkedIn rotates `.scaffold-layout__main` periodically, so we try a stable
   * `main[role="main"]` first, then BEM contains, then structural fallback.
   */
  function findMainColumn() {
    for (let i = 0; i < MAIN_COLUMN_SELECTORS.length; i++) {
      const sel = MAIN_COLUMN_SELECTORS[i];
      try {
        const el = document.querySelector(sel);
        if (el) {
          log('main_column_found', { strategy: i + 1, selector: sel });
          return el;
        }
      } catch (_) { /* selector invalid in this browser, skip */ }
    }

    // Structural fallback: find `.scaffold-layout` (or any of its variants) and pick
    // the central column. LinkedIn's layout is always: [left rail] [main] [right rail].
    try {
      const layout =
        document.querySelector('.scaffold-layout') ||
        document.querySelector('[class*="scaffold-layout"]') ||
        document.querySelector('.application-outlet');
      if (layout) {
        // First <div> child with the most descendants is usually the main column.
        const candidates = Array.from(layout.children).filter(
          (c) => c instanceof HTMLElement && c.children.length > 0
        );
        if (candidates.length >= 2) {
          // Pick the middle one (left | main | right) — most reliable heuristic.
          const middle = candidates[Math.floor(candidates.length / 2)];
          if (middle) {
            log('main_column_found', { strategy: 'structural-middle' });
            return middle;
          }
        }
        if (candidates.length === 1) {
          log('main_column_found', { strategy: 'structural-only-child' });
          return candidates[0];
        }
      }
    } catch (_) { /* fallthrough */ }

    log('main_column_missing');
    return null;
  }

  /**
   * Nuclear fallback: completely ignore the main column, find any feed marker in the
   * document, and hide the closest meaningful container. Skips page-level elements
   * (`body`, `html`, `scaffold-layout*` root) so we don't blank the entire page.
   *
   * Strategy: score every element in the document by how many feed-marker descendants
   * it has. The highest-scoring non-page-level element wins.
   */
  function nuclearFindFeedRoot() {
    try {
      let bestCandidate = null;
      let bestScore = 0;

      // Gather all leaf candidates that match ANY feed marker.
      const candidateLeaves = [];
      for (let mi = 0; mi < FEED_MARKERS.length; mi++) {
        const marker = FEED_MARKERS[mi];
        let nodes = [];
        try { nodes = Array.from(document.querySelectorAll(marker)); } catch (_) { continue; }
        for (let ni = 0; ni < nodes.length; ni++) candidateLeaves.push(nodes[ni]);
      }

      if (candidateLeaves.length === 0) {
        log('feed_root_not_found', { strategy: 'nuclear', reason: 'no-leaf-matches' });
        return null;
      }

      log('nuclear_leaves_found', { count: candidateLeaves.length });

      for (let ni = 0; ni < candidateLeaves.length; ni++) {
        const leaf = candidateLeaves[ni];
        // Walk up at most 6 levels to find a container that's not the page itself.
        let walker = leaf;
        for (let lvl = 0; lvl < 6; lvl++) {
          if (!walker || !walker.parentElement) break;
          walker = walker.parentElement;
          if (!(walker instanceof HTMLElement)) continue;
          const cls = (walker.className || '').toString();
          if (walker.tagName === 'BODY' || walker.tagName === 'HTML') break;
          // Skip the page-level scaffold-layout root (it would hide everything).
          if (cls.indexOf('scaffold-layout') !== -1 && cls.indexOf('__main') === -1) continue;
          // Score: count how many feed markers are descendants.
          let score = 0;
          for (let s = 0; s < FEED_MARKERS.length; s++) {
            try { score += walker.querySelectorAll(FEED_MARKERS[s]).length; } catch (_) { /* noop */ }
          }
          // Boost: prefer elements with multiple direct children.
          score += Math.min(walker.children.length, 10);
          // Penalize tiny elements (single child, no nested feed).
          if (walker.children.length < 2) score = Math.floor(score / 2);
          if (score > bestScore) {
            bestScore = score;
            bestCandidate = walker;
          }
        }
      }

      if (bestCandidate) {
        log('feed_root_found', { strategy: 'nuclear', score: bestScore });
        return bestCandidate;
      }
      log('feed_root_not_found', { strategy: 'nuclear', reason: 'no-ancestor-candidate' });
      return null;
    } catch (err) {
      log('error', { phase: 'nuclear_find', message: String(err && err.message || err) });
      return null;
    }
  }

  /**
   * Auto-dump diagnostic info to the console so the user can read it without needing
   * to call a debug helper. Content scripts live in an isolated world, so functions
   * defined in content.js are NOT callable from the page's DevTools console — but
   * console.log output is shared across worlds.
   */
  function dumpDiagnosticToConsole() {
    try {
      const main = findMainColumn();
      const root = findFeedRoot();

      // Children of main: this is THE key info for finding the feed.
      const mainChildren = main ? Array.from(main.children).slice(0, 15).map((c, i) => {
        const cls = (c.className || '').toString();
        return {
          index: i,
          tag: c.tagName,
          className: cls.slice(0, 100),
          classLength: cls.length,
          childCount: c.children.length,
          descendantCount: c.querySelectorAll('*').length,
          articleRoleCount: c.querySelectorAll('[role="article"]').length,
          articleTagCount: c.querySelectorAll('article').length,
          dataUrnCount: c.querySelectorAll('[data-urn]').length,
          asideCount: c.querySelectorAll('aside').length,
          firstChildTag: c.children[0] && c.children[0].tagName,
          firstChildClass: c.children[0] ? (c.children[0].className || '').toString().slice(0, 60) : null,
          firstInnerSnippet: c.innerHTML ? c.innerHTML.slice(0, 120).replace(/\s+/g, ' ') : ''
        };
      }) : [];

      // If main has 1 child (layout container), also report its children —
      // that's where the actual feed lives in modern LinkedIn.
      // Also keep diving up to 2 levels to find the actual feed column.
      let mainGrandchildren = [];
      let mainGreatGrandchildren = [];
      if (main && main.children.length === 1) {
        const layout = main.children[0];
        if (layout instanceof HTMLElement) {
          mainGrandchildren = Array.from(layout.children).slice(0, 10).map((c, i) => {
            const cls = (c.className || '').toString();
            return {
              index: i,
              tag: c.tagName,
              className: cls.slice(0, 100),
              childCount: c.children.length,
              descendantCount: c.querySelectorAll('*').length,
              articleRoleCount: c.querySelectorAll('[role="article"]').length,
              articleTagCount: c.querySelectorAll('article').length,
              dataUrnCount: c.querySelectorAll('[data-urn]').length,
              asideCount: c.querySelectorAll('aside').length
            };
          });

          // If the only grandchild is itself a layout container (has 2+ asides),
          // dive one more level.
          if (layout.children.length === 1) {
            const inner = layout.children[0];
            if (inner instanceof HTMLElement) {
              const innerAsideCount = inner.querySelectorAll('aside').length;
              if (innerAsideCount >= 2) {
                mainGreatGrandchildren = Array.from(inner.children).slice(0, 10).map((c, i) => {
                  const cls = (c.className || '').toString();
                  return {
                    index: i,
                    tag: c.tagName,
                    className: cls.slice(0, 100),
                    childCount: c.children.length,
                    descendantCount: c.querySelectorAll('*').length,
                    articleRoleCount: c.querySelectorAll('[role="article"]').length,
                    articleTagCount: c.querySelectorAll('article').length,
                    dataUrnCount: c.querySelectorAll('[data-urn]').length,
                    asideCount: c.querySelectorAll('aside').length
                  };
                });
              }
            }
          }
        }
      }

      const mainSelectorResults = MAIN_COLUMN_SELECTORS.map((sel) => {
        try {
          const el = document.querySelector(sel);
          return { sel, hit: !!el, tag: el && el.tagName, className: el ? (el.className || '').toString().slice(0, 60) : null };
        } catch (e) { return { sel, hit: false, error: e.message }; }
      });
      const feedMarkerResults = FEED_MARKERS.map((sel) => {
        try { const els = document.querySelectorAll(sel); return { sel, count: els.length }; }
        catch (e) { return { sel, count: 0, error: e.message }; }
      });
      const report = {
        version: VERSION,
        url: location.href,
        path: location.pathname,
        shouldHideOnThisPage: shouldHideOnThisPage(),
        mainColumnFound: !!main,
        mainColumnTag: main && main.tagName,
        mainColumnClass: main ? (main.className || '').toString().slice(0, 100) : null,
        mainChildren,
        mainGrandchildren,
        mainGreatGrandchildren,
        feedRootFound: !!root,
        feedRootTag: root && root.tagName,
        feedRootClass: root ? (root.className || '').toString().slice(0, 100) : null,
        hiddenCount: document.querySelectorAll('.' + HIDDEN_CLASS).length,
        mainSelectorResults,
        feedMarkerResults
      };
      console.log('%c[VoidIn v' + VERSION + '] DIAGNOSTIC (auto-dumped on init — copy this back to me):', 'color:#c1f148;font-weight:bold;font-size:13px');
      console.log(JSON.stringify(report, null, 2));
      return report;
    } catch (err) {
      console.log('%c[VoidIn] diagnostic dump failed: ' + (err && err.message || err), 'color:#ef4444');
      return null;
    }
  }

  /**
   * Last-resort strategy: pick the largest direct child of the main column by
   * descendant count, with a sanity check that it has many `[role="article"]`
   * or `article` descendants.
   *
   * Modern LinkedIn has main with ONE direct child, and the actual feed is 2-3
   * levels deeper. We keep diving while the only child looks like a layout
   * container (contains 2+ asides, suggesting left/feed/right rail layout).
   */
  function findLargestChildOfMain(mainColumn) {
    try {
      let children = Array.from(mainColumn.children).filter(
        (c) => c instanceof HTMLElement
      );
      if (children.length === 0) return null;

      let divedDeeper = false;
      let depth = 0;

      // Keep diving while we have exactly 1 child AND it looks like a layout
      // container (has 2+ asides, suggesting a left/feed/right rail layout).
      // Cap at 5 levels to prevent infinite loops.
      while (children.length === 1 && depth < 5) {
        const onlyChild = children[0];
        let asideCount = 0;
        try { asideCount = onlyChild.querySelectorAll('aside').length; } catch (_) {}
        if (asideCount >= 2) {
          const grandChildren = Array.from(onlyChild.children).filter(
            (c) => c instanceof HTMLElement
          );
          if (grandChildren.length > 0) {
            children = grandChildren;
            divedDeeper = true;
            depth++;
            continue;
          }
        }
        // Single child without layout signature — stop diving.
        break;
      }

      // Score each candidate. Higher = more likely the feed.
      // Skip <aside> elements — they are sidebars, not the feed.
      const scored = children.map((c, idx) => {
        let articleCount = 0;
        let urnCount = 0;
        let asideCount = 0;
        try { articleCount = c.querySelectorAll('[role="article"]').length; } catch (_) {}
        try { urnCount = c.querySelectorAll('[data-urn]').length; } catch (_) {}
        try { asideCount = c.querySelectorAll('aside').length; } catch (_) {}
        const desc = c.querySelectorAll('*').length;
        // Penalize elements that contain asides (likely a layout wrapper, not the feed itself).
        const asidePenalty = asideCount >= 1 ? -1000 * asideCount : 0;
        // Penalize the element if it IS an aside.
        const isAside = c.tagName === 'ASIDE' ? -10000 : 0;
        // Boost: prefer <section> elements (modern LinkedIn wraps the feed in a <section>).
        const isSection = c.tagName === 'SECTION' ? 5000 : 0;
        return {
          idx,
          element: c,
          desc,
          articleCount,
          urnCount,
          asideCount,
          isAside: c.tagName === 'ASIDE',
          isSection: c.tagName === 'SECTION',
          score: desc + (articleCount * 50) + (urnCount * 30) + asidePenalty + isAside + isSection
        };
      });

      scored.sort((a, b) => b.score - a.score);
      const winner = scored[0];
      if (winner && winner.score > 0) {
        log('feed_root_largest_child', {
          strategy: 'largest-child',
          divedDeeper,
          depth,
          score: winner.score,
          articleCount: winner.articleCount,
          urnCount: winner.urnCount,
          asideCount: winner.asideCount,
          isAside: winner.isAside,
          isSection: winner.isSection,
          desc: winner.desc,
          totalChildren: children.length
        });
        return winner.element;
      }
      return null;
    } catch (err) {
      log('error', { phase: 'largest_child', message: String(err && err.message || err) });
      return null;
    }
  }

  /**
   * Walk up the DOM looking for the direct child of the main column that contains
   * a feed marker. We deliberately do NOT rely on any single obfuscated class.
   */
  function findFeedRoot() {
    const mainColumn = findMainColumn();
    if (!mainColumn) {
      // Nuclear fallback: skip main column detection entirely. Find every feed marker
      // in the document, walk up a few ancestors, hide the closest non-trivial container.
      return nuclearFindFeedRoot();
    }

    try {
      // Strategy 1: walk up from a known feed marker to the direct child of the main column.
      for (let i = 0; i < FEED_MARKERS.length; i++) {
        const marker = FEED_MARKERS[i];
        let candidate;
        try { candidate = document.querySelector(marker); } catch (_) { continue; }
        if (!candidate) continue;

        let walker = candidate;
        while (walker && walker.parentElement) {
          if (walker.parentElement === mainColumn) {
            log('feed_root_found', { strategy: 'walk-up', marker, depth: 'walked' });
            return walker;
          }
          walker = walker.parentElement;
        }
      }

      // Strategy 2: scan every direct child of the main column for nested feed markers.
      const children = Array.from(mainColumn.children).filter(
        (c) => c instanceof HTMLElement
      );
      for (let ci = 0; ci < children.length; ci++) {
        const child = children[ci];
        for (let mi = 0; mi < FEED_MARKERS.length; mi++) {
          const marker = FEED_MARKERS[mi];
          let hit = false;
          try { hit = !!child.querySelector(marker); } catch (_) { continue; }
          if (hit) {
            log('feed_root_found', {
              strategy: 'scan-child',
              marker,
              childIndex: ci,
              childClass: (child.className || '').toString().slice(0, 80)
            });
            return child;
          }
        }
      }

      // Strategy 3: hide the FIRST direct child of the main column if it looks feed-shaped
      // (large vertical list of similar items). This catches the case where LinkedIn
      // introduces a brand-new class name for the feed wrapper itself.
      if (children.length > 0) {
        const first = children[0];
        const tallList = first.querySelectorAll('article, [role="article"], [data-urn]');
        if (tallList.length >= 2) {
          log('feed_root_found', {
            strategy: 'first-child-heuristic',
            childClass: (first.className || '').toString().slice(0, 80),
            tallListCount: tallList.length
          });
          return first;
        }
      }

      // Strategy 4: largest-child heuristic. Pick the child of main with the most
      // descendants AND the most [role="article"] or [data-urn] descendants. Works
      // even if every class name is obfuscated and no specific marker matches.
      const largest = findLargestChildOfMain(mainColumn);
      if (largest) {
        log('feed_root_found', {
          strategy: 'largest-child-of-main',
          childClass: (largest.className || '').toString().slice(0, 80)
        });
        return largest;
      }

      log('feed_root_not_found');
      return null;
    } catch (err) {
      log('error', { phase: 'find_feed_root', message: String(err && err.message || err) });
      return null;
    }
  }

  /**
   * Apply the hide class + inline `display: none !important` to the detected root.
   * Returns true if it actually hid something new, false if already hidden / not found.
   *
   * Triple-guarded: (1) URL must be a feed page, (2) root must exist, (3) root
   * must NOT contain asides. Any of these failing means we don't hide.
   */
  function hideFeed() {
    try {
      // URL guard: don't hide on non-feed pages even if the structure looks right.
      // /mynetwork/, /jobs/, /messaging/ have the same 3-column layout but the
      // middle column is something other than the feed.
      if (!shouldHideOnThisPage()) {
        return false;
      }
      const root = findFeedRoot();
      if (!root) return false;
      if (root.classList.contains(HIDDEN_CLASS)) return false;

      // Hard guard: NEVER hide an element that contains asides (it's a layout
      // container, not the feed itself).
      let asideCount = 0;
      try { asideCount = root.querySelectorAll('aside').length; } catch (_) {}
      if (asideCount >= 1) {
        log('feed_hide_skipped', { reason: 'contains-asides', asideCount, tag: root.tagName });
        return false;
      }

      root.classList.add(HIDDEN_CLASS);
      // Belt-and-suspenders: ensure inline style overrides anything inline-styled by LI.
      root.style.setProperty('display', 'none', 'important');
      log('feed_hidden', {
        tag: root.tagName,
        classList: Array.from(root.classList).slice(0, 5),
        id: root.id || null
      });
      return true;
    } catch (err) {
      log('error', { phase: 'hide_feed', message: String(err && err.message || err) });
      return false;
    }
  }

  /**
   * Remove the hide class + clear inline style on every element we previously tagged.
   */
  function showFeed() {
    try {
      const tagged = document.querySelectorAll('.' + HIDDEN_CLASS);
      if (!tagged.length) {
        log('feed_show_noop');
        return;
      }
      tagged.forEach((el) => {
        try {
          el.classList.remove(HIDDEN_CLASS);
          el.style.removeProperty('display');
        } catch (_) { /* ignore individual element errors */ }
      });
      log('feed_shown', { count: tagged.length });
    } catch (err) {
      log('error', { phase: 'show_feed', message: String(err && err.message || err) });
    }
  }

  /**
   * Recovery: un-hide every element we tagged. Used on init to undo any
   * incorrect hide from a previous version of the extension. Also called
   * defensively if hideFeed fails partway through.
   */
  function unHideAll() {
    try {
      const tagged = document.querySelectorAll('.' + HIDDEN_CLASS);
      if (!tagged.length) return 0;
      tagged.forEach((el) => {
        try {
          el.classList.remove(HIDDEN_CLASS);
          el.style.removeProperty('display');
        } catch (_) { /* ignore */ }
      });
      log('unhide_all', { count: tagged.length });
      return tagged.length;
    } catch (err) {
      log('error', { phase: 'unhide_all', message: String(err && err.message || err) });
      return 0;
    }
  }

  // ---------------------------------------------------------------------------
  // MutationObserver — throttled, defensive
  // ---------------------------------------------------------------------------

  function ensureObserver() {
    if (observer) return;
    if (!document.body) {
      // Body not ready yet — try again next tick.
      return;
    }

    observer = new MutationObserver(() => {
      if (!enabled) return;
      if (observerTimer) return; // throttle
      observerTimer = setTimeout(() => {
        observerTimer = null;
        if (enabled) hideFeed();
      }, OBSERVER_THROTTLE_MS);
    });

    try {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'data-view-name']
      });
      observedBody = document.body;
      log('observer_started');
    } catch (err) {
      log('error', { phase: 'observer_observe', message: String(err && err.message || err) });
    }
  }

  function stopObserver() {
    if (!observer) return;
    try {
      observer.disconnect();
    } catch (_) { /* noop */ }
    observer = null;
    observedBody = null;
    if (observerTimer) {
      clearTimeout(observerTimer);
      observerTimer = null;
    }
    log('observer_stopped');
  }

  function reattachObserverIfNeeded() {
    if (!enabled) return;
    if (observedBody && observedBody !== document.body) {
      log('observer_reattaching');
      stopObserver();
      ensureObserver();
    }
  }

  // ---------------------------------------------------------------------------
  // State application
  // ---------------------------------------------------------------------------

  function applyState() {
    if (enabled) {
      if (shouldHideOnThisPage()) {
        hideFeed();
        ensureObserver();
      } else {
        // Not a feed page — make sure nothing is hidden, then don't start the
        // observer (it would do nothing useful and might misfire on layout shifts).
        showFeed();
        stopObserver();
        log('feed_not_applicable', { url: location.href, path: location.pathname });
      }
    } else {
      stopObserver();
      showFeed();
    }
  }

  // ---------------------------------------------------------------------------
  // Storage binding — survives chrome.storage.sync OR localStorage fallback
  // ---------------------------------------------------------------------------

  function readEnabledFromStorage() {
    return new Promise((resolve) => {
      try {
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync && chrome.storage.sync.get) {
          chrome.storage.sync.get([STORAGE_KEY, DEBUG_KEY], (result) => {
            if (chrome.runtime && chrome.runtime.lastError) {
              log('storage_read_error', { message: chrome.runtime.lastError.message });
              resolve(fallbackRead());
              return;
            }
            resolve({
              enabled: result && result[STORAGE_KEY] !== false,
              debug: !!(result && result[DEBUG_KEY])
            });
          });
          return;
        }
      } catch (err) {
        log('storage_api_missing', { message: String(err && err.message || err) });
      }
      resolve(fallbackRead());
    });
  }

  function fallbackRead() {
    try {
      const e = window.localStorage.getItem(STORAGE_KEY);
      const d = window.localStorage.getItem(DEBUG_KEY);
      return {
        enabled: e == null ? true : e === 'true',
        debug: d === 'true'
      };
    } catch (_) {
      return { enabled: true, debug: false };
    }
  }

  function onStorageChanged(changes, namespace) {
    let relevant = false;
    try {
      if (changes && changes[STORAGE_KEY]) {
        enabled = changes[STORAGE_KEY].newValue !== false;
        relevant = true;
      }
      if (changes && changes[DEBUG_KEY]) {
        debugMode = !!(changes[DEBUG_KEY].newValue);
        relevant = true;
      }
    } catch (err) {
      log('storage_change_parse_error', { message: String(err && err.message || err) });
    }
    if (!relevant) return;
    log('state_changed', { enabled, debug: debugMode, namespace });
    applyState();
    setTimeout(dumpDiagnosticToConsole, 800);
  }

  // ---------------------------------------------------------------------------
  // Debug helper — call `__voidin()` in the DevTools console to print a diagnostic
  // dump of the DOM, the matched main column, and the would-be-hidden feed root.
  // ---------------------------------------------------------------------------

  function installDebugHelper() {
    try {
      if (window[DEBUG_FLAG]) return; // already installed
      window[DEBUG_FLAG] = function voidinDebug() {
        const main = findMainColumn();
        const root = findFeedRoot();

        // For each main selector, report which ones match.
        const mainSelectorResults = MAIN_COLUMN_SELECTORS.map((sel) => {
          try {
            const el = document.querySelector(sel);
            return { sel, hit: !!el, tag: el && el.tagName, className: el ? (el.className || '').toString().slice(0, 80) : null };
          } catch (e) {
            return { sel, hit: false, error: e.message };
          }
        });

        // For each feed marker, count matches in the document.
        const feedMarkerResults = FEED_MARKERS.map((sel) => {
          try {
            const els = document.querySelectorAll(sel);
            return { sel, count: els.length };
          } catch (e) {
            return { sel, count: 0, error: e.message };
          }
        });

        const report = {
          version: VERSION,
          url: location.href,
          mainColumn: main ? {
            tag: main.tagName,
            className: (main.className || '').toString().slice(0, 200),
            childCount: main.children.length,
            children: Array.from(main.children).slice(0, 10).map((c) => ({
              tag: c.tagName,
              className: (c.className || '').toString().slice(0, 100)
            }))
          } : null,
          feedRoot: root ? {
            tag: root.tagName,
            className: (root.className || '').toString().slice(0, 200)
          } : null,
          hiddenCount: document.querySelectorAll('.' + HIDDEN_CLASS).length,
          mainSelectorResults,
          feedMarkerResults
        };

        console.log('%c[VoidIn] DEBUG REPORT (v' + VERSION + ')', 'color:#c1f148;font-weight:bold;font-size:14px');
        console.log(JSON.stringify(report, null, 2));
        console.log('%cCopy the JSON above and paste it back to me.', 'color:#c1f148;font-style:italic');
        return report;
      };
      console.log('%c[VoidIn v' + VERSION + '] debug helper installed — call __voidin() to inspect the DOM', 'color:#c1f148;font-weight:bold');
    } catch (_) { /* noop */ }
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  function init() {
    readEnabledFromStorage().then((state) => {
      enabled = state.enabled !== false;
      debugMode = !!state.debug;
      log('initialized', { version: VERSION, enabled, debug: debugMode, url: location.href });
      // Recovery: undo any incorrect hide from a previous extension version.
      unHideAll();
      applyState();
      installDebugHelper();
      // Auto-dump diagnostic to console. Content scripts run in an isolated world, so
      // functions defined here are NOT callable from the page's DevTools console —
      // but console.log output IS visible. This way the user can copy the diagnostic
      // JSON without needing to invoke anything.
      dumpDiagnosticToConsole();
    });

    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
        chrome.storage.onChanged.addListener(onStorageChanged);
      }
    } catch (err) {
      log('storage_listener_failed', { message: String(err && err.message || err) });
    }

    // SPA route changes (LinkedIn is a single-page app). Reattach the observer if `document.body`
    // gets replaced entirely by the router.
    document.addEventListener('readystatechange', () => {
      reattachObserverIfNeeded();
      if (enabled) hideFeed();
    });

    window.addEventListener('popstate', () => {
      if (!enabled) return;
      // Always re-evaluate after SPA navigation. The URL may have changed to/from
      // a feed page. If not on a feed page, showFeed() un-hides anything the
      // previous page may have left tagged.
      setTimeout(() => {
        if (shouldHideOnThisPage()) {
          hideFeed();
          ensureObserver();
        } else {
          showFeed();
          stopObserver();
        }
      }, 50);
    });

    // Re-dump diagnostic after LinkedIn's SPA has had a moment to render.
    setTimeout(dumpDiagnosticToConsole, 1500);
    setTimeout(dumpDiagnosticToConsole, 4000);
  }

  // Run as early as possible. content.css already takes care of the first paint via `:has()`;
  // this script handles dynamic updates and state toggles.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();