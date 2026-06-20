/*
 * VoidIn — popup.js
 * Vanilla JS for the popup UI. Strict mode, IIFE-scoped, no globals.
 */
(function voidInPopup() {
  'use strict';

  const STORAGE_KEY = 'voidin_enabled';
  const DEBUG_KEY = 'voidin_debug';

  const LABELS = {
    on: {
      button: 'Return to Chaos',
      sub: 'Feed is hidden.',
      hint: 'LinkedIn is now silent. Sidebars, messaging, and jobs stay intact.'
    },
    off: {
      button: 'Enter the Void',
      sub: 'Feed is visible.',
      hint: 'The feed will be hidden the moment it appears. No flicker.'
    }
  };

  // ---------------------------------------------------------------------------
  // Storage helpers — chrome.storage.sync with localStorage fallback.
  // ---------------------------------------------------------------------------

  function readState() {
    return new Promise((resolve) => {
      try {
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
          chrome.storage.sync.get([STORAGE_KEY, DEBUG_KEY], (result) => {
            if (chrome.runtime && chrome.runtime.lastError) {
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
      } catch (_) { /* fallthrough */ }
      resolve(fallbackRead());
    });
  }

  function writeState(patch) {
    return new Promise((resolve) => {
      try {
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
          chrome.storage.sync.set(patch, () => {
            if (chrome.runtime && chrome.runtime.lastError) {
              fallbackWrite(patch);
            }
            resolve();
          });
          return;
        }
      } catch (_) { /* fallthrough */ }
      fallbackWrite(patch);
      resolve();
    });
  }

  function fallbackRead() {
    try {
      return {
        enabled: localStorage.getItem(STORAGE_KEY) !== 'false',
        debug: localStorage.getItem(DEBUG_KEY) === 'true'
      };
    } catch (_) {
      return { enabled: true, debug: false };
    }
  }

  function fallbackWrite(patch) {
    try {
      if (patch[STORAGE_KEY] !== undefined) {
        localStorage.setItem(STORAGE_KEY, String(patch[STORAGE_KEY]));
      }
      if (patch[DEBUG_KEY] !== undefined) {
        localStorage.setItem(DEBUG_KEY, String(patch[DEBUG_KEY]));
      }
    } catch (_) { /* ignore */ }
  }

  // ---------------------------------------------------------------------------
  // DOM rendering
  // ---------------------------------------------------------------------------

  function applyToUI(state) {
    const toggle = document.getElementById('v-toggle');
    const label = document.getElementById('v-toggle-label');
    const sub = document.getElementById('v-sub');
    const hint = document.getElementById('v-hint');
    const debug = document.getElementById('v-debug');
    if (!toggle || !label || !sub || !hint || !debug) return;

    const text = state.enabled ? LABELS.on : LABELS.off;
    toggle.setAttribute('aria-checked', String(state.enabled));
    label.textContent = text.button;
    sub.textContent = text.sub;
    hint.textContent = text.hint;
    debug.checked = !!state.debug;
  }

  // ---------------------------------------------------------------------------
  // Wire-up
  // ---------------------------------------------------------------------------

  async function init() {
    try {
      const state = await readState();
      applyToUI(state);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[VoidIn] popup init failed', err);
      applyToUI({ enabled: true, debug: false });
    }

    const toggle = document.getElementById('v-toggle');
    const debug = document.getElementById('v-debug');
    if (!toggle || !debug) return;

    toggle.addEventListener('click', async () => {
      const next = toggle.getAttribute('aria-checked') !== 'true';
      try {
        await writeState({ [STORAGE_KEY]: next });
        applyToUI({ enabled: next, debug: debug.checked });
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn('[VoidIn] toggle persist failed', err);
      }
    });

    debug.addEventListener('change', async () => {
      try {
        await writeState({ [DEBUG_KEY]: !!debug.checked });
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn('[VoidIn] debug persist failed', err);
      }
    });

    // React to changes from other popup instances / content scripts.
    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
        chrome.storage.onChanged.addListener((changes, _ns) => {
          let enabled = undefined;
          let debugOn = undefined;
          if (changes && changes[STORAGE_KEY]) enabled = changes[STORAGE_KEY].newValue !== false;
          if (changes && changes[DEBUG_KEY]) debugOn = !!changes[DEBUG_KEY].newValue;
          if (enabled === undefined && debugOn === undefined) return;
          applyToUI({
            enabled: enabled === undefined ? (toggle.getAttribute('aria-checked') === 'true') : enabled,
            debug: debugOn === undefined ? debug.checked : debugOn
          });
        });
      }
    } catch (_) { /* ignore */ }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();