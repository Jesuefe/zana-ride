(function () {
  'use strict';
  var API = 'https://zana.ajumalink.com/api/v1/shield';
  var $ = function (id) { return document.getElementById(id); };
  var N = window.ShieldNative;
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  var token = store.get('zs_token');
  var filter = 'all', events = [], seen = {}, streamAbort = null, pollTimer = null, lastAt = 0, hiddenAt = 0, streamOk = false;

  function show(id) { ['lock', 'pair', 'main'].forEach(function (s) { $(s).classList.toggle('hidden', s !== id); }); }
  function api(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}, opts.headers || {});
    return fetch(API + path, opts).then(function (r) {
      if (r.status === 401) { var e = new Error('unauthorized'); e.code = 401; throw e; }
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (b) { var e = new Error(b.message || ('Error ' + r.status)); e.code = r.status; throw e; });
      return r.json();
    });
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function ago(t) {
    var s = Math.max(0, (Date.now() - new Date(t).getTime()) / 1000);
    if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' h ago'; return Math.floor(s / 86400) + ' d ago';
  }
  var NAMES = {
    FIELD_ATTACK: 'Malicious input blocked', FIELD_PHISHING: 'Phishing link blocked', FIELD_FILE: 'Disguised file blocked',
    AUTO_BLOCK: 'Attacker blocked', AUTH_FAIL: 'Failed sign-in', RATE_LIMITED: 'Too many requests', SOURCE_DOWN: 'System not responding',
    SOURCE_RECOVERED: 'System recovered', SHIELD_PAIRED: 'Phone connected', ADMIN_BLOCK: 'Address blocked by admin', ADMIN_UNBLOCK: 'Address unblocked'
  };
  function nice(t) { return NAMES[t] || String(t || 'Event').toLowerCase().replace(/_/g, ' ').replace(/^./, function (c) { return c.toUpperCase(); }); }

  // ── dashboard ──
  function renderStatus(s) {
    var h = $('hero'); h.className = 'hero ' + s.level.toLowerCase();
    var down = (s.sources || []).filter(function (x) { return !x.ok; });
    if (s.level === 'GREEN') { $('heroIcon').textContent = '✓'; $('heroTitle').textContent = 'All clear'; $('heroSub').textContent = 'Zana is protected. Nothing urgent in the last hour.'; }
    else if (s.level === 'AMBER') { $('heroIcon').textContent = '!'; $('heroTitle').textContent = 'Attacks were stopped'; $('heroSub').textContent = s.high1h + ' urgent event' + (s.high1h === 1 ? '' : 's') + ' in the last hour, all handled.'; }
    else { $('heroIcon').textContent = '!!'; $('heroTitle').textContent = down.length ? 'A system is not responding' : 'Under heavy attack'; $('heroSub').textContent = down.length ? down.map(function (x) { return x.source; }).join(', ') + ' stopped reporting.' : s.high1h + ' urgent events in the last hour.'; }
    $('sHigh').textContent = s.last24h.high; $('sWarn').textContent = s.last24h.warn; $('sBlocked').textContent = s.blockedNow;
    $('sources').innerHTML = (s.sources && s.sources.length ? s.sources : [{ source: 'API', ok: true, detail: 'Zana server' }]).map(function (x) {
      return '<div class="card"><div><b>' + esc(x.source) + '</b><small>' + esc(x.detail || (x.ok ? 'Healthy' : 'No signal')) + (x.updatedAt ? ' · ' + ago(x.updatedAt) : '') + '</small></div><span class="pill ' + (x.ok ? 'ok' : 'bad') + '">' + (x.ok ? 'OK' : 'DOWN') + '</span></div>';
    }).join('');
    $('prot').innerHTML = (s.protections || []).map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('');
  }
  function renderFeed() {
    var list = events.filter(function (e) { return filter === 'all' || e.severity === filter; });
    $('feed').innerHTML = list.length ? list.slice(0, 80).map(function (e) {
      return '<div class="ev ' + esc(e.severity) + '"><div class="t"><span>' + esc(nice(e.type)) + '</span><span>' + ago(e.createdAt) + '</span></div><div class="d">' +
        esc([e.ip, e.path, e.detail].filter(Boolean).join(' · ')) + '</div></div>';
    }).join('') : '<p class="empty">Nothing here. That is good news.</p>';
  }
  function addEvent(e) {
    if (!e || !e.id || seen[e.id]) return; seen[e.id] = 1; events.unshift(e);
    events.sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });
    if (events.length > 300) events.length = 300;
    renderFeed();
    if (e.severity === 'HIGH') refreshStatus();
  }
  function setLive(on, txt) { var l = $('live'); l.className = 'live' + (on ? '' : ' off'); l.querySelector('span').textContent = txt; }
  function refreshStatus() { return api('/status').then(renderStatus).catch(onAuthErr); }
  function loadEvents() {
    return api('/events?limit=120').then(function (list) { list.forEach(function (e) { if (!seen[e.id]) { seen[e.id] = 1; events.push(e); } }); events.sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); }); renderFeed(); }).catch(onAuthErr);
  }
  function onAuthErr(e) { if (e && e.code === 401) { store.del('zs_token'); token = null; stop(); show('pair'); $('pairErr').textContent = 'This phone was disconnected. Enter a new code.'; } }

  // ── live: streaming first, quick polling as backup ──
  function startStream() {
    if (!window.AbortController || !window.ReadableStream) return;
    streamAbort = new AbortController();
    fetch(API + '/stream', { headers: { Authorization: 'Bearer ' + token }, signal: streamAbort.signal }).then(function (r) {
      if (!r.ok || !r.body) throw new Error('stream');
      streamOk = true; setLive(true, 'live');
      var reader = r.body.getReader(), dec = new TextDecoder(), buf = '';
      function pump() {
        return reader.read().then(function (x) {
          if (x.done) throw new Error('closed');
          buf += dec.decode(x.value, { stream: true });
          var parts = buf.split('\n\n'); buf = parts.pop();
          parts.forEach(function (p) { if (p.indexOf('data: ') === 0) { try { addEvent(JSON.parse(p.slice(6))); } catch (e) {} } });
          return pump();
        });
      }
      return pump();
    }).catch(function () { streamOk = false; setLive(false, 'reconnecting'); if (token) setTimeout(function () { if (token && !streamOk) startStream(); }, 3000); });
  }
  function poll() {
    api('/events?limit=40').then(function (list) { list.forEach(addEvent); if (!streamOk) setLive(true, 'live'); }).catch(function (e) { onAuthErr(e); if (!e || e.code !== 401) setLive(false, 'offline'); });
    refreshStatus();
  }
  function start() {
    show('main'); stop(); events = []; seen = {};
    $('lockToggle').textContent = store.get('zs_lock') === '1' ? 'Turn off fingerprint lock' : 'Turn on fingerprint lock';
    $('lockToggle').style.display = N && N.canLock && N.canLock() ? '' : 'none';
    refreshStatus(); loadEvents(); startStream();
    pollTimer = setInterval(poll, 6000);
    registerPush(); setInterval(registerPush, 60000);
  }
  function stop() { if (streamAbort) { try { streamAbort.abort(); } catch (e) {} streamAbort = null; } if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } streamOk = false; }

  // ── push address ──
  var sentToken = '';
  function registerPush() {
    if (!token || !N || !N.fcmToken) return;
    var t = N.fcmToken();
    if (t && t !== sentToken) api('/device/fcm', { method: 'PUT', body: JSON.stringify({ fcmToken: t }) }).then(function () { sentToken = t; }).catch(onAuthErr);
  }

  // ── pairing ──
  function fmt(v) { v = v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12); return v.replace(/(.{4})(?=.)/g, '$1-'); }
  $('code').addEventListener('input', function () { this.value = fmt(this.value); });
  $('pairBtn').addEventListener('click', function () {
    var code = $('code').value.replace(/-/g, '');
    if (code.length < 12) { $('pairErr').textContent = 'Enter the full 12-character code.'; return; }
    $('pairBtn').disabled = true; $('pairErr').textContent = '';
    var t = N && N.fcmToken ? N.fcmToken() : '';
    api('/pair', { method: 'POST', body: JSON.stringify({ code: code, fcmToken: t || undefined }) }).then(function (r) {
      token = r.accessToken; store.set('zs_token', token); sentToken = t || ''; start();
    }).catch(function (e) { $('pairErr').textContent = e.code === 429 ? 'Too many tries. Wait a minute.' : 'That code is not valid or has expired.'; }).then(function () { $('pairBtn').disabled = false; });
  });
  $('unpair').addEventListener('click', function () {
    if (!confirm('Disconnect this phone from Zana Shield?')) return;
    store.del('zs_token'); store.del('zs_lock'); token = null; stop(); show('pair');
  });
  $('lockToggle').addEventListener('click', function () {
    if (store.get('zs_lock') === '1') { store.del('zs_lock'); } else { store.set('zs_lock', '1'); }
    $('lockToggle').textContent = store.get('zs_lock') === '1' ? 'Turn off fingerprint lock' : 'Turn on fingerprint lock';
  });
  Array.prototype.forEach.call(document.querySelectorAll('.filters button'), function (b) {
    b.addEventListener('click', function () { filter = b.getAttribute('data-f'); Array.prototype.forEach.call(document.querySelectorAll('.filters button'), function (x) { x.classList.toggle('on', x === b); }); renderFeed(); });
  });

  // ── fingerprint lock ──
  function needsLock() { return !!token && store.get('zs_lock') === '1' && N && N.unlock; }
  function lockNow() { show('lock'); stop(); N.unlock(); }
  window.onShieldUnlock = function (ok) { if (ok) start(); else if (token) show('lock'); };
  $('unlockBtn').addEventListener('click', function () { N.unlock(); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (!token) return;
    if (needsLock() && Date.now() - hiddenAt > 30000) lockNow(); else if (!$('main').classList.contains('hidden')) { poll(); if (!streamOk) startStream(); }
  });

  // ── boot ──
  if (!token) show('pair'); else if (needsLock()) lockNow(); else start();
})();
