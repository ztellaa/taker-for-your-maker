// The Attempt window (stays open while you work) and the daily goal fireworks.
window.Attempt = (function() {
  var CRM = window.CRM, C = window.CrmConfig, U = window.Utils, esc = U.esc, state = window.AppState;
  var target = null, box, audio = null;

  function openHousehold(h) {
    var a = CRM.advice(h), m = CRM.missing(h), ps = CRM.people(h), n = CRM.counts(h), last = CRM.notesOf(h)[0];
    target = {h: h.id};
    var lines = ps.map(function(p) {
      return '<div><b>' + esc((p.first + ' ' + p.last).trim() || CRM.displayName(h)) + '</b> ' + [p.cell, p.phone].filter(Boolean).map(function(x) { return U.phoneLink(x); }).join(' · ') + ' ' + U.emailLink(p.email) + (/^https?:\/\//i.test(p.linkedin || '') ? ' <a href="' + esc(p.linkedin) + '" target="_blank" rel="noopener">LinkedIn</a>' : '') + '</div>';
    }).join('');
    var miss = m.map(function(x) { return '<input data-miss="' + x + '" placeholder="' + ({phone: 'Phone number', email: 'Email', AUM: 'AUM'}[x]) + '">'; }).join('');
    draw(CRM.displayName(h), '<div class="goal">' + esc(a.goal) + '</div>' + lines + '<div class="muted">' + esc(CRM.stageName(CRM.stageKey(h))) + ' · ' + n.since + ' since last successful · ' + n.ever + ' ever</div>' +
      (last ? '<div class="lastnote muted">' + window.CardForms.when(last.at) + ': ' + esc((last.notes || last.title).slice(0, 240)) + '</div>' : '') +
      (miss ? '<label>Missing details</label><div class="miss">' + miss + '</div>' : ''), a.channel, CRM.place(h).character === 'prospect');
  }
  function openClient(c) {
    if(!c) return;
    target = {c: CRM.clientKey(c)};
    draw(c.name, '<div class="goal">Warm-up call</div><div>' + [U.phoneLink(c.phone), U.emailLink(c.email)].filter(Boolean).join(' · ') + '</div><div class="muted">Segment ' + esc(c.segment) + (c.reviewTouch ? ' · last review ' + U.formatDateDisplay(c.reviewTouch) : '') + '</div>', 'phone', false);
  }
  function draw(title, info, channel, prospect) {
    box.innerHTML = '<div class="aw-head"><b>' + esc(title) + '</b><button class="btn small" type="button" data-a="close" aria-label="Close">×</button></div>' + info +
      '<div class="radios">' + C.Channels.map(function(c) { return '<label><input type="radio" name="aw_ch" value="' + c[0] + '"' + (c[0] === channel ? ' checked' : '') + '> ' + c[1] + '</label>'; }).join('') + '</div>' +
      '<textarea id="aw_notes" rows="4" placeholder="Notes"></textarea>' +
      (prospect ? '<label class="check"><input type="checkbox" id="aw_meet"> Reached: add the next meeting</label>' : '') +
      (target.h ? '<button class="btn small" type="button" data-a="gaps">Gaps (' + CRM.gapsOf(CRM.byId(target.h)).length + ')</button>' : '') +
      '<div class="aw-actions"><button class="btn" type="button" data-a="missed">Missed</button><button class="btn success" type="button" data-a="success">Success</button></div>';
    box.hidden = false;
    window.Movable.fit(box);
  }
  function close() { box.hidden = true; target = null; }

  function finish(ok) {
    var channel = box.querySelector('[name=aw_ch]:checked').value, notes = box.querySelector('#aw_notes').value.trim(), meet = box.querySelector('#aw_meet');
    if(target.c) {
      window.UndoManager.capture('attempt', {});
      CRM.push({ck: target.c, result: ok ? 'success' : 'missed', channel: channel, notes: notes, source: 'attempt'});
    } else {
      var h = CRM.byId(target.h);
      if(!h) { close(); return; }
      var got = {}; box.querySelectorAll('[data-miss]').forEach(function(i) { if(i.value.trim()) got[i.dataset.miss] = i.value.trim(); });
      var f = {}; if(got.phone) f['Cell Number'] = got.phone; if(got.email) f['Email'] = got.email; if(got.AUM) f['AUM'] = got.AUM;
      var v = window.Validation.validateNode({template: 'Household', fields: f});
      if(!v.valid) { alert(Object.keys(v.errors).map(function(k) { return v.errors[k]; }).join('\n')); return; }
      window.UndoManager.capture('attempt', {nodeId: h.id});
      if(ok) {
        var x = window.NodeOps.newNode('Note', 'Note', h);
        x.kind = 'contact'; x.channel = channel; x.notes = notes; x.source = 'attempt'; x.title = notes ? notes.split('\n')[0].slice(0, 50) : 'Reached by ' + window.CardForms.chName(channel).toLowerCase();
        h.children.push(x);
        CRM.invalidate();
        Object.assign(h.fields, f);
        CRM.syncNote(x, 'attempt');
      } else {
        CRM.recordMiss(h, {channel: channel, notes: notes, source: 'attempt'});
        Object.assign(h.fields, f); // after the ladder moves, so a new phone number restarts it cleanly
      }
    }
    var id = target.h, wantMeeting = ok && meet && meet.checked;
    close();
    window.Storage.markDirty(); window.Render.renderMindMap(); window.Render.buildList();
    celebrate();
    if(wantMeeting) window.Editor.createAndEdit(CRM.byId(id), 'Meeting');
  }

  // ---------- goals ----------
  function celebrate() {
    var n = CRM.countsToday(), day = CRM.dayRecord(), goals = CRM.cfg().goals, min = CRM.cfg().dailyMin;
    if(min && n >= min && !day.met) {
      day.met = true; window.Storage.markDirty();
      window.TouchTracker.showToast(n + ' attempts. That\'s your goal of ' + min + ' for today.');
    }
    var hit = goals.filter(function(g) { return n >= g && day.goals.indexOf(g) === -1; });
    if(!hit.length) return;
    day.goals = day.goals.concat(hit);
    window.Storage.markDirty();
    var top = hit[hit.length - 1];
    fireworks(goals.indexOf(top) + 1, top);
  }
  function tone(t, f, len, vol, type) {
    var o = audio.createOscillator(), g = audio.createGain();
    o.type = type || 'triangle'; o.frequency.value = f; o.connect(g); g.connect(audio.destination);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.start(t); o.stop(t + len);
  }
  function boom(t, vol) {
    var len = audio.sampleRate * 0.6, b = audio.createBuffer(1, len, audio.sampleRate), d = b.getChannelData(0);
    for(var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    var s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain();
    f.type = 'lowpass'; f.frequency.value = 500; g.gain.value = vol; s.buffer = b; s.connect(f); f.connect(g); g.connect(audio.destination); s.start(t);
  }
  function sound(level) {
    if(CRM.cfg().muted) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      audio.resume();
      var t = audio.currentTime + 0.05, notes = [523, 659, 784, 1047, 1319, 1568].slice(0, 2 + level);
      notes.forEach(function(f, i) { tone(t + i * 0.12, f, 0.5, 0.15); });
      for(var i = 0; i < level * 3; i++) boom(t + 0.3 + i * 0.35, 0.25 + level * 0.08);
      if(level === 4) [523, 659, 784, 1047].forEach(function(f) { tone(t + 1, f, 2.2, 0.1, 'sawtooth'); });
    } catch(e) { console.error('Sound failed', e); }
  }
  function fireworks(level, n) {
    sound(level);
    var c = document.createElement('canvas'), x = c.getContext('2d'), W = c.width = innerWidth, H = c.height = innerHeight;
    c.className = 'fireworks'; document.body.appendChild(c);
    var label = document.createElement('div'); label.className = 'goal-banner level' + level;
    label.textContent = n + ' attempts' + ['', '. Good start!', '. Halfway there!', '. Nearly there!', '. Incredible!'][level];
    document.body.appendChild(label);
    var life = 1800 + level * 1300, start = performance.now(), parts = [], next = 0, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    var gap = 700 / (level * 0.9), size = 30 + level * 25, colors = ['#fedf01', '#ffffff', '#38bdf8', '#34d399', '#f87171', '#a78bfa', '#fbbf24'];
    function burst() {
      var bx = W * (0.12 + Math.random() * 0.76), by = H * (0.12 + Math.random() * 0.45), col = colors[Math.floor(Math.random() * (1 + level * 1.5))];
      for(var i = 0; i < size; i++) { var a = Math.PI * 2 * i / size, v = (2 + level) * (0.4 + Math.random() * 0.8); parts.push({x: bx, y: by, vx: Math.cos(a) * v, vy: Math.sin(a) * v, l: 1, c: level > 2 && i % 3 === 0 ? '#ffffff' : col}); }
    }
    (function frame(now) {
      var t = now - start;
      if(t > life + 1200 || still && t > 2500) { c.remove(); label.remove(); return; }
      x.clearRect(0, 0, W, H);
      if(!still && t < life && t > next) { burst(); if(level === 4) burst(); next = t + gap; }
      parts = parts.filter(function(p) { return p.l > 0; });
      parts.forEach(function(p) { p.x += p.vx; p.y += p.vy; p.vy += 0.05; p.vx *= 0.985; p.l -= 0.014; x.globalAlpha = Math.max(0, p.l); x.fillStyle = p.c; x.beginPath(); x.arc(p.x, p.y, 1.5 + level * 0.5, 0, 7); x.fill(); });
      requestAnimationFrame(frame);
    })(start);
  }

  // One small burst with a soft pop, for a prospect who reaches Discovery
  function pop(px, py) {
    if(!CRM.cfg().muted) try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      audio.resume();
      boom(audio.currentTime + 0.02, 0.22); tone(audio.currentTime + 0.05, 1047, 0.3, 0.07);
    } catch(e) { console.error('Sound failed', e); }
    if(matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var c = document.createElement('canvas'), x = c.getContext('2d'), parts = [], colors = ['#fedf01', '#38bdf8', '#005daa', '#f59e0b'];
    c.width = innerWidth; c.height = innerHeight; c.className = 'fireworks'; document.body.appendChild(c);
    for(var i = 0; i < 46; i++) { var a = Math.PI * 2 * i / 46, v = 2 + Math.random() * 3.5; parts.push({x: px, y: py, vx: Math.cos(a) * v, vy: Math.sin(a) * v, l: 1, c: colors[i % 4]}); }
    (function frame() {
      x.clearRect(0, 0, c.width, c.height);
      parts = parts.filter(function(p) { return p.l > 0; });
      if(!parts.length) { c.remove(); return; }
      parts.forEach(function(p) { p.x += p.vx; p.y += p.vy; p.vy += 0.05; p.vx *= 0.97; p.vy *= 0.98; p.l -= 0.02; x.globalAlpha = Math.max(0, p.l); x.fillStyle = p.c; x.beginPath(); x.arc(p.x, p.y, 2.6, 0, 7); x.fill(); });
      requestAnimationFrame(frame);
    })();
  }

  function init() {
    box = window.DOM.attemptWindow;
    window.Movable(box, '.aw-head');
    box.addEventListener('click', function(e) {
      var a = e.target.dataset && e.target.dataset.a;
      if(a === 'close') close();
      if(a === 'gaps') window.CardForms.openGaps(CRM.byId(target.h)); // what is typed here stays
      if(a === 'missed') finish(false);
      if(a === 'success') finish(true);
    });
  }
  return {init: init, openHousehold: openHousehold, openClient: openClient, close: close, celebrate: celebrate, fireworks: fireworks, pop: pop, household: function() { return box.hidden || !target ? null : target.h || null; }};
})();

// Drag a floating window by its heading. It stays where it was put, and its
// heading never leaves the screen.
window.Movable = (function() {
  function at(win) { var t = (win.style.translate || '0px 0px').split(' ').map(parseFloat); return {x: t[0] || 0, y: t[1] || 0}; }
  function place(win, x, y) {
    var now = at(win), r = win.getBoundingClientRect(), left = r.left - now.x, top = r.top - now.y;
    x = Math.min(innerWidth - 80 - left, Math.max(80 - r.width - left, x));
    y = Math.min(innerHeight - 40 - top, Math.max(-top, y));
    win.style.translate = x + 'px ' + y + 'px';
  }
  function make(win, handle) {
    var drag = null;
    win.classList.add('movable');
    win.addEventListener('pointerdown', function(e) {
      if(e.button !== 0 || !e.target.closest(handle) || e.target.closest('button, a, input, select, textarea')) return;
      var p = at(win); drag = {x: e.clientX - p.x, y: e.clientY - p.y};
      win.setPointerCapture(e.pointerId); e.preventDefault();
    });
    win.addEventListener('pointermove', function(e) { if(drag) place(win, e.clientX - drag.x, e.clientY - drag.y); });
    ['pointerup', 'pointercancel'].forEach(function(k) { win.addEventListener(k, function() { drag = null; }); });
  }
  make.fit = function(win) { var p = at(win); if(p.x || p.y) place(win, p.x, p.y); };
  // Put a window next to another one that is open, on the side with room
  make.beside = function(win, other) {
    if(other.hidden) { make.fit(win); return; }
    var o = other.getBoundingClientRect(), r = win.getBoundingClientRect(), p = at(win);
    var x = o.left - r.width - 12; if(x < 0 && o.right + 12 + r.width <= innerWidth) x = o.right + 12;
    var y = Math.min(o.top, innerHeight - r.height - 12);
    place(win, p.x + Math.max(0, x) - r.left, p.y + Math.max(0, y) - r.top);
  };
  return make;
})();

// A small general-purpose window used by roles, clients, imports, Cairn and settings.
window.Popup = (function() {
  function open(title, html, buttons, wide) {
    var d = window.DOM;
    d.popupTitle.textContent = title; d.popupBody.innerHTML = html; d.popupActions.innerHTML = '';
    d.popupBackdrop.querySelector('.modal').classList.toggle('wide', !!wide);
    (buttons || []).forEach(function(b) {
      var x = document.createElement('button'); x.type = 'button'; x.className = 'btn ' + (b[1] || ''); x.textContent = b[0]; x.onclick = b[2]; d.popupActions.appendChild(x);
    });
    d.popupBackdrop.style.display = 'flex'; d.popupBackdrop.setAttribute('aria-hidden', 'false');
  }
  function close() { window.DOM.popupBackdrop.style.display = 'none'; window.DOM.popupBackdrop.setAttribute('aria-hidden', 'true'); }
  function isOpen() { return window.DOM.popupBackdrop.style.display === 'flex'; }
  return {open: open, close: close, isOpen: isOpen};
})();
