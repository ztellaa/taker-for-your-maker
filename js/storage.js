// Saving and loading. Every change goes to two places: this browser
// (IndexedDB) and, when connected, the CRM folder on disk.
window.Storage = (function() {
  var state = window.AppState, nodeOps = window.NodeOps, CRM = window.CRM, FP = window.FilePersistence, U = window.Utils;
  var VERSION = '15.2.0', APP = 'scwm-crm', BROWSER_KEY = 'current', BEFORE = ['before-15.1', 'before-15.2'];
  var savedAt = 0, saving = Promise.resolve();

  function payload() {
    return {app: APP, version: VERSION, savedAt: savedAt, createdAt: savedAt, map: state.map, db: state.db, mapBgColor: state.mapBgColor};
  }
  function markDirty() {
    state.pristine = false;
    state.lastDirty = Date.now();
    CRM.invalidate();
    savedAt = Math.max(Date.now(), savedAt + 1);
    // Freeze this moment: later edits must not leak into a delayed write.
    var text = JSON.stringify(payload()), p = JSON.parse(text);
    saving = FP.browserSet(BROWSER_KEY, p).catch(function(e) { console.error('Browser copy failed', e); });
    FP.scheduleWrite(p);
  }
  function countHouseholds(map) { var n = 0; nodeOps.bfs(map, function(x) { if(x.template === 'Household') n++; }); return n; }
  function info() { return {id: state.db && state.db.id, savedAt: savedAt, pristine: state.pristine}; }

  function refreshAll() {
    CRM.invalidate();
    if(window.Events) window.Events.applyMapBackground(state.mapBgColor);
    window.Render.renderMindMap();
    window.Render.buildList();
    if(window.Events) window.Events.centerOnNode(state.map);
  }
  // fromDisk: it is already saved exactly as it is, so don't save it again.
  function applyV15(d, fromDisk) {
    state.map = d.map;
    state.db = Object.assign(CRM.emptyDb(), d.db);
    state.db.v151 = !!d.db.v151; state.db.v152 = !!d.db.v152;
    state.mapBgColor = d.mapBgColor || null;
    state.selectedId = state.map.id;
    state.multiSelectedIds.clear();
    state.pristine = false;
    savedAt = d.savedAt || 0;
    if(window.UndoManager) window.UndoManager.clear();
    nodeOps.ensurePositions();
    if(fromDisk) FP.browserSet(BROWSER_KEY, d).catch(function() {});
    else markDirty();
    refreshAll();
    upgrade();
  }
  // An older save: keep it as it was, then bring it up to date. 15.1 cleared old
  // tasks, 15.2 makes room for larger trees. Without a kept copy nothing is
  // changed, and it tries again next time.
  function upgrade() {
    if(state.db.v151 && state.db.v152) return Promise.resolve();
    var db = state.db;
    return FP.browserSet(BEFORE[db.v151 ? 1 : 0], JSON.parse(JSON.stringify(payload()))).then(function() {
      if(state.db !== db || (db.v151 && db.v152)) return;
      if(!db.v152) { nodeOps.makeRoom(); db.v152 = true; }
      if(!db.v151) CRM.upgrade151();
      markDirty();
      refreshAll();
      return keepUpgradeBackup();
    }).catch(function(e) { console.error('Upgrade failed', e); });
  }
  // Move that copy into backups/permanent as soon as a folder is connected.
  function keepUpgradeBackup() {
    if(!FP.isConnected()) return Promise.resolve(false);
    return Promise.all(BEFORE.map(function(key) {
      return FP.browserGet(key).then(function(d) {
        if(!d) return false;
        return FP.snapshotPermanent(d, key).then(function(ok) { return ok ? FP.browserSet(key, null).then(function() { return true; }) : false; });
      });
    })).then(function(r) { return r.some(Boolean); }).catch(function(e) { console.error('Backup before the upgrade failed', e); return false; });
  }
  function startEmpty() {
    state.map = nodeOps.newNode('My CRM', 'Sub-Tree', null);
    state.map.isRoot = true;
    state.db = CRM.emptyDb();
    state.selectedId = state.map.id;
    state.pristine = true;
    CRM.invalidate();
    CRM.addAllTrees();
    CRM.seedProjects();
    nodeOps.tidySubtree(state.map.id);
    nodeOps.bfs(state.map, function(n) { n.collapsed = false; });
    nodeOps.tidySubtree(state.map.id);
  }
  function restore() {
    return FP.browserGet(BROWSER_KEY).catch(function() { return null; }).then(function(d) {
      if(d && window.Importer.isV15(d)) { applyV15(d, true); return 'v15'; }
      startEmpty();
      refreshAll();
      return 'empty';
    });
  }
  function oldBrowserSave() {
    try { var d = JSON.parse(localStorage.getItem('wm.mindmap')); return window.Importer.looksLikeSave(d) ? d : null; } catch(e) { return null; }
  }

  function download(name, text, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], {type: type || 'application/json'}));
    a.download = name; a.click();
    setTimeout(function() { URL.revokeObjectURL(a.href); }, 1000);
  }
  function downloadCurrent() {
    var n = U.calgaryNow();
    download(U.sanitize(state.map.title) + '-' + n.date + '-' + n.time.replace(':', '') + '.json', JSON.stringify(payload(), null, 2));
  }
  // Save an export in the CRM folder, or download it when no folder is connected.
  function exportFile(path, text) {
    return FP.saveFile(path, text).then(function(ok) {
      if(ok) { window.TouchTracker.showToast('Saved to ' + path); return true; }
      download(path.split('/').pop(), text, /\.txt$/.test(path) ? 'text/plain' : 'application/json');
      return true;
    });
  }

  // Open any file: a v15 save replaces the map after a backup, an older one goes to the importer.
  function openAny(d, name) {
    if(window.Importer.isV15(d)) {
      var msg = 'Open "' + name + '"?\n\nIt has ' + countHouseholds(d.map) + ' households and was saved ' + new Date(d.savedAt).toLocaleString() + '.' + lossWarning(d.savedAt);
      if(!confirm(msg)) return Promise.resolve(false);
      return protect('before-open').then(function(ok) { if(ok) { applyV15(d); return true; } return false; });
    }
    if(window.Importer.looksLikeSave(d)) { window.ImportUI.open(d, name); return Promise.resolve(true); }
    alert('"' + name + '" is not a CRM save, so nothing was changed.');
    return Promise.resolve(false);
  }
  function lossWarning(since) {
    if(state.pristine) return '';
    var newer = state.db.attempts.filter(function(a) { return a.source !== 'migration' && Date.parse(a.at) > (since || 0); }).length;
    return '\n\nThis replaces what is open now: ' + countHouseholds(state.map) + ' households' + (newer ? ', with ' + newer + ' contact attempts logged since that save' : '') + '. A permanent backup is made first.';
  }
  // Permanent backup of what is open. With no folder, it is downloaded instead.
  function protect(reason) {
    if(state.pristine) return Promise.resolve(true);
    if(FP.isConnected()) {
      return FP.snapshotPermanent(payload(), reason).then(function(ok) {
        return ok || confirm('The backup could not be saved to the CRM folder. Continue without one?');
      });
    }
    downloadCurrent();
    return Promise.resolve(confirm('No CRM folder is connected, so a backup of what is open was downloaded instead. Continue?'));
  }

  function snapshotBackup(reason) {
    if(state.pristine) return Promise.resolve(false);
    return FP.snapshotToFolder(payload(), reason || 'auto');
  }

  return {
    VERSION: VERSION, markDirty: markDirty, info: info, countHouseholds: countHouseholds, applyV15: applyV15, keepUpgradeBackup: keepUpgradeBackup, restore: restore,
    oldBrowserSave: oldBrowserSave, download: download, downloadCurrent: downloadCurrent, exportFile: exportFile, openAny: openAny,
    lossWarning: lossWarning, protect: protect, snapshotBackup: snapshotBackup, startEmpty: startEmpty, refreshAll: refreshAll,
    settled: function() { return saving; }
  };
})();
