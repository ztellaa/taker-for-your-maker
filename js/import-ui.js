// Opening a save from an older version: a dry-run report first, and nothing
// changes until Jon presses Migrate.
window.ImportUI = (function() {
  var U = window.Utils, esc = U.esc, state = window.AppState;

  function open(data, name) {
    var r;
    try { r = window.Importer.convert(data); }
    catch(e) { console.error(e); alert('"' + name + '" could not be read as a CRM save. Nothing was changed.\n\n' + e.message); return; }
    var p = r.report, S = window.Storage, weekly = window.Importer.legacyWeekly();
    function table(o) { return '<table>' + Object.keys(o).map(function(k) { return '<tr><td>' + esc(k) + '</td><td>' + o[k] + '</td></tr>'; }).join('') + '</table>'; }
    var html = '<p>This is a dry run. <b>Nothing has been changed yet.</b> The file you opened is never edited.</p>' +
      '<div class="callout ' + (p.ok ? 'good' : 'bad') + '">' + (p.ok ? 'Every card is accounted for: ' + p.inCount + ' in, ' + p.outCount + ' out.' : 'The counts do not match: ' + p.inCount + ' in, ' + p.outCount + ' out. Please don\'t migrate. Send Claude the downloaded report.') + '</div>' +
      '<p class="muted">Version ' + esc(p.version) + ', saved ' + U.formatDateDisplay(p.savedAt) + '</p>' +
      '<div class="grid2 report"><div><h4>Cards in the old save</h4>' + table(p.before) + '</div><div><h4>Cards after</h4>' + table(p.after) +
      '<p class="muted">' + [p.history.unknown ? p.history.unknown + ' logged touches kept as history lines, result unknown' : '', p.history.successes ? p.history.successes + ' successful touches kept as contact notes' : '', p.dropped ? p.dropped + ' old tasks left out. They stay in the old save' : '', p.bios ? p.bios + ' of the notes hold the old contact notes ("Legacy bio")' : '', weekly ? Object.keys(weekly).length + ' weeks of Analytics numbers kept in the save' : ''].filter(Boolean).join('.<br>') + '</p></div></div>' +
      p.notes.map(function(n) { return '<p>' + esc(n) + '</p>'; }).join('') +
      '<h4>To look at</h4>' + (Object.keys(p.lists).map(function(k) { return '<details class="bio"><summary>' + esc(k) + ' (' + p.lists[k].length + ')</summary>' + p.lists[k].map(function(x) { return '<div class="bio-line">' + esc(x) + '</div>'; }).join('') + '</details>'; }).join('') || '<p class="muted">Nothing.</p>') +
      (state.pristine ? '' : '<p>Migrating replaces what is open now (' + S.countHouseholds(state.map) + ' households), after a permanent backup.</p>') +
      '<p class="muted">Next, you will say which of your trees is Prospecting, COI, Social and so on. No calls are planned until you do.</p>';
    var buttons = [
      ['Download report', '', function() { S.download('import-report-' + U.today() + '.txt', window.Importer.reportText(p), 'text/plain'); }],
      ['Cancel', '', window.Popup.close]
    ];
    if(p.ok) buttons.push(['Migrate', 'accent', function() { migrate(data, name, r, weekly); }]);
    window.Popup.open('Import "' + name + '"', html, buttons, true);
  }

  async function migrate(data, name, r, weekly) {
    var S = window.Storage, FP = window.FilePersistence;
    if(!(await S.protect('before-import'))) return;
    // Keep the old save itself, exactly as it was read
    if(FP.isConnected() && !(await FP.snapshotPermanent(data, 'original')) && !confirm('A copy of the old save could not be put in the CRM folder. Continue? The file you opened is untouched.')) return;
    r.db.legacyWeekly = weekly;
    r.db.imports.push({at: window.CRM.stamp(), file: name, report: r.report});
    S.applyV15({map: r.map, db: r.db, mapBgColor: data.mapBgColor || null, savedAt: Date.now()});
    window.CRM.seedProjects(); S.markDirty(); S.refreshAll();
    window.Popup.close();
    await S.settled();
    window.TouchTracker.showToast('Migrated ' + S.countHouseholds(state.map) + ' households.');
    if(window.CRM.unlabelled().length) window.Worklist.openRoles();
  }

  // Older saves this program can see: in the connected folder, and in this browser
  async function find() {
    var found = await window.FilePersistence.findOldSaves(), b = window.Storage.oldBrowserSave();
    if(b) found.push({name: 'Copy saved in this browser by the old version', data: b, at: b.createdAt || 0});
    return found;
  }
  function pick(found) {
    window.Popup.open('Import an old save', (found.length ? '<p>Pick your current data. You will see a full report before anything changes.</p>' + found.map(function(f, i) {
      return '<div class="row"><div class="grow"><div class="title">' + esc(f.name) + '</div><div class="crumbs">' + (f.at ? 'Saved ' + new Date(f.at).toLocaleString() + ' · ' : '') + 'version ' + esc(f.data.version || 'unknown') + ' · ' + count(f.data.map || f.data) + ' cards</div></div><div class="right"><button class="btn accent" type="button" data-old="' + i + '">Look at it</button></div></div>';
    }).join('') : '<p>No old save was found in the connected folder or in this browser.</p>'), [
      ['Choose another file', '', function() { window.Popup.close(); window.DOM.fileInput.click(); }],
      ['Not now', '', window.Popup.close]
    ]);
    window.DOM.popupBody.querySelectorAll('[data-old]').forEach(function(b) { b.onclick = function() { var f = found[+b.dataset.old]; open(f.data, f.name); }; });
  }
  function count(m) { var n = 0; (function w(x) { n++; (x.children || []).forEach(w); })(m); return n; }
  function choose() { return find().then(pick); }
  function offerFolder() { return find().then(function(f) { if(f.length) pick(f); }); }

  return {open: open, choose: choose, offerFolder: offerFolder};
})();
