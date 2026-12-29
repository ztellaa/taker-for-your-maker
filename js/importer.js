// Turns any save from an earlier version (v12 to v14, or a bare map) into the
// v15 structure. convert() never changes what it is given and writes nothing:
// it returns the new map, the new logs and a report for Jon to approve.
window.Importer = (function() {
  var U = window.Utils, C = window.CrmConfig;
  var CONTACTS = ['Contact','Client','COI','Opportunity','Household'];
  var CHANNEL = {calls: 'phone', linkedin: 'linkedin', emails: 'email', Call: 'phone', LinkedIn: 'linkedin', Email: 'email'};

  function looksLikeSave(d) {
    var m = d && (d.map || d);
    return !!(m && typeof m === 'object' && m.id && (m.title !== undefined) && Array.isArray(m.children));
  }
  function isV15(d) { return !!(d && d.app === 'scwm-crm' && d.map && d.db); }

  function field(n, k) { return String((n.fields && n.fields[k]) || '').trim(); }
  function hasPerson(n) {
    return ['First Name','Last Name','Email','Cell Number','Phone','LinkedIn','AUM','Employer'].some(function(k) { return field(n, k); }) || !!(n.notes || '').trim();
  }
  function iso(ms) { return ms ? new Date(ms).toISOString().slice(0,10) : U.today(); }

  function convert(input) {
    var raw = JSON.parse(JSON.stringify(input.map || input));
    var savedAt = iso(input.createdAt), db = window.CRM.emptyDb();
    var rep = {version: String(input.version || 'unknown'), savedAt: savedAt, before: {}, after: {}, notes: [], lists: {}};
    var add = function(l, t) { (rep.lists[l] = rep.lists[l] || []).push(t); };
    var seen = new Set(), moved = [];
    var acct = {household: 0, note: 0, dropped: 0, entry: 0, folder: 0};

    function id(n) {
      if(!n.id || seen.has(n.id)) { var o = n.id; n.id = U.uuid(); if(o) add('Cards that shared an ID and were given a new one', n.title || o); }
      seen.add(n.id);
    }
    function base(n) {
      id(n);
      n.fields = n.fields || {}; n.children = Array.isArray(n.children) ? n.children.filter(Boolean) : [];
      n.notes = n.notes || ''; n.title = n.title || 'Untitled';
      ['collapsed','highlight','anchored'].forEach(function(k) { n[k] = !!n[k]; });
      n.proxyHighlight = false;
    }
    function note(title, text, at, parent, extra) {
      var x = window.NodeOps.newNode(title, 'Note', parent);
      x.notes = text; x.at = at + 'T12:00'; x.source = 'migration';
      Object.assign(x, extra || {});
      parent.children.push(x);
      return x;
    }
    // Fields a converted card no longer has a place for are kept, word for word.
    function leftovers(n, skip) {
      return Object.keys(n.fields).filter(function(k) { return k !== 'Tags' && skip.indexOf(k) === -1 && String(n.fields[k]).trim(); })
        .map(function(k) { return k + ': ' + n.fields[k]; }).join('\n');
    }

    function household(n, old) {
      acct.household++;
      n.template = 'Household';
      if(old !== 'Contact' && old !== 'Household') n.oldType = old;
      var f = n.fields, c = n.crm = {createdAt: savedAt, migrated: true, override: {}};
      n.people = n.people || [];
      if(f['Activity Offset'] && !n.freq) {
        var off = parseInt(f['Activity Offset'], 10);
        n.freq = off <= 30 ? 'monthly' : off <= 90 ? 'quarterly' : off <= 182 ? 'biannually' : 'annually';
      }
      if(f['Client ID'] && f['Client ID'] !== n.id) f['Previous Client ID'] = f['Client ID'];
      delete f['Client ID'];
      var t = C.LeadSources.find(function(s) { return s[0] && s[1].toLowerCase() === field(n, 'Lead Source').toLowerCase(); });
      c.leadSource = t ? t[0] : field(n, 'Lead Source') ? 'other' : '';
      if(!(field(n, 'First Name') || field(n, 'Last Name')) && n.title && ['Contact','New Contact','Untitled'].indexOf(n.title) === -1) c.displayName = n.title;
      if(f['Last Contact']) { f['Last Contact'] = U.normalizeDate(f['Last Contact']); c.estimatedLast = f['Last Contact']; }
      if(f['Next Contact']) {
        f['Next Contact'] = U.normalizeDate(f['Next Contact']);
        if(f['Next Contact'] > U.today()) { c.override.pausedUntil = f['Next Contact']; add('Waiting for their Next Contact date', n.title + ' (' + U.formatDateDisplay(f['Next Contact']) + ')'); }
      }
      n._bio = n.notes; n.notes = '';
    }

    function task(n, old, owner) {
      var channel = CHANNEL[field(n, 'Channel')] || '', touch = '', status = n.status;
      if(old === 'Touch') {
        touch = field(n, 'Touch Type'); channel = CHANNEL[touch] || '';
        status = field(n, 'Status') === 'Completed' ? 'done' : 'todo';
      }
      var done = status === 'done', at = U.normalizeDate(n.due || '') || savedAt;
      if(done && owner && (channel || touch) && !n.children.length) {
        var extra = leftovers(n, ['Channel','Touch Type','Status']);
        var text = [n.title, n.notes, extra, touch && !channel ? 'Touch type: ' + touch : ''].filter(Boolean).join('\n');
        if(n.successful) {
          acct.note++;
          n.template = 'Note'; n.kind = 'contact'; n.channel = channel || 'in_person'; n.at = at + 'T12:00'; n.source = 'migration'; n.revisions = [];
          n.notes = [n.notes, extra].filter(Boolean).join('\n'); n.status = ''; n.due = '';
          n.entryId = U.uuid();
          db.attempts.push({id: n.entryId, hid: owner.id, at: n.at, block: 0, channel: n.channel, result: 'success', source: 'migration', noteId: n.id});
          return true;
        }
        acct.entry++;
        db.attempts.push({id: n.id, hid: owner.id, at: at + 'T12:00', block: 0, channel: channel || null, result: 'unknown', source: 'migration', notes: text});
        return false; // the card becomes a line in the household's history
      }
      // Jon's rule for 15.1: old tasks are left behind. They stay in the old save.
      acct.dropped++;
      add('Old tasks left out', n.title + (owner ? ' (' + owner.title + ')' : '') + (done ? ', done' : n.due ? ', due ' + U.formatDateDisplay(U.normalizeDate(n.due)) : ''));
      return false;
    }

    // Returns the cards that should stand in this card's place.
    function walk(n, owner) {
      base(n);
      var old = n.template || (owner ? 'Note' : 'Contact');
      rep.before[old] = (rep.before[old] || 0) + 1;
      var kids = n.children, keep = true, out = [n], me = owner;
      n.children = [];
      if(CONTACTS.indexOf(old) !== -1) {
        if(owner) add('Possible pairs: contacts that sat under another contact', n.title + ' was under ' + owner.title);
        household(n, old); me = n;
      } else if(old === 'Task' || old === 'Touch' || old === 'Recurring Contact') {
        n.children = kids; keep = task(n, old, owner); n.children = [];
        if(!keep) out = [];
      } else if(old === 'Note') {
        acct.note++; n.kind = 'info'; n.at = (U.normalizeDate(n.due || '') || savedAt) + 'T12:00'; n.source = 'migration'; n.revisions = [];
        var xf = leftovers(n, []); if(xf) n.notes += (n.notes ? '\n' : '') + xf;
      } else if(old === 'Sub-Tree') {
        acct.folder++; n.template = 'Sub-Tree';
      } else {
        acct.note++;
        add('Cards of a type that no longer exists, kept as notes', n.title + ' (' + old + ')');
        n.notes = ['Was a ' + old + ' card.', n.notes, leftovers(n, [])].filter(Boolean).join('\n');
        n.template = 'Note'; n.kind = 'info'; n.at = savedAt + 'T12:00'; n.source = 'migration'; n.revisions = [];
      }
      delete n.fields['Channel']; delete n.fields['Touch Type'];
      var target = keep ? n : null;
      kids.forEach(function(k) {
        var res = walk(k, me);
        res.forEach(function(r) {
          // A household can't sit inside another household: it moves up beside it.
          if(r.template === 'Household' && me) out.push(r);
          else if(target) target.children.push(r);
          else out.push(r);
        });
      });
      if(n._bio && n._bio.trim()) {
        if(!n.children.length) n.collapsed = true; // don't crowd the map with new cards
        note('Legacy bio', n._bio, savedAt, n);
      }
      delete n._bio;
      return out;
    }

    // The old root card stays the root. If it held a real person, that person
    // also becomes a household under it.
    base(raw);
    var rootOld = raw.template || 'Contact', person = null;
    if(CONTACTS.indexOf(rootOld) !== -1 && hasPerson(raw)) {
      person = {title: raw.title, template: rootOld, status: raw.status, due: '', notes: raw.notes, fields: raw.fields, freq: raw.freq || '',
        color: raw.color, bgColor: raw.bgColor, children: [], pos: {x: raw.pos ? raw.pos.x + 300 : 300, y: raw.pos ? raw.pos.y - 160 : -160}};
      raw.fields = {}; raw.notes = '';
      rep.notes.push('The root card held a person\'s details, so "' + raw.title + '" was also added as a household.');
    }
    rep.before['Root'] = 1;
    var kids = raw.children; raw.children = [];
    raw.template = 'Sub-Tree'; raw.isRoot = true; raw.status = ''; raw.freq = '';
    if(person) kids = [person].concat(kids);
    kids.forEach(function(k) { raw.children = raw.children.concat(walk(k, null)); });
    if(person) rep.before[rootOld]--;

    // Common fields on every card
    window.NodeOps.bfs(raw, function(n, p) {
      if(!n.color) n.color = window.NodeOps.defaultColorForTemplate(n.template);
      if(!n.pos) n.pos = {x: ((p && p.pos) || {x: 0}).x + 300, y: ((p && p.pos) || {y: 0}).y + (p ? p.children.indexOf(n) * 100 : 0)};
      if(n.status == null) n.status = '';
      if(n.freq == null) n.freq = '';
      ['analyticsLogged','completionCounted','successful','lastTaskCompletedDate','colorIsCustom'].forEach(function(k) {
        if(k !== 'colorIsCustom') delete n[k];
      });
      window.NodeOps.ensureTags(n);
    });

    // Review lists
    var hs = [], emails = {}, names = {}, last = {};
    window.NodeOps.bfs(raw, function(n) { if(n.template === 'Household') hs.push(n); });
    hs.forEach(function(h) {
      var e = field(h, 'Email').toLowerCase(), nm = (field(h, 'First Name') + ' ' + field(h, 'Last Name')).trim().toLowerCase(), ln = field(h, 'Last Name').toLowerCase();
      if(e) (emails[e] = emails[e] || []).push(h.title);
      if(nm) (names[nm] = names[nm] || []).push(h.title);
      if(ln) (last[ln] = last[ln] || []).push(h.title);
      var v = window.Validation.validateNode(h);
      Object.keys(v.errors).forEach(function(k) { add('Details to check (kept as they are)', h.title + ': ' + k + ' "' + h.fields[k] + '"'); });
      if(!field(h, 'Cell Number') && !field(h, 'Phone')) add('No phone number', h.title);
      if(h.oldType === 'COI') add('Marked COI in an older version', h.title);
    });
    Object.keys(emails).forEach(function(k) { if(emails[k].length > 1) add('Same email on more than one contact', emails[k].join(', ') + ' (' + k + ')'); });
    Object.keys(names).forEach(function(k) { if(names[k].length > 1) add('Same name on more than one contact', names[k].join(', ')); });
    Object.keys(last).forEach(function(k) { if(last[k].length > 1) add('Possible pairs: same surname', last[k].join(', ')); });

    // Count what came out and check it against what went in
    window.NodeOps.bfs(raw, function(n) { if(n !== raw) rep.after[n.template] = (rep.after[n.template] || 0) + 1; });
    var bios = 0;
    window.NodeOps.bfs(raw, function(n) { if(n.template === 'Note' && n.title === 'Legacy bio' && n.source === 'migration') bios++; });
    rep.history = {unknown: acct.entry, successes: db.attempts.filter(function(a) { return a.result === 'success'; }).length};
    rep.bios = bios; rep.dropped = acct.dropped;
    var went = Object.keys(rep.before).filter(function(k) { return k !== 'Root'; }).reduce(function(s, k) { return s + rep.before[k]; }, 0) + (person ? 1 : 0);
    var came = Object.keys(rep.after).reduce(function(s, k) { return s + rep.after[k]; }, 0) - bios + acct.entry + acct.dropped;
    rep.inCount = went; rep.outCount = came; rep.ok = went === came;
    db.migratedAt = U.today();
    db.v152 = false; // its cards still need room for the larger trees
    return {map: raw, db: db, report: rep};
  }

  // The weekly Analytics boxes live only in this browser, never in a save.
  function legacyWeekly() {
    var out = {};
    for(var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if(k && k.indexOf('bd_week_') === 0) { try { out[k] = JSON.parse(localStorage.getItem(k)); } catch(e) {} }
    }
    return Object.keys(out).length ? out : null;
  }

  function reportText(r) {
    var l = ['Import report', 'Save version: ' + r.version, 'Saved: ' + r.savedAt, '', 'Cards before'];
    Object.keys(r.before).forEach(function(k) { l.push('  ' + k + ': ' + r.before[k]); });
    l.push('', 'Cards after'); Object.keys(r.after).forEach(function(k) { l.push('  ' + k + ': ' + r.after[k]); });
    l.push('  History lines, result unknown: ' + r.history.unknown, '  Old tasks left out: ' + r.dropped, '', 'Check: ' + r.inCount + ' cards in, ' + r.outCount + ' accounted for. ' + (r.ok ? 'OK' : 'DOES NOT MATCH'));
    r.notes.forEach(function(n) { l.push('', n); });
    Object.keys(r.lists).forEach(function(k) { l.push('', k + ' (' + r.lists[k].length + ')'); r.lists[k].forEach(function(x) { l.push('  ' + x); }); });
    return l.join('\r\n');
  }

  return {looksLikeSave: looksLikeSave, isV15: isV15, convert: convert, legacyWeekly: legacyWeekly, reportText: reportText};
})();
