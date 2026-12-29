// CRM rules engine: roles, counters, the call ladder, the daily plan and AUM.
// No DOM here. Everything reads state.map (the card tree) and state.db (logs).
window.CRM = (function() {
  var C = window.CrmConfig, U = window.Utils, state = window.AppState;
  var cache = null;

  // ---------- basics ----------
  function emptyDb() {
    return {id: U.uuid(), config: {}, attempts: [], stageLog: [], clients: null, days: {}, imports: [], legacyWeekly: null, migratedAt: null, projectsSeeded: false, v151: true, v152: true, notDuplicates: [], outlook: null};
  }
  function cfg() { return Object.assign({}, C.Defaults, state.db.config); }
  function stageDef(k) { return C.Stages.find(function(s) { return s.key === k; }) || null; }
  function branchDef(k) { return C.Branches.find(function(b) { return b.key === k; }) || null; }
  function isHousehold(n) { return !!n && n.template === 'Household'; }
  function invalidate() { cache = null; }

  function ix() {
    if(cache && cache.map === state.map && cache.db === state.db) return cache;
    var c = {map: state.map, db: state.db, parent: new Map(), byId: new Map(), households: [], attempts: new Map()};
    (function walk(n, p) {
      c.parent.set(n.id, p); c.byId.set(n.id, n);
      if(isHousehold(n)) c.households.push(n);
      (n.children || []).forEach(function(k) { walk(k, n); });
    })(state.map, null);
    state.db.attempts.forEach(function(a) {
      var k = a.hid || a.ck;
      if(!c.attempts.has(k)) c.attempts.set(k, []);
      c.attempts.get(k).push(a);
    });
    c.attempts.forEach(function(l) { l.sort(function(x, y) { return x.at < y.at ? -1 : x.at > y.at ? 1 : 0; }); });
    cache = c;
    return c;
  }
  function households() { return ix().households; }
  function byId(id) { return ix().byId.get(id) || null; }
  function parentOf(n) { return ix().parent.get(n.id) || null; }

  // ---------- dates ----------
  function today() { return U.today(); }
  function isWorkday(d) {
    var w = new Date(d + 'T00:00:00Z').getUTCDay();
    return w !== 0 && w !== 6 && cfg().holidays.indexOf(d) === -1;
  }
  function workdayFrom(d) { while(!isWorkday(d)) d = U.advanceDate(d, 1); return d; }
  function addWorkdays(d, n) { while(n > 0) { d = workdayFrom(U.advanceDate(d, 1)); n--; } return d; }
  function workdaysBetween(a, b) { var n = 0; while(a < b) { a = U.advanceDate(a, 1); if(isWorkday(a)) n++; } return n; }
  function addPeriod(d, p) {
    var m = /^P(\d+)([DMY])$/.exec(p); if(!m) return d;
    var n = +m[1];
    if(m[2] === 'D') return U.advanceDate(d, n);
    if(m[2] === 'Y') n *= 12;
    var y = +d.slice(0,4), mo = +d.slice(5,7) - 1 + n, day = +d.slice(8,10);
    y += Math.floor(mo / 12); mo = mo % 12;
    var last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, mo, Math.min(day, last))).toISOString().slice(0,10);
  }
  // The block in progress, or the one that just ended. Before the first block: the first.
  function blockNow(time) {
    var t = time || U.calgaryNow().time, b = 0;
    cfg().blocks.forEach(function(x, i) { if(t >= x.start) b = i; });
    return b;
  }

  // ---------- household record ----------
  function ensure(h) {
    if(!h.crm) h.crm = {};
    var c = h.crm;
    if(!c.createdAt) c.createdAt = today();
    if(!c.override) c.override = {};
    if(!Array.isArray(h.people)) h.people = [];
    return c;
  }
  function val(h, k) { return String((h.fields && h.fields[k]) || '').trim(); }
  function people(h) {
    ensure(h);
    var first = {first: val(h,'First Name'), last: val(h,'Last Name'), email: val(h,'Email'), cell: val(h,'Cell Number'),
      phone: val(h,'Phone'), linkedin: val(h,'LinkedIn'), birthday: val(h,'Birthday'), occupation: val(h,'Occupation'), employer: val(h,'Employer')};
    return [first].concat(h.people);
  }
  function any(h, keys) { return people(h).some(function(p) { return keys.some(function(k) { return String(p[k] || '').trim(); }); }); }
  function hasPhone(h) { return any(h, ['cell','phone']); }
  function hasEmail(h) { return any(h, ['email']); }
  function hasLinkedIn(h) { return any(h, ['linkedin']); }
  function displayName(h) {
    if(ensure(h).displayName) return h.crm.displayName;
    var n = people(h).map(function(p) { return (p.first + ' ' + p.last).trim(); }).filter(Boolean);
    return n.join(' & ') || h.title || 'Household';
  }
  function aum(h) {
    var s = val(h, 'AUM').replace(/[,$\s]/g, ''), m = /^(\d*\.?\d+)([kKmM]{0,2})$/.exec(s);
    if(!m) return 0;
    var u = m[2].toLowerCase();
    return parseFloat(m[1]) * (u === 'k' ? 1e3 : (u === 'm' || u === 'mm') ? 1e6 : 1);
  }
  function fee(a) {
    var rate = a < 5e5 ? 0.0135 : a <= 1e6 ? 0.0117 : 0.01;
    return {rate: rate, amount: a * rate, belowMinimum: a > 0 && a < 35e4};
  }
  function missing(h) {
    var out = [], ch = place(h).character;
    if(!hasPhone(h)) out.push('phone');
    if(!hasEmail(h)) out.push('email');
    if(ch === 'prospect' && !aum(h)) out.push('AUM');
    return out;
  }

  // ---------- roles: branch and stage ----------
  function labelOf(n) {
    if(!n || !n.label) return null;
    var p = n.label.split(':');
    return {kind: p[0], key: p[1], def: p[0] === 'stage' ? stageDef(p[1]) : branchDef(p[1])};
  }
  function labelName(n) { var l = labelOf(n); return l && l.def ? l.def.name : ''; }
  function placeUnder(n) {
    while(n) {
      var l = labelOf(n);
      if(l && l.def) {
        var b = l.kind === 'stage' ? branchDef(l.def.branch) : l.def;
        var st = l.kind === 'stage' ? l.def : (b.key === 'prospecting' ? stageDef('lead') : null);
        return {branch: b, stage: st, character: b.character, tree: n, unstaged: l.kind === 'branch' && b.key === 'prospecting'};
      }
      n = parentOf(n);
    }
    return {branch: null, stage: null, character: null, tree: null};
  }
  function place(h) { return placeUnder(parentOf(h)); }

  // ---------- colours ----------
  // Tree roles gives a tree colours of its own (treeColor {bg, frame}). Every
  // card takes them from the nearest tree that has them, unless one was picked
  // on the card itself.
  var PLAIN = ['#003168', '#0073cc']; // frame colours that older versions gave out by themselves
  function pickedFrame(n) {
    if(n.colorIsCustom) return n.color;
    return n.color && PLAIN.indexOf(n.color) === -1 && n.color !== window.AppConfig.TemplateDefaultsColor[n.template] ? n.color : null;
  }
  function treeColor(n) {
    var out = {bg: null, frame: null};
    for(; n && !(out.bg && out.frame); n = parentOf(n)) if(n.treeColor) {
      out.bg = out.bg || n.treeColor.bg || null; out.frame = out.frame || n.treeColor.frame || null;
    }
    return out;
  }
  function clearFrame(n) { n.color = window.NodeOps.defaultColorForTemplate(n.template); n.colorIsCustom = false; }
  // Colour a whole tree. It covers colours picked on single cards in it, but not
  // trees further in that have a colour of their own.
  function setTreeColor(tree, bg, frame) {
    var was = tree.treeColor || {}, next = {bg: bg || null, frame: frame || null};
    tree.treeColor = next.bg || next.frame ? next : null;
    function clear(n, key, fn) {
      if(n !== tree && n.treeColor && n.treeColor[key]) return;
      fn(n); n.children.forEach(function(c) { clear(c, key, fn); });
    }
    if(next.bg && next.bg !== was.bg) clear(tree, 'bg', function(n) { n.bgColor = null; });
    if(next.frame && next.frame !== was.frame) clear(tree, 'frame', clearFrame);
  }
  function treeOf(n) { while(n && n.template !== 'Sub-Tree') n = parentOf(n); return n; }
  function hasLabelInside(n) {
    return (n.children || []).some(function(c) { return labelOf(c) || hasLabelInside(c); });
  }
  function isProject(n) { return placeUnder(parentOf(n)).character === 'project'; }
  function projectTasks() {
    var out = [];
    window.NodeOps.bfs(state.map, function(n) { if(n.template === 'Task' && isProject(n)) out.push(n); });
    return out.sort(function(a, b) { return (a.due || '9') < (b.due || '9') ? -1 : 1; });
  }
  // The Projects tree and its first repeating tasks, once per CRM
  function seedProjects() {
    var tree = ensureTree('branch:projects');
    if(state.db.projectsSeeded) return;
    state.db.projectsSeeded = true;
    C.StarterProjects.forEach(function(p) {
      var t = window.NodeOps.newNode(p.title, 'Task', tree), d = today();
      while(new Date(d + 'T00:00:00Z').getUTCDay() !== p.weekday) d = U.advanceDate(d, 1);
      t.repeat = p.repeat; t.due = d; t.repeatDay = +d.slice(8,10);
      tree.children.push(t);
    });
    invalidate();
  }
  // Done, or for a repeating task: on to its next date
  function completeTask(t) {
    if(!t.repeat) { t.status = 'done'; t.doneAt = stamp(); return; }
    var d = t.due || today();
    t.doneLog = (t.doneLog || []).concat(stamp()).slice(-60);
    do {
      d = addPeriod(d, t.repeat);
      if(/[MY]$/.test(t.repeat) && t.repeatDay) { // back to the 31st after a short month
        var last = new Date(Date.UTC(+d.slice(0,4), +d.slice(5,7), 0)).getUTCDate();
        d = d.slice(0,8) + String(Math.min(t.repeatDay, last)).padStart(2, '0');
      }
    } while(d <= today());
    t.due = t.repeat === 'P1D' ? workdayFrom(d) : d;
    t.status = 'open';
  }
  // Version 15.1 starts with a clean task list. Anything filed under a task moves up to its place.
  function upgrade151() {
    var gone = 0;
    (function walk(n) {
      var out = [];
      n.children.forEach(function(c) { walk(c); if(c.template === 'Task') { gone++; out = out.concat(c.children); } else out.push(c); });
      n.children = out;
    })(state.map);
    invalidate();
    households().forEach(function(h) { // a date Jon typed himself holds calls until then
      var d = val(h, 'Next Contact'), o = ensure(h).override;
      if(/^\d{4}-\d\d-\d\d$/.test(d) && d > today() && !o.pausedUntil) o.pausedUntil = d;
    });
    seedProjects();
    state.db.v151 = true;
    state.db.tasksCleared = gone;
    return gone;
  }

  // Top-level trees with no role yet, and how many households wait inside each.
  function unlabelled() {
    var rows = new Map();
    (state.map.children || []).forEach(function(c) {
      if(c.template === 'Sub-Tree' && !labelOf(c) && !hasLabelInside(c)) rows.set(c.id, {node: c, count: 0});
    });
    households().forEach(function(h) {
      if(place(h).branch) return;
      var n = h, p = parentOf(h);
      while(p && p !== state.map) { n = p; p = parentOf(p); }
      var top = n === h ? state.map : n;
      if(!rows.has(top.id)) rows.set(top.id, {node: top, count: 0, root: top === state.map});
      rows.get(top.id).count++;
    });
    return Array.from(rows.values());
  }
  function findTree(label) {
    var out = null;
    window.NodeOps.bfs(state.map, function(n) { if(!out && n.label === label) out = n; });
    return out;
  }
  function addTree(name, label, parent) {
    var t = window.NodeOps.newNode(name, 'Sub-Tree', parent);
    t.label = label;
    parent.children.push(t);
    invalidate();
    return t;
  }
  function ensureTree(label) {
    var t = findTree(label);
    if(t) return t;
    var p = label.split(':');
    if(p[0] === 'branch') return addTree(branchDef(p[1]).name, label, state.map);
    var d = stageDef(p[1]);
    return addTree(d.name, label, d.under ? ensureTree('stage:' + d.under) : ensureTree('branch:' + d.branch));
  }
  function addAllTrees() {
    C.Branches.forEach(function(b) { if(b.key !== 'other') ensureTree('branch:' + b.key); });
    C.Stages.forEach(function(s) { ensureTree('stage:' + s.key); });
  }
  function stageKey(h) {
    var p = place(h);
    return p.stage ? p.stage.key : p.branch ? 'branch_' + p.branch.key : null;
  }
  function stageName(k) {
    if(!k) return 'Not labelled';
    if(k.indexOf('branch_') === 0) return branchDef(k.slice(7)).name;
    var d = stageDef(k);
    if(d.under) return stageDef(d.under).name + ' › ' + d.name;
    return d.branch === 'coi' ? 'COI › ' + d.name : d.name;
  }
  function moveTo(h, label) { reparent(h, ensureTree(label)); }
  // Move a card, with everything under it, to a neat free place under another
  function reparent(h, target) {
    var p = parentOf(h);
    if(p === target) return;
    // In a new tree a card takes the colours of that tree. A tree keeps its own.
    if(h.template !== 'Sub-Tree' && treeOf(p) !== treeOf(target)) window.NodeOps.bfs(h, function(n) { n.bgColor = null; clearFrame(n); });
    p.children = p.children.filter(function(c) { return c !== h; });
    var pos = window.NodeOps.nextChildPos(target, h), dx = pos.x - h.pos.x, dy = pos.y - h.pos.y;
    window.NodeOps.bfs(h, function(n) { if(n.pos) { n.pos.x += dx; n.pos.y += dy; } });
    h.anchored = true; // it moves with its tree, like a card placed by Arrange
    target.children.push(h);
    invalidate();
  }

  // ---------- child cards ----------
  function kids(h, tmpl) { return window.NodeOps.getContactDescendants(h, tmpl); }
  function gapsOf(h) {
    var g = kids(h, 'Gaps')[0];
    if(!g) return [];
    var order = {red: 0, amber: 1, green: 2};
    return (g.slots || []).filter(function(s) { return s && s.code; }).map(function(s) {
      return Object.assign({text: s.text || ''}, C.Gaps.find(function(x) { return x.code === s.code; }) || {code: s.code, name: s.code, priority: 'green'});
    }).sort(function(a, b) {
      return (b.code[0] === 'X') - (a.code[0] === 'X') || order[a.priority] - order[b.priority];
    });
  }
  function meetingEnded(m) { var n = U.calgaryNow(); return (m.end || m.start || '') <= n.date + 'T' + n.time; }
  function meetings(h) { return kids(h, 'Meeting').sort(function(a, b) { return (a.start || '') < (b.start || '') ? -1 : 1; }); }
  function openMeeting(h) { return meetings(h).find(function(m) { return m.status === 'scheduled'; }) || null; }
  function cancelMeeting(m) {
    m.status = 'cancelled'; invalidate();
    var h = window.NodeOps.findParentContact(m.id);
    if(h && place(h).character === 'prospect') restartNow(h);
  }
  function dueTasks(h) { return kids(h, 'Task').filter(function(t) { return t.status !== 'done' && t.status !== 'cancelled' && t.due && t.due <= today(); }); }

  // ---------- counters, all worked out from the log ----------
  function log(id) { return ix().attempts.get(id) || []; }
  function counts(h) {
    var c = ensure(h), l = log(h.id), last = '', ever = 0, since = 0, dark = 0;
    l.forEach(function(a) { if(a.result === 'success' && a.at > last) last = a.at; });
    var base = c.darkResetAt && c.darkResetAt > last ? c.darkResetAt : last;
    l.forEach(function(a) {
      if(a.result !== 'missed') return;
      ever++; if(a.at > last) since++; if(a.at > base) dark++;
    });
    return {since: since, ever: ever, dark: dark, lastSuccess: last};
  }
  function isDark(h) { return place(h).character === 'prospect' && counts(h).dark > cfg().darkEver; }

  // ---------- cadence ----------
  function cadence(h) {
    var o = ensure(h).override, p = place(h);
    if(!p.branch) return 'none';
    return o.profile || (p.stage ? p.stage.cadence : p.branch.cadence);
  }
  function pattern(h) {
    var o = ensure(h).override, d = C.Cadence[cadence(h)];
    if(o.pattern && o.pattern.length) return o.pattern;
    if(d.noPhonePattern && !hasPhone(h)) return d.noPhonePattern;
    return d.pattern || [];
  }
  function every(h) {
    var k = cadence(h);
    if(k === 'social') return ensure(h).override.frequency || C.LegacyFreq[h.freq] || 'P3M';
    return C.Cadence[k].every;
  }
  function freshLadder(sig, next, started) { return {sig: sig, started: !!started, cycle: 1, day: 0, n: 0, tries: 0, next: next}; }
  // Bring a household's ladder in line with its current role and details.
  function sync(h) {
    var c = ensure(h), k = cadence(h), changed = false;
    if(k === 'none') { if(c.cad) { c.cad = null; changed = true; } return changed; }
    var ev = every(h), sig = k + (ev ? '@' + ev : '') + (C.Cadence[k].noPhonePattern && !hasPhone(h) ? '/no-phone' : '') + (c.override.pattern ? '/' + c.override.pattern.join('') : '');
    if(c.cad && c.cad.sig === sig) return false;
    var had = c.cad, last = counts(h).lastSuccess.slice(0,10) || c.estimatedLast || '';
    if(ev && last) c.cad = freshLadder(sig, workdayFrom(maxDate(addPeriod(last, ev), today())), true);
    else if(ev && k === 'check_in') c.cad = freshLadder(sig, workdayFrom(addPeriod(today(), ev)), true);
    else c.cad = freshLadder(sig, had && had.sig.split(/[@\/]/)[0] === k ? maxDate(had.next, today()) : workdayFrom(today()), had && had.started);
    return true;
  }
  function maxDate(a, b) { return a > b ? a : b; }

  function endCycle(h, c) {
    var k = cadence(h), d = C.Cadence[k], t = today();
    c.day = 0; c.n = 0;
    if(d.rests) {
      c.next = workdayFrom(addPeriod(t, d.rests[Math.min(c.cycle - 1, d.rests.length - 1)]));
      c.cycle++;
    } else if(c.tries < d.retries) {
      c.tries++; c.cycle = 2;
      c.next = workdayFrom(addPeriod(t, d.retryAfter));
    } else {
      var a = c.anchor || t;
      do { a = addPeriod(a, every(h)); } while(a <= t);
      c.tries = 0; c.cycle = 1; c.anchor = null; c.next = workdayFrom(a);
    }
  }
  function advance(h, block) {
    var c = h.crm.cad, t = today(), pat = pattern(h);
    if(!c || c.next > t) return;
    c.started = true;
    if(!c.anchor) c.anchor = c.next;
    c.n++;
    c.last = {date: t, block: block};
    if(c.n >= (pat[c.day] || 0)) {
      var d = c.day + 1;
      while(d < pat.length && !pat[d]) d++;
      if(d < pat.length) { c.next = addWorkdays(t, d - c.day); c.day = d; c.n = 0; }
      else endCycle(h, c);
    } else if(block >= cfg().blocks.length - 1) {
      c.next = addWorkdays(t, 1); // no block left today: finish this ladder day tomorrow
    }
  }
  function restartAfter(h, date) {
    sync(h);
    var c = h.crm.cad; if(!c) return;
    var ev = every(h);
    var next = ev ? addPeriod(date, ev) : U.advanceDate(date, cfg().recheckDays);
    h.crm.cad = freshLadder(c.sig, workdayFrom(maxDate(next, today())), true);
  }
  function restartNow(h) { sync(h); if(h.crm.cad) h.crm.cad = freshLadder(h.crm.cad.sig, workdayFrom(today()), true); }

  // ---------- recording ----------
  function stamp() { var n = U.calgaryNow(); return n.date + 'T' + n.time; }
  function push(entry) {
    entry.id = U.uuid();
    entry.at = entry.at || stamp();
    if(entry.block == null) entry.block = blockNow(entry.at.slice(11,16));
    state.db.attempts.push(entry);
    invalidate();
    return entry;
  }
  function recordMiss(h, o) {
    var e = push(Object.assign({hid: h.id, result: 'missed'}, o));
    if(e.at.slice(0,10) === today()) { sync(h); advance(h, blockNow()); }
    return e;
  }
  function recordSuccess(h, o) {
    var before = counts(h).lastSuccess;
    var e = push(Object.assign({hid: h.id, result: 'success'}, o));
    if(e.at >= before) {
      restartAfter(h, e.at.slice(0,10));
      h.fields['Last Contact'] = e.at.slice(0,10);
    }
    return e;
  }
  function removeEntry(id) {
    state.db.attempts = state.db.attempts.filter(function(a) { return a.id !== id; });
    invalidate();
  }
  // Keep a Note's log entry in step with its "I reached them" tick.
  function syncNote(note, source) {
    var h = window.NodeOps.findParentContact(note.id);
    var e = note.entryId && state.db.attempts.find(function(a) { return a.id === note.entryId; });
    if(note.kind === 'contact' && h) {
      if(e && e.hid === h.id) { e.at = note.at; e.channel = note.channel; invalidate(); }
      else {
        if(e) removeEntry(e.id);
        note.entryId = recordSuccess(h, {at: note.at, channel: note.channel, source: source || note.source || 'note', noteId: note.id}).id;
      }
    } else if(e) {
      removeEntry(e.id); note.entryId = null;
      if(h) restartNow(h);
    }
  }

  // ---------- today's plan ----------
  function dayRecord() {
    var t = today(), d = state.db.days;
    if(!d[t]) {
      Object.keys(d).sort().slice(0, -60).forEach(function(k) { delete d[k]; });
      d[t] = {started: 0, goals: [], warm: null};
    }
    return d[t];
  }
  function countsToday() {
    var t = today(), n = 0;
    state.db.attempts.forEach(function(a) { if(a.at.slice(0,10) === t && a.source !== 'migration' && a.source !== 'meeting') n++; });
    return n;
  }
  function why(h) {
    var c = ensure(h), t = today(), k = cadence(h);
    if(!place(h).branch) return 'unlabelled';
    if(k === 'none') return 'none';
    if(isDark(h)) return 'dark';
    if(openMeeting(h)) return 'meeting';
    if(c.override.pausedUntil && c.override.pausedUntil > t) return 'paused';
    if(!hasPhone(h) && !hasEmail(h) && !hasLinkedIn(h)) return 'unreachable';
    if(!c.cad) return 'none';
    if(c.cad.next > t) return 'rest';
    return c.cad.started ? 'due' : 'new';
  }
  function lastAttempt(h) { var l = log(h.id); return l.length ? l[l.length-1].at : ''; }
  function order(a, b) {
    var ta = dueTasks(a).length ? 0 : 1, tb = dueTasks(b).length ? 0 : 1;
    if(ta !== tb) return ta - tb;
    var pa = place(a), pb = place(b), ra = pa.stage ? pa.stage.rank : 0, rb = pb.stage ? pb.stage.rank : 0;
    if(ra !== rb) return rb - ra;
    var aa = aum(a) ? 0 : 1, ab = aum(b) ? 0 : 1;
    if(aa !== ab) return aa - ab;
    var la = lastAttempt(a), lb = lastAttempt(b);
    if(la !== lb) return la < lb ? -1 : 1;
    return displayName(a).localeCompare(displayName(b));
  }
  // Update ladders, stage history and new starts. Returns true if data changed.
  var moves = [];
  function takeMoves() { var m = moves; moves = []; return m; }
  function refresh() {
    var changed = false, t = today();
    households().forEach(function(h) {
      var c = ensure(h);
      if(!h.title || h.title !== displayName(h)) { h.title = displayName(h); }
      var sk = stageKey(h);
      if(sk && c.stage !== sk) {
        state.db.stageLog.push({hid: h.id, from: c.stage || null, to: sk, at: stamp(), migrated: !!c.migrated && !c.stage});
        if(c.stage) { c.highlightUntil = t; moves.push({h: h, from: c.stage, to: sk}); }
        c.stage = sk; c.stageAt = t; changed = true;
      }
      if(sync(h)) changed = true;
    });
    if(isWorkday(t) && startNew(t)) changed = true;
    var queue = households().filter(function(h) { return why(h) === 'new'; }).sort(order);
    households().forEach(function(h) {
      var d = nextContact(h, queue);
      if(val(h, 'Next Contact') !== d) { h.fields['Next Contact'] = d; changed = true; }
    });
    return changed;
  }
  // When the CRM expects the next contact: the booked meeting, else the call plan.
  // Households waiting to start get an estimate from their place in the queue.
  function nextContact(h, queue) {
    var w = why(h), t = today(), next = h.crm.cad && h.crm.cad.next;
    if(w === 'meeting') return openMeeting(h).start.slice(0,10);
    if(w === 'paused') return workdayFrom(next && next > h.crm.override.pausedUntil ? next : h.crm.override.pausedUntil);
    if(w === 'rest') return next;
    if(w === 'due') return workdayFrom(t);
    if(w === 'new') return addWorkdays(t, Math.floor(queue.indexOf(h) / Math.max(1, cfg().newPerDay)) + 1);
    return '';
  }
  // Start new households: the daily number, and more while the day holds
  // fewer attempts than the goal.
  function startNew(t) {
    var changed = false, day = dayRecord(), cf = cfg(), p = plan(), have = p.used + p.planned;
    households().filter(function(h) { return why(h) === 'new'; }).sort(order).forEach(function(h) {
      var need = pattern(h)[0] || 0;
      if((day.started >= cf.newPerDay && have >= cf.dailyMin) || have + need > cf.dailyCap) return;
      h.crm.cad.started = true; h.crm.cad.next = t;
      day.started++; have += need; changed = true;
    });
    return changed;
  }
  function plan() {
    var t = today(), cur = blockNow(), cf = cfg(), used = countsToday();
    var out = {date: t, workday: isWorkday(t), used: used, planned: 0, cap: cf.dailyCap, rows: [], deferred: [], waiting: 0};
    if(!out.workday) return out;
    warmup().forEach(function(w) { out.rows.push(w); out.planned++; });
    households().forEach(function(h) { if(why(h) === 'new') out.waiting++; });
    households().filter(function(h) { return why(h) === 'due'; }).sort(order).forEach(function(h) {
      var c = h.crm.cad, pat = pattern(h), n = pat[c.day] || 1, left = n - c.n;
      if(used + out.planned + left > cf.dailyCap) { out.deferred.push(h); return; }
      out.planned += left;
      var slots = C.BlocksByCount[n] || [0,1,2], b = slots[Math.min(c.n, slots.length - 1)], tried = c.last && c.last.date === t;
      if(tried) b = Math.max(b, c.last.block + 1);
      out.rows.push({type: 'household', h: h, block: Math.min(Math.max(b, cur), cf.blocks.length - 1), late: tried || b < cur, n: c.n + 1, of: n});
    });
    out.rows.forEach(function(r, i) { r.i = i; });
    out.rows.sort(function(a, b) {
      return a.block - b.block || (b.warm ? 1 : 0) - (a.warm ? 1 : 0) || (a.late ? 1 : 0) - (b.late ? 1 : 0) || a.i - b.i;
    });
    return out;
  }
  // People of one kind who aren't on today's list, soonest first
  function upcoming(character) {
    return households().filter(function(h) { return place(h).character === character && ['rest','new','meeting','paused'].indexOf(why(h)) !== -1; })
      .sort(function(a, b) { return val(a, 'Next Contact') < val(b, 'Next Contact') ? -1 : val(a, 'Next Contact') > val(b, 'Next Contact') ? 1 : order(a, b); });
  }
  // What this contact is for, and how to make it.
  function advice(h) {
    var p = place(h), m = missing(h), goal, channel;
    if(!hasPhone(h)) { goal = 'Get a phone number'; channel = hasEmail(h) ? 'email' : 'linkedin'; }
    else {
      goal = p.stage && p.stage.goal ? p.stage.goal : 'Stay in touch';
      var l = log(h.id).filter(function(a) { return a.at.slice(0,10) === today() && a.result === 'missed'; });
      channel = l.length % 2 ? 'text' : 'phone';
    }
    var rest = m.filter(function(x) { return x !== 'phone'; });
    return {goal: goal, channel: channel, ask: rest};
  }

  // ---------- Salesforce clients ----------
  function clientKey(c) { return (c.email || c.name || '').trim().toLowerCase(); }
  function clientInfo(c) {
    var k = clientKey(c), l = log(k), last = c.phoneTouch || '', t = today(), missed = '', tries = 0;
    l.forEach(function(a) {
      var d = a.at.slice(0,10);
      if(a.result === 'success' && d > last) last = d;
      if(a.result === 'missed' && d > missed) missed = d;
      if(d === t) tries++;
    });
    var iv = C.Segments[c.segment], due = !iv ? null : last ? addPeriod(last, iv) : '';
    return {key: k, last: last, due: due, isDue: due !== null && due <= t, missed: missed, tries: tries,
      reviewLate: !!c.reviewTouch && addPeriod(c.reviewTouch, 'P1Y') < t,
      doneToday: l.some(function(a) { return a.result === 'success' && a.at.slice(0,10) === t; })};
  }
  function clients() { return (state.db.clients && state.db.clients.rows) || []; }
  function warmup() {
    var list = clients(); if(!list.length) return [];
    var day = dayRecord(), cf = cfg(), t = today(), byKey = {};
    list.forEach(function(c) { byKey[clientKey(c)] = c; });
    if(!day.warm) {
      var recent = t; for(var i = 0; i < 5; i++) { do { recent = U.advanceDate(recent, -1); } while(!isWorkday(recent)); }
      // Picked once a day. After a new CSV, clients already called today still count.
      var all = list.map(function(c) { return {c: c, i: clientInfo(c)}; }), done = all.filter(function(x) { return x.i.doneToday; }).length;
      var soon = U.advanceDate(t, 14), open = all.filter(function(x) { return x.i.due !== null && !x.i.doneToday; });
      var due = open.filter(function(x) { return x.i.isDue; }).sort(function(a, b) {
        if(!a.i.tries !== !b.i.tries) return a.i.tries ? -1 : 1;
        var ma = a.i.missed >= recent && a.i.missed > a.i.last ? 1 : 0, mb = b.i.missed >= recent && b.i.missed > b.i.last ? 1 : 0;
        return ma - mb || (a.i.last < b.i.last ? -1 : a.i.last > b.i.last ? 1 : 0);
      });
      var next = open.filter(function(x) { return !x.i.isDue && x.i.due <= soon; }).sort(function(a, b) { return a.i.due < b.i.due ? -1 : a.i.due > b.i.due ? 1 : 0; });
      var picked = due.slice(0, Math.max(0, cf.clientsMax - done));
      picked = picked.concat(next.slice(0, Math.max(0, cf.clientsMin - done - picked.length)));
      day.warm = picked.map(function(x) { return x.i.key; });
    }
    var cur = blockNow();
    return day.warm.slice(0, cf.clientsMax).map(function(k) { return byKey[k]; }).filter(Boolean).map(function(c) {
      var inf = clientInfo(c);
      if(inf.doneToday || inf.tries >= cf.clientMaxAttemptsPerDay) return null;
      var l = log(inf.key).filter(function(a) { return a.at.slice(0,10) === t; }), b = l.length ? Math.max(cur, l[l.length-1].block + 1) : cur;
      if(b >= cf.blocks.length) return null;
      return {type: 'client', client: c, info: inf, block: b, warm: !l.length, late: !!l.length, n: inf.tries + 1, of: cf.clientMaxAttemptsPerDay};
    }).filter(Boolean);
  }
  function linkedHousehold(c) {
    if(!c.email) return null;
    var e = c.email.toLowerCase();
    return households().find(function(h) {
      var s = place(h).stage;
      return s && s.counts === 'won' && people(h).some(function(p) { return (p.email || '').toLowerCase() === e; });
    }) || null;
  }

  // ---------- flags and totals ----------
  function stuck(h) {
    var c = ensure(h), s = place(h).stage;
    if(!s || !s.limit || !c.stageAt) return null;
    if(s.key === 'lead' && c.cad && c.cad.started && c.cad.cycle > 1 && c.cad.next > today()) return null;
    var d = s.limitWork ? workdaysBetween(c.stageAt, today()) : U.daysBetween(c.stageAt, today());
    return d > s.limit ? {days: d, limit: s.limit} : null;
  }
  function needsSalesforce(h) {
    var c = ensure(h), s = place(h).stage;
    return !!s && s.key === 'client' && !c.sfExportedAt && !c.sfDismissed;
  }
  function totals(node) {
    var t = {potential: 0, large: 0, won: 0};
    window.NodeOps.bfs(node, function(n) {
      if(!isHousehold(n)) return;
      var s = place(n).stage; if(!s || !s.counts) return;
      var a = aum(n); t[s.counts] += a;
      if(s.counts === 'potential' && n.crm.large) t.large += a;
    });
    return t;
  }

  // The whole household, in plain keys. Used by every export.
  function record(h) {
    var p = place(h), c = ensure(h), n = counts(h), a = aum(h), fe = fee(a), other = {};
    var used = ['First Name','Last Name','Email','Cell Number','Phone','LinkedIn','Birthday','Occupation','Employer','AUM','Lead Source','Tags'];
    Object.keys(h.fields).forEach(function(k) { if(used.indexOf(k) === -1 && String(h.fields[k]).trim()) other[k] = h.fields[k]; });
    var src = C.LeadSources.find(function(s) { return s[0] === c.leadSource; });
    return {
      guid: h.id, names: displayName(h),
      people: people(h).map(function(q) { var o = {}; Object.keys(q).forEach(function(k) { if(q[k]) o[k] = q[k]; }); return o; }),
      household_type: c.type || null, owner: c.owner || 'jon', large_prospect: !!c.large, relationship_tier: h.status || null,
      lead_source: src && src[0] ? src[1] : (h.fields['Lead Source'] || null),
      character: p.character, branch: p.branch ? p.branch.name : null, stage: stageName(stageKey(h)), stage_since: c.stageAt || null,
      stage_goal: p.stage ? p.stage.goal || null : null,
      aum: a || null, aum_label: p.stage && p.stage.counts === 'won' ? 'AUM' : 'Potential AUM',
      estimated_annual_fee: a ? Math.round(fe.amount) : null, below_minimum: fe.belowMinimum,
      attempts_since_last_success: n.since, attempts_ever: n.ever, last_success: n.lastSuccess || null, next_contact: val(h, 'Next Contact') || null, dark: isDark(h), stuck: stuck(h),
      cadence: {profile: C.Cadence[cadence(h)].name, status: why(h), cycle: c.cad ? c.cad.cycle : null, next: c.cad ? c.cad.next : null},
      missing: missing(h), tags: h.fields['Tags'] || '', other_details: other,
      gaps: gapsOf(h).map(function(g) { return {code: g.code, name: g.name, priority: g.priority, solved_in: g.solved, notes: g.text}; }),
      meetings: meetings(h).map(function(m) { return {id: m.id, title: m.title, start: m.start, end: m.end, type: m.mtype, status: m.status, location: m.location || ''}; }),
      tasks: kids(h, 'Task').map(function(t) { return {id: t.id, title: t.title, due: t.due, repeats: t.repeat || null, status: t.status, notes: t.notes}; }),
      notes: notesOf(h).map(function(x) { return {id: x.id, at: x.at, kind: x.kind === 'contact' ? 'contact' : 'for information only', channel: x.channel || null, title: x.title, text: x.notes}; }),
      attempts: log(h.id).map(function(x) { return {at: x.at, channel: x.channel || null, result: x.result, notes: x.notes || ''}; }),
      stage_history: state.db.stageLog.filter(function(s) { return s.hid === h.id; }).map(function(s) { return {at: s.at, from: s.from && stageName(s.from), to: stageName(s.to)}; })
    };
  }
  function notesOf(h) { return kids(h, 'Note').sort(function(a, b) { return (a.at || '') < (b.at || '') ? 1 : -1; }); }

  return {
    emptyDb: emptyDb, cfg: cfg, invalidate: invalidate, isHousehold: isHousehold, households: households, byId: byId, parentOf: parentOf,
    isWorkday: isWorkday, workdayFrom: workdayFrom, addWorkdays: addWorkdays, addPeriod: addPeriod, blockNow: blockNow, stamp: stamp,
    ensure: ensure, people: people, hasPhone: hasPhone, hasEmail: hasEmail, displayName: displayName, aum: aum, fee: fee, missing: missing,
    labelOf: labelOf, labelName: labelName, place: place, placeUnder: placeUnder, unlabelled: unlabelled, findTree: findTree, addAllTrees: addAllTrees,
    stageKey: stageKey, stageName: stageName, moveTo: moveTo, reparent: reparent, takeMoves: takeMoves, pickedFrame: pickedFrame, treeColor: treeColor, setTreeColor: setTreeColor, clearFrame: clearFrame, stageDef: stageDef, isProject: isProject, projectTasks: projectTasks, seedProjects: seedProjects, completeTask: completeTask, upgrade151: upgrade151,
    cancelMeeting: cancelMeeting, upcoming: upcoming, restartAfter: restartAfter, ensureTree: ensureTree, gapsOf: gapsOf, meetings: meetings, meetingEnded: meetingEnded, openMeeting: openMeeting,
    dueTasks: dueTasks, notesOf: notesOf, log: log, counts: counts, isDark: isDark, cadence: cadence, pattern: pattern, every: every,
    restartNow: restartNow, recordMiss: recordMiss, recordSuccess: recordSuccess, removeEntry: removeEntry, syncNote: syncNote, push: push,
    dayRecord: dayRecord, countsToday: countsToday, why: why, order: order, refresh: refresh, plan: plan, advice: advice,
    clientKey: clientKey, clientInfo: clientInfo, clients: clients, linkedHousehold: linkedHousehold, stuck: stuck,
    needsSalesforce: needsSalesforce, totals: totals, record: record
  };
})();
