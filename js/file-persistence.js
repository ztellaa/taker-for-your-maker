// File-backed Persistence - writes a live copy of the map to a user-chosen
// folder on disk (File System Access API) as the real backup mechanism,
// alongside localStorage as a fallback for when no folder is connected.
// Chrome/Edge only; no-ops entirely if unsupported.
//
// Safety rules:
// - Nothing is written until the folder has been checked (see handshake()).
//   A file already there is loaded or left alone, never silently replaced.
// - Before each write the file on disk is compared with the one last seen, so
//   a second tab or computer can't be overwritten without asking.
// - The v14 file (crm-live-database.json) is only ever read.
window.FilePersistence = (function() {
  var config = window.AppConfig;

  var DB_NAME = 'scwm-crm-v15';
  var STORE_NAME = 'handles';
  var HANDLE_KEY = 'crmFolder';
  var FILE_NAME = 'crm-v15-database.json';
  var BACKUPS_DIR = 'backups';
  var MAX_FOLDER_BACKUPS = 10;
  var MAX_DAILY = 30;
  var SUPPORTED = 'showDirectoryPicker' in window;

  var dirHandle = null;
  var ready = false;      // handshake done, writes allowed
  var lastSeen = null;    // savedAt of the file as we last read or wrote it
  var chain = Promise.resolve();
  var writeTimer = null;
  var lastPayload = null;

  function openDb() {
    return new Promise(function(resolve, reject) {
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function() {
        req.result.createObjectStore(STORE_NAME);
      };
      req.onsuccess = function() { resolve(req.result); };
      req.onerror = function() { reject(req.error); };
    });
  }

  function idbGet(key) {
    return openDb().then(function(db) {
      return new Promise(function(resolve, reject) {
        var tx = db.transaction(STORE_NAME, 'readonly');
        var req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = function() { resolve(req.result); };
        req.onerror = function() { reject(req.error); };
      });
    });
  }

  function idbSet(key, value) {
    return openDb().then(function(db) {
      return new Promise(function(resolve, reject) {
        var tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(value, key);
        tx.oncomplete = function() { resolve(); };
        tx.onerror = function() { reject(tx.error); };
      });
    });
  }

  function setStatus(status) {
    if(window.Worklist && window.AppState.map) window.Worklist.renderNotice(); // its folder line depends on this
    var btn = window.DOM && window.DOM.crmFolderBtn;
    if(!btn) return;
    if(status === 'unsupported') {
      btn.style.display = 'none';
      return;
    }
    btn.style.display = '';
    btn.classList.remove('accent', 'danger');
    if(status === 'connected') {
      btn.textContent = 'CRM Folder ✓';
      btn.title = 'Connected - writing to your chosen folder';
    } else if(status === 'needs-permission') {
      btn.textContent = 'CRM Folder ⚠';
      btn.classList.add('danger');
      btn.title = 'Click to reconnect folder permission';
    } else if(status === 'error') {
      btn.textContent = 'CRM Folder ✗';
      btn.classList.add('danger');
      btn.title = 'Last write failed - click to reconnect';
    } else {
      btn.textContent = 'CRM Folder';
      btn.title = 'Choose a folder to back up saves to. Suggested: ' + (config.CrmFolderHint || '');
    }
  }

  function chooseDirectory() {
    if(!SUPPORTED) return Promise.resolve(false);
    return window.showDirectoryPicker({id: 'crm-folder', mode: 'readwrite'}).then(function(handle) {
      return use(handle);
    }).catch(function(err) {
      if(err && err.name !== 'AbortError') console.error('FilePersistence: chooseDirectory failed', err);
      return false;
    });
  }

  function use(handle) {
    ready = false; lastSeen = null;
    dirHandle = handle;
    return handshake().then(function(ok) {
      if(!ok) { dirHandle = null; ready = false; setStatus('disconnected'); return false; }
      return idbSet(HANDLE_KEY, handle).then(function() { return true; });
    });
  }

  // Decide what to do with whatever is already in the folder. Resolves true
  // when it is safe to start writing.
  function handshake() {
    return readJson(FILE_NAME).then(function(found) {
      if(found.exists && !found.data) {
        alert('The CRM file in this folder could not be read, so the folder was not connected. Nothing was changed. A good copy may be in its "backups" folder.');
        return false;
      }
      var S = window.Storage, mine = S.info(), d = found.data;
      if(d) {
        var same = mine.id === d.db.id;
        if(same && mine.savedAt === d.savedAt) { lastSeen = d.savedAt; return true; }
        var load = mine.pristine || (same && d.savedAt > mine.savedAt);
        if(!load && !same) {
          load = confirm('This folder already holds a CRM file with ' + S.countHouseholds(d.map) + ' households, saved ' + new Date(d.savedAt).toLocaleString() + '.\n\nOK: open it. What is on screen now is not saved to this folder.\nCancel: leave the folder alone and stay disconnected.');
          if(!load) return false;
        }
        if(load) { lastSeen = d.savedAt; ready = true; setStatus('connected'); S.applyV15(d, true); return true; }
        // The browser copy is newer: the last write didn't reach the folder.
        lastSeen = d.savedAt;
      }
      return true;
    }).then(function(ok) {
      if(!ok) return false;
      ready = true;
      setStatus('connected');
      return window.Storage.keepUpgradeBackup().then(function() { return true; });
    }).then(function(ok) {
      if(!ok) return false;
      if(!window.Storage.info().pristine) window.Storage.markDirty();
      flushPending();
      if(window.Storage.info().pristine && window.ImportUI) window.ImportUI.offerFolder();
      return true;
    });
  }

  function readJson(name) {
    return dirHandle.getFileHandle(name).then(function(fh) { return fh.getFile(); }).then(function(f) { return f.text(); }).then(function(t) {
      try { var d = JSON.parse(t); return {exists: true, data: d}; } catch(e) { return {exists: true, data: null}; }
    }).catch(function(err) {
      if(err && err.name === 'NotFoundError') return {exists: false, data: null};
      throw err;
    });
  }

  function reconnect() {
    if(!dirHandle) return chooseDirectory();
    return dirHandle.requestPermission({mode: 'readwrite'}).then(function(perm) {
      if(perm === 'granted') return handshake();
      setStatus('needs-permission');
      return false;
    }).catch(function(err) {
      console.error('FilePersistence: reconnect failed', err);
      setStatus('error');
      return false;
    });
  }

  function init() {
    if(!SUPPORTED) {
      setStatus('unsupported');
      return Promise.resolve();
    }
    return idbGet(HANDLE_KEY).then(function(handle) {
      if(!handle) {
        setStatus('disconnected');
        return;
      }
      dirHandle = handle;
      return handle.queryPermission({mode: 'readwrite'}).then(function(perm) {
        if(perm === 'granted') return handshake();
        setStatus('needs-permission');
      });
    }).catch(function(err) {
      console.error('FilePersistence: init failed', err);
      setStatus('error');
    });
  }

  function writeText(dir, name, text) {
    return dir.getFileHandle(name, {create: true}).then(function(fh) { return fh.createWritable(); }).then(function(w) {
      return w.write(text).then(function() { return w.close(); });
    });
  }

  function writeNow(payload) {
    if(!dirHandle || !ready) return Promise.resolve(false);
    chain = chain.then(function() {
      return readJson(FILE_NAME).then(function(found) {
        var disk = found.data && found.data.savedAt;
        if(found.exists && disk !== lastSeen) {
          ready = false;
          setStatus('error');
          var keep = confirm('The CRM file in the folder was changed somewhere else, perhaps in another tab.\n\nOK: keep what is on this screen. The other version goes to backups/permanent first.\nCancel: open the other version instead.');
          if(!keep && found.data) { lastSeen = disk; ready = true; setStatus('connected'); window.Storage.applyV15(found.data, true); return false; }
          return snapshotPermanent(found.data || {unreadable: true}, 'replaced').then(function(ok) {
            if(!ok) return false;
            ready = true;
            return finish();
          });
        }
        return finish();
      });
      function finish() {
        return writeText(dirHandle, FILE_NAME, JSON.stringify(payload)).then(function() {
          lastSeen = payload.savedAt;
          setStatus('connected');
          return true;
        });
      }
    }).catch(function(err) {
      console.error('FilePersistence: writeNow failed', err);
      setStatus('error');
      return false;
    });
    return chain;
  }

  function scheduleWrite(payload) {
    if(!SUPPORTED || !dirHandle || !ready) return;
    lastPayload = payload;
    if(writeTimer) clearTimeout(writeTimer);
    writeTimer = setTimeout(function() {
      writeTimer = null;
      lastPayload = null;
      writeNow(payload);
    }, 2000);
  }

  // Cancel any pending debounced write and do it immediately - used on
  // tab hide/close (where a 2s debounce would otherwise lose the write)
  // and right after connecting/reconnecting a folder.
  function flushPending() {
    if(writeTimer) {
      clearTimeout(writeTimer);
      writeTimer = null;
    }
    var p = lastPayload; lastPayload = null;
    if(dirHandle && p) return writeNow(p);
    return Promise.resolve(false);
  }

  function readSnapshot() {
    if(!dirHandle) return Promise.resolve(null);
    return readJson(FILE_NAME).then(function(r) { return r.data; }).catch(function() { return null; });
  }

  function dir(path) {
    return path.split('/').reduce(function(p, part) {
      return p.then(function(d) { return d.getDirectoryHandle(part, {create: true}); });
    }, Promise.resolve(dirHandle));
  }

  // Rolling snapshots: the newest 10, plus the last one of each day for 30 days.
  function snapshotToFolder(payload, reason) {
    if(!dirHandle || !ready) return Promise.resolve(false);
    var text = JSON.stringify(payload);
    return dir(BACKUPS_DIR).then(function(d) {
      return writeText(d, 'backup-' + Date.now() + '-' + (reason || 'auto') + '.json', text).then(function() {
        return writeText(d, 'daily-' + window.Utils.today() + '.json', text);
      }).then(function() { return prune(d); }).then(function() { return true; });
    }).catch(function(err) {
      console.error('FilePersistence: snapshotToFolder failed', err);
      return false;
    });
  }

  // Never pruned. Read back and compared, so a true result means it is safe.
  function snapshotPermanent(payload, reason) {
    if(!dirHandle) return Promise.resolve(false);
    var text = JSON.stringify(payload), name = window.Utils.today() + '-' + Date.now() + '-' + reason + '.json';
    return dir(BACKUPS_DIR + '/permanent').then(function(d) {
      return writeText(d, name, text).then(function() { return d.getFileHandle(name); });
    }).then(function(fh) { return fh.getFile(); }).then(function(f) { return f.text(); }).then(function(back) { return back === text; })
      .catch(function(err) { console.error('FilePersistence: permanent backup failed', err); return false; });
  }

  async function prune(d) {
    var rolling = [], daily = [];
    for await (var entry of d.entries()) {
      if(entry[1].kind !== 'file') continue;
      if(/^backup-\d+-/.test(entry[0])) rolling.push(entry[0]);
      else if(/^daily-/.test(entry[0])) daily.push(entry[0]);
    }
    rolling.sort(function(a, b) { return parseBackupTs(b) - parseBackupTs(a); });
    daily.sort().reverse();
    var old = rolling.slice(MAX_FOLDER_BACKUPS).concat(daily.slice(MAX_DAILY));
    for(var i = 0; i < old.length; i++) { try { await d.removeEntry(old[i]); } catch(e) {} }
  }

  // Exports and config files. path is relative to the CRM folder.
  function saveFile(path, text) {
    if(!dirHandle || !ready) return Promise.resolve(false);
    var parts = path.split('/'), name = parts.pop();
    return (parts.length ? dir(parts.join('/')) : Promise.resolve(dirHandle)).then(function(d) { return writeText(d, name, text); })
      .then(function() { return true; }).catch(function(e) { console.error('FilePersistence: saveFile failed', e); return false; });
  }
  // {text} when found, {missing:true} when not there, {error:true} otherwise
  function readFile(name) {
    if(!dirHandle || !ready) return Promise.resolve({error: true});
    return dirHandle.getFileHandle(name).then(function(fh) { return fh.getFile(); }).then(function(f) { return f.text(); })
      .then(function(t) { return {text: t}; }).catch(function(e) { return e && e.name === 'NotFoundError' ? {missing: true} : {error: true}; });
  }

  // Saves from older versions sitting in the connected folder
  function findOldSaves() {
    if(!dirHandle) return Promise.resolve([]);
    return (async function() {
      var out = [];
      for await (var e of dirHandle.entries()) {
        if(e[1].kind !== 'file' || !/\.json$/i.test(e[0]) || e[0] === FILE_NAME) continue;
        try {
          var d = JSON.parse(await (await e[1].getFile()).text());
          if(window.Importer.looksLikeSave(d) && !window.Importer.isV15(d)) out.push({name: e[0], data: d, at: d.createdAt || 0});
        } catch(err) {}
      }
      return out.sort(function(a, b) { return b.at - a.at; });
    })().catch(function() { return []; });
  }

  function parseBackupTs(name) {
    var m = /^backup-(\d+)-/.exec(name);
    return m ? parseInt(m[1], 10) : 0;
  }

  function listFolderBackups() {
    if(!dirHandle) return Promise.resolve([]);
    return dirHandle.getDirectoryHandle(BACKUPS_DIR, {create: true}).then(function(backupsDir) {
      return (async function() {
        var out = [];
        for await (var entry of backupsDir.entries()) {
          var name = entry[0], handle = entry[1];
          if(handle.kind !== 'file') continue;
          var m = /^backup-(\d+)-([a-z]+)\.json$/.exec(name), day = /^daily-(\d{4}-\d\d-\d\d)\.json$/.exec(name);
          if(!m && !day) continue;
          var at = m ? parseInt(m[1], 10) : (await handle.getFile()).lastModified;
          out.push({name: name, ts: at, reason: m ? m[2] : 'daily'});
        }
        out.sort(function(a, b) { return b.ts - a.ts; });
        return out;
      })();
    }).catch(function(err) {
      console.error('FilePersistence: listFolderBackups failed', err);
      return [];
    });
  }

  function readFolderBackup(name) {
    if(!dirHandle) return Promise.resolve(null);
    return dirHandle.getDirectoryHandle(BACKUPS_DIR, {create: true}).then(function(backupsDir) {
      return backupsDir.getFileHandle(name);
    }).then(function(fileHandle) {
      return fileHandle.getFile();
    }).then(function(file) {
      return file.text();
    }).then(function(text) {
      try { return JSON.parse(text); } catch(e) { return null; }
    }).catch(function(err) {
      console.error('FilePersistence: readFolderBackup failed', err);
      return null;
    });
  }

  function handleButtonClick() {
    if(!dirHandle) {
      chooseDirectory();
    } else {
      dirHandle.queryPermission({mode: 'readwrite'}).then(function(perm) {
        if(perm === 'granted' && ready) {
          chooseDirectory(); // already connected - let the user pick a different folder
        } else {
          reconnect();
        }
      });
    }
  }

  function initButton() {
    var btn = window.DOM && window.DOM.crmFolderBtn;
    if(btn) btn.onclick = handleButtonClick;
  }

  return {
    isSupported: function() { return SUPPORTED; },
    needsPermission: function() { return !!dirHandle && !ready; },
    isConnected: function() { return !!dirHandle && ready; },
    use: use,
    browserGet: idbGet,
    browserSet: idbSet,
    snapshotPermanent: snapshotPermanent,
    saveFile: saveFile,
    readFile: readFile,
    findOldSaves: findOldSaves,
    init: init,
    initButton: initButton,
    chooseDirectory: chooseDirectory,
    reconnect: reconnect,
    scheduleWrite: scheduleWrite,
    flushPending: flushPending,
    readSnapshot: readSnapshot,
    snapshotToFolder: snapshotToFolder,
    listFolderBackups: listFolderBackups,
    readFolderBackup: readFolderBackup
  };
})();
