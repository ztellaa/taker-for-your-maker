// Meetings from an Outlook calendar export (docs/outlook-export.bas writes the
// file, Jon picks it). Only meetings tied to a household are added. Nothing
// else from the calendar is stored, and nothing changes until Jon confirms.
window.Outlook = (function() {
  var CRM = window.CRM, C = window.CrmConfig, U = window.Utils, esc = U.esc, state = window.AppState, dom = window.DOM, NodeOps = window.NodeOps;
  var CATEGORY = {'scwm-call': 'call', 'scwm-coffee': 'coffee', 'scwm-discovery': 'discovery', 'scwm-presentation': 'presentation', 'scwm-execution': 'execution', 'scwm-review': 'review', 'scwm-coi': 'coi', 'scwm-community': 'community'};

  // ---------- reading the file ----------
  function decode(buf) {
    try { return new TextDecoder('utf-8', {fatal: true}).decode(buf); }
    catch(e) { return new TextDecoder('windows-1252').decode(buf); } // the first macro wrote ANSI
  }
  function minute(s) { var m = /^(\d{4}-\d\d-\d\dT\d\d:\d\d)/.exec(String(s || '')); return m ? m[1] : ''; }
  function clean(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
  // Accepts the first macro's plain list and the newer {exportedAt, from, to, events}.
  function parse(text, fileTime) {
    var d;
    try { d = JSON.parse(text.replace(/^\ufeff/, '').replace(/[\u0000-\u001f]/g, ' ')); } catch(e) { return {error: 'This file isn\'t a calendar export. It could not be read.'}; }
    var list = Array.isArray(d) ? d : d && d.events;
    if(!Array.isArray(list) || list.some(function(e) { return !e || !('subject' in e) || !('start' in e); })) return {error: 'This file isn\'t a calendar export. It has no list of events.'};
    var own = CRM.cfg().ownDomains, bad = 0, events = [];
    list.forEach(function(e) {
      var start = minute(e.start), end = minute(e.end), subject = clean(e.subject);
      if(!start || !end) { bad++; return; }
      var gone = /^cancell?ed:\s*/i.test(subject) || !!e.cancelled, cats = String(e.categories || '').toLowerCase().split(/[,;]/).map(clean);
      subject = subject.replace(/^cancell?ed:\s*/i, '') || 'Meeting';
      var mails = (e.requiredAttendees || []).concat(e.optionalAttendees || []).map(function(a) { return clean(a && a.email).toLowerCase(); }).filter(function(m) { return m.indexOf('@') > 0; });
      var alt = 's:' + subject.toLowerCase() + '|' + start;
      events.push({subject: subject, start: start, end: end, location: clean(e.location), cancelled: gone, cats: cats,
        whole: !!e.allDay || cats.indexOf('scwm-block') !== -1 || Date.parse(end + 'Z') - Date.parse(start + 'Z') >= 12 * 36e5,
        outside: mails.filter(function(m, i) { return mails.indexOf(m) === i && own.indexOf(m.split('@')[1]) === -1; }),
        keys: (e.entryId ? ['e:' + e.entryId + (e.recurring ? '|' + start : '')] : []).concat(alt)});
    });
    events.sort(function(a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });
    return {events: events, bad: bad, at: Date.parse(d.exportedAt || '') || fileTime || 0,
      from: minute(d.from) || (events[0] && events[0].start) || '', to: minute(d.to) || (events.length ? events[events.length - 1].start : '')};
  }

  // ---------- matching ----------
  function word(text, w) { return w.length > 1 && new RegExp('(^|[^\\p{L}])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^\\p{L}])', 'iu').test(text); }
  var RANK = ['prospect','coi','social'];
  function rank(h) { var i = RANK.indexOf(CRM.place(h).character); return i === -1 ? 9 : i; }
  // Someone's first name and surname both appear in the title
  function named(h, subject) { return CRM.people(h).some(function(p) { return p.last && p.last.length > 2 && word(subject, p.last) && p.first && word(subject, p.first); }); }
  function mentioned(h, subject) { return CRM.people(h).some(function(p) { return (p.last && word(subject, p.last)) || (p.first && word(subject, p.first)); }); }
  function overlap(a, b) { return a.start < b.end && b.start < a.end; }

  function guessType(ev, h) {
    for(var i = 0; i < ev.cats.length; i++) if(CATEGORY[ev.cats[i]]) return CATEGORY[ev.cats[i]];
    var s = ev.subject.toLowerCase(), hit = [['discovery', /discovery/], ['presentation', /presentation/], ['execution', /execution|signing/], ['review', /\breview\b/], ['coffee', /coffee|lunch|breakfast/], ['call', /\bcall\b/]].find(function(x) { return x[1].test(s); });
    if(hit) return hit[0];
    if(CRM.place(h).character === 'coi') return 'coi';
    if(CRM.place(h).character === 'community') return 'community';
    return /\bcall\b|phone|\d{3}\D{0,2}\d{3}\D{0,2}\d{4}/i.test(ev.location) ? 'call' : 'meeting';
  }

  // Work out what an import would do. Changes nothing.
  function plan(file) {
    var out = {add: [], change: [], cancel: [], other: [], same: 0, skipped: 0}, byMail = {}, byKey = {}, all = [], hs = CRM.households();
    hs.forEach(function(h) {
      CRM.people(h).forEach(function(p) { var m = String(p.email || '').trim().toLowerCase(); if(m && (byMail[m] = byMail[m] || []).indexOf(h) === -1) byMail[m].push(h); });
      CRM.meetings(h).forEach(function(m) { all.push({m: m, h: h}); (m.okeys || []).forEach(function(k) { byKey[k] = {m: m, h: h}; }); });
    });
    var live = {}, loose = [], groups = [];
    file.events.forEach(function(ev) {
      if(ev.cancelled) return;
      ev.keys.forEach(function(k) { live[k] = true; });
      if(ev.whole) { out.skipped++; return; }
      var hits = [], how = 'email';
      ev.outside.forEach(function(m) { (byMail[m] || []).forEach(function(h) { if(hits.indexOf(h) === -1) hits.push(h); }); });
      if(!hits.length) { hits = hs.filter(function(h) { return named(h, ev.subject); }); how = 'name'; }
      var known = ev.keys.map(function(k) { return byKey[k]; }).find(Boolean);
      if(known) { hits = [known.h]; how = 'known'; }
      if(!hits.length) { loose.push(ev); return; }
      hits.sort(function(a, b) { return rank(a) - rank(b); });
      // The same meeting is often on the calendar more than once
      var g = groups.find(function(x) { return x.h === hits[0] && x.events.some(function(e) { return overlap(e, ev); }); });
      if(g) { g.events.push(ev); if(how !== 'name') g.how = how; }
      else groups.push({h: hits[0], options: hits, events: [ev], how: how});
    });
    loose.forEach(function(ev) {
      var g = groups.find(function(x) { return x.events.some(function(e) { return overlap(e, ev); }) && mentioned(x.h, ev.subject); });
      if(g) g.events.push(ev);
      else if(ev.outside.length) out.other.push({ev: ev});
      else out.skipped++;
    });

    var used = new Set();
    groups.forEach(function(g) {
      g.events.sort(function(a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });
      var keys = [].concat.apply([], g.events.map(function(e) { return e.keys; })), day = g.events[0].start.slice(0,10), mine = all.filter(function(x) { return x.h === g.h && !used.has(x.m); });
      function gone(m) { return m.source === 'outlook' && m.ostart >= file.from && m.ostart <= file.to && !(m.okeys || []).some(function(k) { return live[k]; }); }
      var hit = keys.map(function(k) { return byKey[k]; }).find(function(x) { return x && !used.has(x.m); }) ||
        // moved to another time: same title, and its old time has left the calendar
        mine.find(function(x) { return gone(x.m) && x.m.status !== 'held' && g.events.some(function(e) { return x.m.osubject === e.subject; }); }) ||
        mine.find(function(x) { return gone(x.m) && x.m.status !== 'held' && x.m.start.slice(0,10) === day; }) ||
        // entered by hand: the one closest in time that day
        mine.filter(function(x) { return x.m.source !== 'outlook' && x.m.status !== 'cancelled' && (x.m.start || '').slice(0,10) === day; })
          .sort(function(a, b) { return away(a.m, g) - away(b.m, g); })[0];
      g.keys = keys;
      g.times = g.events.map(function(e) { return e.start; }).filter(function(s, i, l) { return l.indexOf(s) === i; });
      if(!hit) { out.add.push(g); return; }
      used.add(hit.m);
      g.m = hit.m; g.h = hit.h;
      var m = hit.m, current = g.events.find(function(e) { return e.start === m.ostart; }), ev = current || g.events[0];
      g.ev = ev; g.what = [];
      if(m.status === 'held') { out.same++; return; }
      if(m.ostart ? !current : m.start !== ev.start) g.what.push('time');
      if(m.osubject !== ev.subject && (!m.title || m.title === m.osubject || m.title === 'Meeting' || m.title === window.CardForms.typeName(m.mtype))) g.what.push('name');
      if(m.source !== 'outlook') g.what.push('link');
      if(g.what.length) out.change.push(g); else out.same++;
    });

    // Gone from the calendar, inside the days this file covers
    all.forEach(function(x) {
      var m = x.m;
      if(used.has(m) || m.source !== 'outlook' || m.status !== 'scheduled') return;
      var dropped = file.events.some(function(e) { return e.cancelled && e.keys.some(function(k) { return (m.okeys || []).indexOf(k) !== -1; }); });
      var there = (m.okeys || []).some(function(k) { return live[k]; });
      if(!there && (dropped || (m.ostart >= file.from && m.ostart <= file.to))) out.cancel.push(x);
    });
    return out;
  }
  function away(m, g) { return Math.abs(Date.parse(m.start + 'Z') - Date.parse(g.events[0].start + 'Z')); }

  // ---------- the window ----------
  function when(s) { return window.CardForms.when(s) + (s.slice(11) === '12:00' ? ' 12:00' : ''); }
  function preview(name, text, fileTime) {
    var file = parse(text, fileTime);
    if(file.error) { alert(file.error + ' Nothing was changed.'); return; }
    var p = plan(file), last = state.db.outlook, F = window.CardForms;
    var people = CRM.households().map(function(h) { return [h.id, CRM.displayName(h)]; }).sort(function(a, b) { return a[1].localeCompare(b[1]); });
    function line(kind, i, on, title, sub, controls) {
      return '<div class="row import-row"><label class="check"><input type="checkbox" data-on="' + kind + i + '"' + (on ? ' checked' : '') + '></label><div class="grow"><div class="title">' + title + '</div><div class="crumbs">' + sub + '</div></div><div class="right">' + (controls || '') + '</div></div>';
    }
    function types(kind, i, cur) { return '<select data-type="' + kind + i + '" aria-label="Type">' + F.opts(C.MeetingTypes, cur) + '</select>'; }
    var html = '';
    if(last && file.at && last.at > file.at) html += '<div class="callout bad">This export is older than the last one you imported. Meetings could go back to old times. Export again unless you mean it.</div>';
    html += '<p class="muted">' + file.events.length + ' events read. ' + p.same + ' already up to date. ' + p.skipped + ' left out (all day, or only colleagues). Nothing from the calendar is kept unless it is ticked here.</p>';
    if(p.add.length) html += '<h3>New meetings (' + p.add.length + ')</h3>' + p.add.map(function(g, i) {
      var ev = g.events[0], more = g.events.length > 1 ? '<br>On your calendar ' + g.events.length + ' times. Added once.' + (g.times.length > 1 ? ' <b class="warn">The times differ: pick the right one.</b>' : '') : '';
      return line('a', i, true, esc(CRM.displayName(g.h)) + (g.how === 'name' ? ' <span class="chip late">Matched by name, please check</span>' : ''), esc(ev.subject) + '<br>' + (g.times.length > 1 ? '' : when(ev.start)) + (ev.location ? (g.times.length > 1 ? '' : ' · ') + esc(ev.location) : '') + more,
        (g.times.length > 1 ? '<select data-time="' + i + '" aria-label="Time">' + g.times.map(function(t) { var e = g.events.find(function(x) { return x.start === t; }); return '<option value="' + t + '">' + when(t) + ' · ' + esc(e.subject.slice(0, 40)) + '</option>'; }).join('') + '</select>' : '') +
        (g.options.length > 1 ? '<select data-house="a' + i + '" aria-label="Household">' + g.options.map(function(h) { return '<option value="' + h.id + '">' + esc(CRM.displayName(h)) + '</option>'; }).join('') + '</select>' : '') + types('a', i, guessType(ev, g.h)));
    }).join('');
    if(p.change.length) html += '<h3>Changes (' + p.change.length + ')</h3>' + p.change.map(function(g, i) {
      var t = g.what.indexOf('time') !== -1;
      return line('c', i, true, esc(CRM.displayName(g.h)), esc(g.ev.subject) + '<br>' + [t ? 'Moves from ' + when(g.m.start) + ' to ' + when(g.ev.start) : when(g.m.start), g.what.indexOf('link') !== -1 ? 'links to the meeting you added by hand' : g.what.indexOf('name') !== -1 ? 'new name' : ''].filter(Boolean).join(' · '));
    }).join('');
    if(p.cancel.length) html += '<h3>No longer on your calendar (' + p.cancel.length + ')</h3>' + p.cancel.map(function(x, i) { return line('x', i, true, esc(CRM.displayName(x.h)), esc(x.m.title) + '<br>' + when(x.m.start) + ' · will be marked cancelled'); }).join('');
    if(p.other.length) html += '<details class="bio"' + (p.add.length ? '' : ' open') + '><summary>With people who aren\'t on a card (' + p.other.length + ')</summary><p class="muted">Pick a household to add one. The rest are ignored.</p>' + p.other.map(function(o, i) {
      var c = CRM.clients().find(function(x) { return x.email && o.ev.outside.indexOf(x.email.toLowerCase()) !== -1; });
      return line('o', i, false, esc(o.ev.subject), when(o.ev.start) + ' · ' + esc(o.ev.outside.join(', ')) + (c ? ' · on your client list as ' + esc(c.name) : ''), '<select data-house="o' + i + '" aria-label="Household">' + F.opts([['', 'Not on a card']].concat(people), '') + '</select>');
    }).join('') + '</details>';
    var any = p.add.length + p.change.length + p.cancel.length + p.other.length;
    if(!any) html += '<p>Nothing to change.</p>';
    window.Popup.open('Import from Outlook', html, any ? [['Cancel', '', window.Popup.close], ['Import', 'accent', function() { apply(p, file, name); }]] : [['Close', 'accent', window.Popup.close]], true);
    dom.popupBody.querySelectorAll('[data-house^="o"]').forEach(function(s) { s.onchange = function() { dom.popupBody.querySelector('[data-on="' + s.dataset.house + '"]').checked = !!s.value; }; });
  }

  function put(m, ev, keys) {
    m.start = m.ostart = ev.start; m.end = ev.end; m.location = ev.location; m.osubject = ev.subject; m.okeys = keys; m.source = 'outlook';
  }
  function add(h, ev, keys, type) {
    var m = NodeOps.newNode(ev.subject, 'Meeting', h);
    if(!h.children.length) h.collapsed = true; // don't crowd the map
    put(m, ev, keys); m.mtype = type;
    h.children.push(m);
  }
  function apply(p, file, name) {
    function q(s) { return dom.popupBody.querySelector(s); }
    function on(k) { return q('[data-on="' + k + '"]').checked; }
    var n = 0;
    window.UndoManager.capture('edit', {});
    p.add.forEach(function(g, i) {
      if(!on('a' + i)) return;
      var t = q('[data-time="' + i + '"]'), hs = q('[data-house="a' + i + '"]'), ev = t ? g.events.find(function(e) { return e.start === t.value; }) : g.events[0];
      add(hs ? CRM.byId(hs.value) : g.h, ev, g.keys, q('[data-type="a' + i + '"]').value); n++;
    });
    p.change.forEach(function(g, i) {
      if(!on('c' + i)) return;
      var m = g.m;
      if(g.what.indexOf('name') !== -1) m.title = g.ev.subject;
      if(g.what.indexOf('time') !== -1) m.status = 'scheduled';
      if(g.what.indexOf('time') !== -1 || g.what.indexOf('link') !== -1) put(m, g.ev, g.keys);
      m.osubject = g.ev.subject; m.okeys = g.keys; n++;
    });
    p.cancel.forEach(function(x, i) { if(on('x' + i)) { CRM.cancelMeeting(x.m); n++; } });
    p.other.forEach(function(o, i) {
      var h = CRM.byId(q('[data-house="o' + i + '"]').value);
      if(on('o' + i) && h) { add(h, o.ev, o.ev.keys, guessType(o.ev, h)); n++; }
    });
    state.db.outlook = {at: file.at, importedAt: CRM.stamp()};
    window.Storage.markDirty(); window.Popup.close(); window.Render.renderMindMap(); window.Render.buildList();
    window.TouchTracker.showToast(n ? n + ' meeting' + (n > 1 ? 's' : '') + ' updated from Outlook.' : 'Nothing was changed.');
  }

  function init() {
    dom.outlookBtn.onclick = function() { dom.outlookFile.click(); };
    dom.outlookFile.onchange = function() {
      var f = dom.outlookFile.files[0]; if(!f) return;
      f.arrayBuffer().then(function(b) { preview(f.name, decode(b), f.lastModified); });
      dom.outlookFile.value = '';
    };
  }
  return {init: init, parse: parse, plan: plan, preview: preview, decode: decode};
})();
