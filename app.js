(function () {
  "use strict";

  var API = "https://api.github.com/repos/syu-sk/vault-app-data/contents/";
  var TOKEN_KEY = "vaultapp.token";
  var META_KEY = "vaultapp.meta";
  var DATA_CACHE = "vaultapp-data-v1";
  var DATA_URL = "./__saved/dashboard.html";

  var statusEl = document.getElementById("status");
  var viewEl = document.getElementById("view");
  var setupEl = document.getElementById("setup");
  var keyInput = document.getElementById("key-input");
  var setupMsg = document.getElementById("setup-msg");
  var currentBlobUrl = null;
  var busy = false;

  function getItem(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function setItem(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function removeItem(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }

  function savedMeta() {
    try { return JSON.parse(getItem(META_KEY) || "null"); } catch (e) { return null; }
  }

  function ago(iso) {
    var mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (isNaN(mins)) return "unknown time";
    if (mins < 1) return "just now";
    if (mins < 60) return mins + " min ago";
    var hours = Math.round(mins / 60);
    if (hours < 48) return hours + " h ago";
    return Math.round(hours / 24) + " days ago";
  }

  function setStatus(note) {
    var meta = savedMeta();
    var base = meta ? "Snapshot built " + ago(meta.built_at) : "No snapshot saved yet";
    statusEl.textContent = note ? base + " · " + note : base;
  }

  function showSetup(message) {
    setupMsg.textContent = message || "";
    keyInput.value = "";
    setupEl.hidden = false;
    viewEl.hidden = true;
  }

  function hideSetup() {
    setupEl.hidden = true;
    viewEl.hidden = !currentBlobUrl;
  }

  function display(htmlText) {
    var url = URL.createObjectURL(new Blob([htmlText], { type: "text/html" }));
    viewEl.src = url;
    if (currentBlobUrl) URL.revokeObjectURL(currentBlobUrl);
    currentBlobUrl = url;
    if (setupEl.hidden) viewEl.hidden = false;
  }

  function loadSaved() {
    if (!("caches" in window)) return Promise.resolve(false);
    return caches.open(DATA_CACHE).then(function (c) { return c.match(DATA_URL); }).then(function (hit) {
      if (!hit) return false;
      return hit.text().then(function (t) { display(t); return true; });
    }).catch(function () { return false; });
  }

  function saveCopy(htmlText) {
    if (!("caches" in window)) return Promise.resolve();
    return caches.open(DATA_CACHE).then(function (c) {
      return c.put(DATA_URL, new Response(htmlText, { headers: { "Content-Type": "text/html; charset=utf-8" } }));
    }).catch(function () { /* keep going: the copy is still on screen */ });
  }

  function ghGet(path) {
    return fetch(API + path, {
      cache: "no-store",
      headers: { "Accept": "application/vnd.github.raw+json", "Authorization": "Bearer " + getItem(TOKEN_KEY) }
    });
  }

  function sha256Hex(buffer) {
    return crypto.subtle.digest("SHA-256", buffer).then(function (d) {
      return Array.prototype.map.call(new Uint8Array(d), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
    });
  }

  // Returns a promise that never rejects. hadCopy: whether a saved copy is already on screen.
  function check(hadCopy) {
    if (busy) return Promise.resolve();
    if (!getItem(TOKEN_KEY)) { showSetup(""); return Promise.resolve(); }
    busy = true;
    setStatus("checking…");
    return ghGet("meta.json").then(function (r) {
      if (r.status === 401 || r.status === 403 || r.status === 404) {
        setStatus("access key rejected (" + r.status + "). Tap Key.");
        return null;
      }
      if (!r.ok) { setStatus("GitHub error " + r.status); return null; }
      return r.json();
    }).then(function (meta) {
      if (!meta) return;
      var old = savedMeta();
      if (hadCopy && old && old.sha256 === meta.sha256) { setStatus("up to date"); return; }
      setStatus("downloading…");
      return ghGet("dashboard.html").then(function (r) {
        if (!r.ok) { setStatus("download failed (" + r.status + ")"); return; }
        return r.arrayBuffer().then(function (buf) {
          return sha256Hex(buf).then(function (hex) {
            if (hex !== meta.sha256) { setStatus("download incomplete, kept previous copy"); return; }
            var text = new TextDecoder("utf-8").decode(buf);
            setItem(META_KEY, JSON.stringify(meta));
            display(text);
            return saveCopy(text).then(function () { setStatus("up to date"); });
          });
        });
      });
    }).catch(function () {
      setStatus(navigator.onLine === false ? "offline" : "could not reach GitHub");
    }).then(function () { busy = false; });
  }

  document.getElementById("refresh-btn").addEventListener("click", function () { check(!!currentBlobUrl); });
  document.getElementById("key-btn").addEventListener("click", function () { showSetup(""); });
  document.getElementById("key-cancel").addEventListener("click", hideSetup);
  document.getElementById("key-save").addEventListener("click", function () {
    var v = keyInput.value.trim();
    if (!v) { setupMsg.textContent = "Paste the key first."; return; }
    setItem(TOKEN_KEY, v);
    hideSetup();
    check(!!currentBlobUrl);
  });
  document.getElementById("key-forget").addEventListener("click", function () {
    removeItem(TOKEN_KEY);
    removeItem(META_KEY);
    if ("caches" in window) caches.delete(DATA_CACHE);
    if (currentBlobUrl) { URL.revokeObjectURL(currentBlobUrl); currentBlobUrl = null; }
    viewEl.removeAttribute("src");
    setStatus("");
    showSetup("Key and saved copy removed from this device.");
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(function () { /* app still works online */ });
  }

  setStatus("");
  loadSaved().then(function (had) {
    setStatus("");
    return check(had);
  });
})();
