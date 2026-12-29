// The weekly Salesforce client list. It replaces the list used for warm-up
// calls and never creates cards.
window.Clients = (function() {
  var CRM = window.CRM, U = window.Utils, esc = U.esc, state = window.AppState, dom = window.DOM;
  var HEAD = ['Segment','Profile Name','Market Value CAD Currency','Market Value CAD','Review Last Touch','Phone Last Touch','Phone','Preferred Email'];

  // YYYY-MM-DD, as Salesforce writes it. The older DD/MM/YYYY still works.
  // '' when blank, null when it is neither.
  function date(s) {
    s = s.trim(); if(!s) return '';
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s), old = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    if(!m && old) m = [s, old[3], old[2], old[1]];
    if(!m) return null;
    var iso = m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0'), d = new Date(iso + 'T00:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0,10) === iso ? iso : null;
  }
  function parse(text) {
    var rows = U.parseCSV(text.replace(/^\ufeff/, '')), out = {rows: [], review: [], blank: 0, read: 0};
    var head = (rows.shift() || []).map(function(h) { return h.trim().toLowerCase(); });
    var at = HEAD.map(function(h) { return head.indexOf(h.toLowerCase()); });
    var gone = HEAD.filter(function(h, i) { return at[i] === -1; });
    if(gone.length) return {error: 'This isn\'t the Salesforce client list. Missing columns: ' + gone.join(', ')};
    var seen = {};
    rows.forEach(function(r, n) {
      var v = at.map(function(i) { return (r[i] || '').trim(); });
      if(!v.join('')) { out.blank++; return; }
      out.read++;
      var line = 'Row ' + (n + 2) + ', ' + (v[1] || 'no name') + ': ', seg = Object.keys(window.CrmConfig.Segments).find(function(k) { return k.toLowerCase() === v[0].toLowerCase(); });
      var rv = date(v[4]), ph = date(v[5]), money = v[3].replace(/[$,\s]/g, '');
      if(!v[1] && !v[7]) { out.review.push(line + 'no name or email. Left out.'); return; }
      if(rv === null || ph === null) { out.review.push(line + 'a date isn\'t YYYY-MM-DD (' + (rv === null ? v[4] : v[5]) + '). Left out.'); return; }
      if((ph && ph > U.today()) || (rv && rv > U.today())) out.review.push(line + 'has a last-touch date in the future. Kept, please check it.');
      var c = {segment: seg || v[0], name: v[1] || v[7], marketValue: money && !isNaN(money) ? parseFloat(money) : null, reviewTouch: rv, phoneTouch: ph, phone: v[6], email: v[7]};
      var k = CRM.clientKey(c);
      if(seen[k]) { out.review.push(line + 'same email or name as "' + seen[k] + '". Left out.'); return; }
      seen[k] = c.name;
      if(!seg) out.review.push(line + 'segment "' + v[0] + '" isn\'t Top, A, B, C or D. Listed, but no warm-up calls.');
      out.rows.push(c);
    });
    return out;
  }

  function open() { dom.clientsFile.click(); }
  function preview(name, text) {
    var p = parse(text);
    if(p.error) { alert(p.error); return; }
    if(!p.rows.length) { alert('There are no clients in this file.'); return; }
    var bySeg = {}; p.rows.forEach(function(c) { bySeg[c.segment || 'blank'] = (bySeg[c.segment || 'blank'] || 0) + 1; });
    var due = p.rows.filter(function(c) { return CRM.clientInfo(c).isDue; }).length, late = p.rows.filter(function(c) { return CRM.clientInfo(c).reviewLate; }).length;
    window.Popup.open('Import client list', '<p>' + p.read + ' clients read, ' + p.rows.length + ' to import, ' + (p.read - p.rows.length) + ' left out. ' + p.blank + ' blank rows skipped.</p><p class="muted">' +
      Object.keys(bySeg).map(function(k) { return esc(k) + ': ' + bySeg[k]; }).join(' · ') + '<br>' + due + ' due for a call · ' + late + ' with a last review over a year ago</p>' +
      (state.db.clients ? '<p class="muted">This replaces the list from ' + U.formatDateDisplay(state.db.clients.importedAt) + '. Calls you logged since then are kept.</p>' : '') +
      (p.review.length ? '<h4>To look at</h4>' + p.review.map(function(x) { return '<div class="bio-line">' + esc(x) + '</div>'; }).join('') : ''), [
      ['Cancel', '', window.Popup.close],
      ['Import', 'accent', function() {
        window.UndoManager.capture('edit', {});
        state.db.clients = {importedAt: U.today(), file: name, rows: p.rows, review: p.review};
        CRM.invalidate(); CRM.dayRecord().warm = null;
        window.FilePersistence.saveFile('imports/salesforce/' + U.today() + '-' + U.sanitize(name.replace(/\.csv$/i, '')) + '.csv', text);
        window.Storage.markDirty(); window.Popup.close(); window.Render.renderMindMap(); window.Render.buildList();
        window.TouchTracker.showToast('Client list imported: ' + p.rows.length + ' clients.');
      }]
    ]);
  }

  function listHtml() {
    var cs = CRM.clients();
    if(!cs.length) return '<p class="muted foot">No client list yet. Use <b>Clients CSV</b> in the toolbar.</p>';
    var rows = cs.map(function(c) { return {c: c, i: CRM.clientInfo(c)}; }).sort(function(a, b) { return (b.i.reviewLate - a.i.reviewLate) || ((a.i.due || '9') < (b.i.due || '9') ? -1 : 1); });
    return '<div class="block-head"><h3>Client list</h3><span class="muted">' + cs.length + ' clients · imported ' + U.formatDateDisplay(state.db.clients.importedAt) + ' · reviews are yours, not Kiran\'s</span></div>' + rows.map(function(x) {
      var h = CRM.linkedHousehold(x.c);
      return '<div class="row"><div class="grow"><div class="title">' + esc(x.c.name) + ' <span class="chip">' + esc(x.c.segment || 'no segment') + '</span>' + (x.i.reviewLate ? ' <span class="chip late">Review overdue</span>' : '') + (h ? ' <span class="chip role">Card: ' + esc(CRM.displayName(h)) + '</span>' : '') + '</div><div class="crumbs">' +
        [x.c.phone, x.c.email, x.c.marketValue ? '$' + Math.round(x.c.marketValue).toLocaleString('en-CA') : ''].filter(Boolean).map(esc).join(' · ') + '<br>Last call: ' + (x.i.last ? U.formatDateDisplay(x.i.last) : 'never') + ' · next: ' + (x.i.due === null ? 'none' : x.i.isDue ? 'due now' : U.formatDateDisplay(x.i.due)) + ' · last review: ' + (x.c.reviewTouch ? U.formatDateDisplay(x.c.reviewTouch) : 'unknown') + '</div></div><div class="right"><button class="btn small" type="button" data-w="client" data-id="' + esc(x.i.key) + '">Attempt</button></div></div>';
    }).join('');
  }

  function init() {
    dom.clientsBtn.onclick = open;
    dom.clientsFile.onchange = function() {
      var f = dom.clientsFile.files[0]; if(!f) return;
      f.text().then(function(t) { preview(f.name, t); });
      dom.clientsFile.value = '';
    };
  }
  return {init: init, open: open, parse: parse, preview: preview, listHtml: listHtml};
})();
