/**
 * Preview setup — loaded inside every live preview (playground/engine.js and
 * playground/editor.js), before the visitor's code.
 *
 * Previews are sandboxed without allow-same-origin, so they run in their own
 * origin. This file gives them what that origin lacks. It never runs in the
 * page around them.
 */
(function() {
  'use strict';

  // Storage is not available in the preview's own origin: use one that
  // lasts as long as the preview
  function memoryStorage() {
    var items = new Map();
    var api = {
      getItem: function(k) { k = String(k); return items.has(k) ? items.get(k) : null; },
      setItem: function(k, v) { items.set(String(k), String(v)); },
      removeItem: function(k) { items.delete(String(k)); },
      clear: function() { items.clear(); },
      key: function(i) { var keys = Array.from(items.keys()); return i < keys.length ? keys[i] : null; }
    };
    return new Proxy(api, {
      get: function(t, k) {
        if (k === 'length') return items.size;
        if (k in t) return t[k];
        return items.has(k) ? items.get(k) : undefined;
      },
      set: function(t, k, v) { items.set(String(k), String(v)); return true; },
      has: function(t, k) { return k === 'length' || k in t || items.has(k); },
      deleteProperty: function(t, k) { items.delete(k); return true; },
      ownKeys: function() { return Array.from(items.keys()); },
      getOwnPropertyDescriptor: function(t, k) {
        return items.has(k) ? { value: items.get(k), writable: true, enumerable: true, configurable: true } : undefined;
      }
    });
  }
  ['localStorage', 'sessionStorage'].forEach(function(name) {
    try { if (window[name]) return; } catch(e) {}
    Object.defineProperty(window, name, { value: memoryStorage(), configurable: true });
  });

  // Links resolve against the site, so a "#id" link would leave the preview
  window.addEventListener('click', function(e) {
    var link = !e.defaultPrevented && e.target.closest && e.target.closest('a[href^="#"]');
    if (!link) return;
    e.preventDefault();
    var target = document.getElementById(link.getAttribute('href').slice(1));
    if (target) target.scrollIntoView();
  });
})();
