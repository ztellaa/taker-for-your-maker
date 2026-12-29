// Complications: a window of tools for tidying the data. It isn't a modal, so
// the map and lists stay usable behind it. First tool: duplicates.
window.Complications = (function() {
  var CRM = window.CRM, U = window.Utils, esc = U.esc, state = window.AppState, NodeOps = window.NodeOps, dom = window.DOM;
  var TOOLS = [{key: 'duplicates', name: 'Prune & merge duplicate cards', about: 'Cards for the same person, repeats on one card, and empty cards'}];
  var box, open = null;

  function low(s) { return String(s || '').trim().toLowerCase().replace(/\s+/g, ' '); }
  function phone(s) { var d = String(s || '').replace(/(?:ext\.?|x)\s*\d+$/i, '').replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : ''; }
  function fullName(p) { return p.first && p.last ? low(p.first + ' ' + p.last) : ''; }
  function pair(a, b) { return [a.id, b.id].sort().join('|'); }

  // ---------- finding ----------
  function findGroups() {
    var hs = CRM.households(), by = {}, links = [], no = state.db.notDuplicates || [];
    hs.forEach(function(h) {
      var keys = {}, own = low(CRM.displayName(h));
      CRM.people(h).forEach(function(p) {
        if(low(p.email)) keys['email ' + low(p.email)] = 'Same email';
        [p.cell, p.phone].forEach(function(x) { if(phone(x)) keys['phone ' + phone(x)] = 'Same phone number'; });
        if(fullName(p)) keys['name ' + fullName(p)] = 'Same name';
      });
      if(own && own !== 'household' && own.indexOf(' ') !== -1) keys['name ' + own] = 'Same name';
      Object.keys(keys).forEach(function(k) { (by[k] = by[k] || []).push(h); });
      h._why = keys;
    });
    Object.keys(by).forEach(function(k) {
      for(var i = 0; i < by[k].length; i++) for(var j = i + 1; j < by[k].length; j++)
        if(no.indexOf(pair(by[k][i], by[k][j])) === -1) links.push([by[k][i], by[k][j], by[k][i]._why[k]]);
    });
    hs.forEach(function(h) { delete h._why; });
    var groups = [];
    links.forEach(function(l) {
      var a = groups.find(function(g) { return g.cards.indexOf(l[0]) !== -1; }), b = groups.find(function(g) { return g.cards.indexOf(l[1]) !== -1; });
      if(!a && !b) groups.push(a = {cards: [l[0], l[1]], why: []});
      else if(a && !b) a.cards.push(l[1]);
      else if(b && !a) { b.cards.push(l[0]); a = b; }
      else if(a !== b) { a.cards = a.cards.concat(b.cards); a.why = a.why.concat(b.why); groups.splice(groups.indexOf(b), 1); }
      if(a.why.indexOf(l[2]) === -1) a.why.push(l[2]);
    });
    groups.forEach(function(g) { g.cards.sort(better); });
    return groups;
  }
  // The card to keep: furthest along, then the most history, then the most detail
  function better(a, b) {
    function score(h) { var s = CRM.place(h).stage; return [s && s.counts === 'won' ? 9 : s ? s.rank : 0, CRM.log(h.id).length + h.children.length, Object.keys(h.fields).filter(function(k) { return h.fields[k]; }).length]; }
    var x = score(a), y = score(b);
    return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
  }
  function sameAs(n) {
    if(n.template === 'Note') return 'n|' + n.kind + '|' + n.at + '|' + low(n.title) + '|' + low(n.notes);
    if(n.template === 'Task') return 't|' + low(n.title) + '|' + n.due + '|' + n.status + '|' + low(n.notes);
    if(n.template === 'Meeting') return 'm|' + n.start + '|' + low(n.title) + '|' + n.mtype + '|' + n.status;
    return null;
  }
  // Notes, tasks and meetings that appear twice on one household, word for word
  function repeats(h) {
    var seen = {}, out = [];
    ['Note','Task','Meeting'].forEach(function(t) { NodeOps.getContactDescendants(h, t).forEach(function(n) {
      var k = sameAs(n); if(n.children.length) return;
      if(seen[k]) out.push(n); else seen[k] = n;
    }); });
    return out;
  }
  function isEmpty(h) {
    var c = CRM.ensure(h);
    return !h.children.length && !CRM.log(h.id).length && !low(h.notes) && !c.displayName && !CRM.people(h).some(function(p) { return Object.keys(p).some(function(k) { return low(p[k]); }); }) && !CRM.aum(h);
  }

  // ---------- changing ----------
  function removeCard(n) {
    if(n.entryId) CRM.removeEntry(n.entryId);
    var p = CRM.parentOf(n);
    if(p) p.children = p.children.filter(function(c) { return c !== n; });
    CRM.invalidate();
  }
  // Fold `from` into `keep`. Blanks are filled. Where both hold a different
  // value, the kept card wins and the other value goes into a note.
  function merge(keep, from) {
    var kept = [], ck = CRM.ensure(keep), cf = CRM.ensure(from), name = CRM.displayName(from), before = CRM.counts(keep).lastSuccess, F = keep.fields;
    var KEY = {first: 'First Name', last: 'Last Name', email: 'Email', cell: 'Cell Number', phone: 'Phone', linkedin: 'LinkedIn', birthday: 'Birthday', occupation: 'Occupation', employer: 'Employer'};
    function differ(k, v) { kept.push(k + ': ' + v); }
    function same(k, a, b) { return k === 'cell' || k === 'phone' ? phone(a) && phone(a) === phone(b) || low(a) === low(b) : low(a) === low(b); }

    CRM.people(from).forEach(function(p) {
      if(!Object.keys(p).some(function(k) { return low(p[k]); })) return;
      var mine = CRM.people(keep), i = mine.findIndex(function(m) {
        if(fullName(m) && fullName(p)) return fullName(m) === fullName(p);
        return low(m.email) && low(m.email) === low(p.email) || !fullName(m) && !fullName(p) && phone(m.cell || m.phone) && phone(m.cell || m.phone) === phone(p.cell || p.phone) || !Object.keys(m).some(function(k) { return low(m[k]); });
      });
      if(i === -1) { keep.people.push(Object.assign({}, p)); return; }
      Object.keys(p).forEach(function(k) {
        var v = String(p[k] || '').trim(); if(!v) return;
        var now = i ? keep.people[i-1][k] : F[KEY[k]];
        if(!low(now)) { if(i) keep.people[i-1][k] = v; else F[KEY[k]] = v; }
        else if(!same(k, now, v)) {
          if(k === 'phone' || k === 'cell') { // a second number has a place of its own
            var o = k === 'phone' ? 'cell' : 'phone', other = i ? keep.people[i-1][o] : F[KEY[o]];
            if(!low(other)) { if(i) keep.people[i-1][o] = v; else F[KEY[o]] = v; return; }
            if(same(k, other, v)) return;
          }
          differ((p.first ? p.first + ', ' : '') + KEY[k], v);
        }
      });
    });

    var personal = Object.keys(KEY).map(function(k) { return KEY[k]; });
    Object.keys(from.fields).forEach(function(k) {
      var v = String(from.fields[k] || '').trim(); if(!v || personal.indexOf(k) !== -1 || k === 'Next Contact') return;
      if(k === 'Tags') { var t = low(F.Tags).split(',').map(low); F.Tags = (F.Tags || '').split(',').concat(v.split(',').filter(function(x) { return t.indexOf(low(x)) === -1; })).map(function(x) { return x.trim(); }).filter(Boolean).join(', '); return; }
      if(k === 'Last Contact') { if(v > (F[k] || '')) F[k] = v; return; }
      if(!low(F[k])) F[k] = v; else if(low(F[k]) !== low(v)) differ(k, v);
    });
    F['Previous Client ID'] = [F['Previous Client ID'], from.id].filter(Boolean).join(', ');
    if(low(from.notes)) differ('Notes', from.notes);
    if(cf.displayName && low(cf.displayName) !== low(CRM.displayName(keep))) differ('Display name', cf.displayName);

    if(cf.createdAt < ck.createdAt) ck.createdAt = cf.createdAt;
    ['leadSource','type','owner','sfExportedAt','estimatedLast'].forEach(function(k) { if(!ck[k] && cf[k]) ck[k] = cf[k]; });
    ck.large = !!(ck.large || cf.large); ck.migrated = !!(ck.migrated && cf.migrated);
    if((cf.darkResetAt || '') > (ck.darkResetAt || '')) ck.darkResetAt = cf.darkResetAt;
    if(!keep.freq) keep.freq = from.freq;

    // The history follows
    state.db.attempts.forEach(function(a) { if(a.hid === from.id) a.hid = keep.id; });
    state.db.stageLog = state.db.stageLog.filter(function(s) { return s.hid !== from.id; }); // the kept card's own stages stand
    CRM.invalidate();
    var gaps = NodeOps.getContactDescendants(keep, 'Gaps')[0];
    from.children.slice().forEach(function(c) {
      if(c.template === 'Gaps' && gaps) {
        (c.slots || []).forEach(function(s) {
          var g = gaps.slots.find(function(x) { return x.code === s.code; });
          if(g) { if(low(s.text) && low(g.text) !== low(s.text)) g.text = [g.text, s.text].filter(Boolean).join('\n'); }
          else if(gaps.slots.length < 8) gaps.slots.push(s);
          else differ('Gap ' + s.code, s.text || 'selected');
        });
        return;
      }
      CRM.reparent(c, keep);
    });
    removeCard(from);
    var twice = repeats(keep); twice.forEach(removeCard);
    if(kept.length) {
      var n = NodeOps.newNode('Merged from ' + name, 'Note', keep);
      n.notes = 'These details differed on the other card:\n' + kept.join('\n'); n.source = 'merge';
      keep.children.push(n);
    }
    CRM.invalidate();
    keep.title = CRM.displayName(keep);
    var last = CRM.counts(keep).lastSuccess;
    if(last > before && last.slice(0,10) >= U.advanceDate(U.today(), -CRM.cfg().recheckDays)) CRM.restartAfter(keep, last.slice(0,10)); // reached lately on the other card
    if(state.selectedId === from.id) state.selectedId = keep.id;
    state.multiSelectedIds.clear();
  }

  // ---------- the window ----------
  function commit(msg) {
    window.Storage.markDirty(); window.Render.renderMindMap(); window.Render.buildList(); draw();
    window.TouchTracker.showToast(msg);
  }
  function details(h) {
    var ps = CRM.people(h), n = CRM.counts(h);
    return ps.map(function(p) { return [p.email, p.cell, p.phone].filter(Boolean).map(esc).join(' · '); }).filter(Boolean).join('<br>') +
      '<br>' + esc(CRM.stageName(CRM.stageKey(h))) + ' · ' + n.ever + ' attempts · ' + h.children.length + ' card' + (h.children.length === 1 ? '' : 's') + ' inside';
  }
  function duplicatesHtml() {
    var gs = findGroups(), hs = CRM.households(), reps = hs.map(function(h) { return {h: h, r: repeats(h)}; }).filter(function(x) { return x.r.length; }), empty = hs.filter(isEmpty);
    return (gs.length ? '<p class="muted">Pick the card to keep. The others are folded into it with their notes, meetings and history. Ctrl+Z undoes a merge.</p>' : '') +
      gs.map(function(g, i) {
        return '<div class="dup" data-group="' + i + '"><div class="muted">' + esc(g.why.join(', ')) + '</div>' + g.cards.map(function(h, j) {
          return '<div class="dup-card"><label class="check"><input type="radio" name="keep' + i + '" value="' + h.id + '"' + (j ? '' : ' checked') + '> Keep</label>' + (g.cards.length > 2 ? '<label class="check"><input type="checkbox" data-in="' + h.id + '" checked> Include</label>' : '') +
            '<div class="grow"><button class="link" type="button" data-c="show" data-id="' + h.id + '">' + esc(CRM.displayName(h)) + '</button><div class="crumbs">' + details(h) + '</div></div></div>';
        }).join('') + '<div class="dup-actions"><button class="btn small" type="button" data-c="not">Not duplicates</button><button class="btn small accent" type="button" data-c="merge">Merge</button></div></div>';
      }).join('') +
      (reps.length ? '<h4>Repeated on the same card</h4>' + reps.map(function(x) {
        return '<div class="dup-card"><div class="grow"><button class="link" type="button" data-c="show" data-id="' + x.h.id + '">' + esc(CRM.displayName(x.h)) + '</button><div class="crumbs">' + x.r.slice(0, 4).map(function(n) { return esc(n.title); }).join(', ') + (x.r.length > 4 ? ' and ' + (x.r.length - 4) + ' more' : '') + '</div></div><button class="btn small" type="button" data-c="prune" data-id="' + x.h.id + '">Remove ' + x.r.length + '</button></div>';
      }).join('') : '') +
      (empty.length ? '<h4>Empty cards</h4><div class="dup-card"><div class="grow">' + empty.length + ' household' + (empty.length > 1 ? 's' : '') + ' with no name, details or history</div><button class="btn small" type="button" data-c="empties">Remove ' + empty.length + '</button></div>' : '') +
      (!gs.length && !reps.length && !empty.length ? '<p>No duplicates found.</p>' : '');
  }
  function draw() {
    if(box.hidden) return;
    var tool = TOOLS.find(function(t) { return t.key === open; });
    box.innerHTML = '<div class="aw-head"><b>' + esc(tool ? tool.name : 'Complications') + '</b><span>' + (tool ? '<button class="btn small" type="button" data-c="back">Back</button> ' : '') + '<button class="btn small" type="button" data-c="close" aria-label="Close">×</button></span></div>' +
      (tool ? duplicatesHtml() : TOOLS.map(function(t) { return '<button class="btn tool" type="button" data-c="tool" data-id="' + t.key + '"><b>' + esc(t.name) + '</b><span class="muted">' + esc(t.about) + '</span></button>'; }).join('') + '<p class="muted">More to come.</p>');
  }
  function show() { box.hidden = !box.hidden; open = null; draw(); }
  function close() { box.hidden = true; }

  function act(b) {
    var a = b.dataset.c, id = b.dataset.id;
    if(a === 'close') close();
    if(a === 'back') { open = null; draw(); }
    if(a === 'tool') { open = id; draw(); }
    if(a === 'show') window.Render.reveal(id);
    var el = b.closest('[data-group]');
    if(el) {
      var ids = Array.from(el.querySelectorAll('input[type=radio]')), keepId = ids.find(function(r) { return r.checked; }).value;
      var cards = ids.map(function(r) { return CRM.byId(r.value); });
      if(cards.some(function(c) { return !c; })) { draw(); return; } // something changed behind the window
      var tick = function(c) { var t = el.querySelector('[data-in="' + c.id + '"]'); return !t || t.checked; };
      if(a === 'not') {
        window.UndoManager.capture('edit', {});
        var no = state.db.notDuplicates = state.db.notDuplicates || [];
        cards.forEach(function(x, i) { cards.slice(i + 1).forEach(function(y) { if(no.indexOf(pair(x, y)) === -1) no.push(pair(x, y)); }); });
        commit('They won\'t be listed together again.');
      }
      if(a === 'merge') {
        var keep = CRM.byId(keepId), rest = cards.filter(function(c) { return c !== keep && tick(c); });
        if(!rest.length) { window.TouchTracker.showToast('Tick at least one card to fold in.'); return; }
        window.UndoManager.capture('edit', {nodeId: keep.id});
        rest.forEach(function(c) { merge(keep, c); });
        commit('Merged into ' + CRM.displayName(keep) + '. Ctrl+Z undoes it.');
      }
    }
    if(a === 'prune') { var h = CRM.byId(id), r = h ? repeats(h) : []; window.UndoManager.capture('delete', {}); r.forEach(removeCard); commit('Removed ' + r.length + '. Ctrl+Z undoes it.'); }
    if(a === 'empties') { var e = CRM.households().filter(isEmpty); window.UndoManager.capture('delete', {}); e.forEach(removeCard); state.selectedId = state.map.id; commit('Removed ' + e.length + '. Ctrl+Z undoes it.'); }
  }

  function init() {
    box = dom.toolWindow;
    window.Movable(box, '.aw-head');
    dom.complicationsBtn.onclick = show;
    box.addEventListener('click', function(e) { var b = e.target.closest('[data-c]'); if(b) act(b); });
  }
  return {init: init, close: close, draw: draw, findGroups: findGroups, merge: merge, repeats: repeats};
})();
