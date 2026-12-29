// Backups and Mailing Modal Functionality
window.Modals = (function() {
  var utils = window.Utils;
  var state = window.AppState;
  var dom = window.DOM;
  var nodeOps = window.NodeOps;
  var storage = window.Storage;

  // Backups Modal - lists the snapshots in the connected CRM folder.
  function rebuildBackupsUI() {
    dom.backupsList.innerHTML = '<div class="row"><div>Loading…</div></div>';

    var useFolder = !!(window.FilePersistence && window.FilePersistence.isConnected());
    var listPromise = useFolder ? window.FilePersistence.listFolderBackups() : Promise.resolve([]);

    listPromise.then(function(list) {
      dom.backupsList.innerHTML = '';

      if(!list.length) {
        dom.backupsList.innerHTML = '<div class="row"><div>' + (useFolder ? 'No backups yet.' : 'Connect a CRM folder to keep backups. Changes are still saved in this browser.') + '</div></div>';
        return;
      }

      list.forEach(function(b) {
        var row = document.createElement('div');
        row.className = 'row';
        var dt = new Date(b.ts).toLocaleString();
        row.innerHTML = '<div><div class=title>'+utils.esc(b.name)+'</div><div class=crumbs>'+utils.esc(dt)+' · '+utils.esc(b.reason||'autosave')+'</div></div><div class=right><button class=btn data-act=restore>Restore</button><button class=btn data-act=download>Download</button></div>';

        row.addEventListener('click', function(e) {
          var act = e.target && e.target.dataset && e.target.dataset.act;
          if(!act) return;

          window.FilePersistence.readFolderBackup(b.name).then(function(payload) {
            if(!payload) {
              alert('Could not load that backup.');
              return;
            }

            if(act==='restore') {
              dom.backupsBackdrop.style.display = 'none';
              storage.openAny(payload, b.name);
            }

            if(act==='download') {
              storage.download(b.name, JSON.stringify(payload, null, 2));
            }
          });
        });

        dom.backupsList.appendChild(row);
      });
    });
  }

  // Mailing Modal
  function computeAudience() {
    var mode = dom.audienceSel.value, filter = dom.tagsFilter.value.trim().toLowerCase();
    var tags = filter.split(',').map(function(s) { return s.trim(); }).filter(Boolean);
    var out = [], seen = new Set();
    window.CRM.households().forEach(function(h) {
      if(mode === 'byTags' && !tags.every(function(t) { return (h.fields['Tags'] || '').toLowerCase().indexOf(t) !== -1; })) return;
      if(mode === 'byTier' && (h.status || '').toLowerCase().indexOf(filter) === -1) return;
      window.CRM.people(h).forEach(function(p, i) {
        var email = String(p.email || '').trim();
        if(!email || seen.has(email.toLowerCase())) return;
        seen.add(email.toLowerCase());
        out.push({first: p.first || (i ? '' : h.title.split(' ')[0]), last: p.last || '', email: email, company: p.employer || '', type: window.CRM.stageName(window.CRM.stageKey(h))});
      });
    });
    return out;
  }

  function refreshMailingPreview() {
    var rows = computeAudience().slice(0,50);
    dom.mailingPreview.innerHTML = '';

    rows.forEach(function(r) {
      var row = document.createElement('div');
      row.className = 'row';
      row.innerHTML = '<div class=title>'+utils.esc(r.first+' '+r.last)+'</div><div class=crumbs>'+utils.esc(r.email)+' • '+utils.esc(r.type)+'</div>';
      dom.mailingPreview.appendChild(row);
    });
  }

  function downloadCSV() {
    var rows = computeAudience();
    var lines = ['first name,last name,email,company,type'];

    rows.forEach(function(r) {
      lines.push(
        utils.csvEsc(r.first)+','+
        utils.csvEsc(r.last)+','+
        utils.csvEsc(r.email)+','+
        utils.csvEsc(r.company)+','+
        utils.csvEsc(r.type)
      );
    });

    storage.download('mailing-' + utils.today() + '.csv', '\ufeff' + lines.join('\r\n'), 'text/csv');
  }

  // Import Modal
  var lastImportRows = [];

  // Recognize CSV header columns (case-insensitive) and return their indices
  function mapImportHeaders(headerRow) {
    var map = {name: -1, first: -1, last: -1, email: -1, phone: -1, linkedin: -1, notes: -1};
    headerRow.forEach(function(h, i) {
      var key = (h || '').replace(/^\ufeff/, '').trim().toLowerCase();
      if(key === 'name') map.name = i;
      else if(key === 'first name' || key === 'first') map.first = i;
      else if(key === 'last name' || key === 'last') map.last = i;
      else if(key === 'email') map.email = i;
      else if(key === 'phone' || key === 'cell' || key === 'cell number' || key === 'phone number') map.phone = i;
      else if(key.indexOf('linkedin') === 0 || key === 'profile url') map.linkedin = i;
      else if(key === 'notes' || key === 'note') map.notes = i;
    });
    return map;
  }

  function parseImportRows(csvText) {
    var rows = utils.parseCSV(csvText);
    if(rows.length < 2) return [];

    var headerMap = mapImportHeaders(rows[0]);
    var out = [];

    for(var i = 1; i < rows.length; i++) {
      var r = rows[i];
      var firstName = '', lastName = '';

      if(headerMap.name !== -1) {
        var full = (r[headerMap.name] || '').trim();
        var sp = full.indexOf(' ');
        if(sp === -1) {
          firstName = full;
        } else {
          firstName = full.slice(0, sp);
          lastName = full.slice(sp + 1).trim();
        }
      } else {
        firstName = (headerMap.first !== -1 ? r[headerMap.first] : '') || '';
        lastName = (headerMap.last !== -1 ? r[headerMap.last] : '') || '';
      }

      var email = ((headerMap.email !== -1 ? r[headerMap.email] : '') || '').trim();
      var phone = ((headerMap.phone !== -1 ? r[headerMap.phone] : '') || '').trim();
      var notes = ((headerMap.notes !== -1 ? r[headerMap.notes] : '') || '').trim();
      var linkedin = ((headerMap.linkedin !== -1 ? r[headerMap.linkedin] : '') || '').trim();
      firstName = firstName.trim();
      lastName = lastName.trim();

      if(!firstName && !lastName && !email) continue; // skip fully-empty rows

      out.push({firstName: firstName, lastName: lastName, email: email, phone: phone, linkedin: linkedin, notes: notes});
    }

    // Say so when someone is already in the CRM, or twice in the file
    var known = {};
    window.CRM.households().forEach(function(h) {
      window.CRM.people(h).forEach(function(p) {
        [p.email, (p.first + ' ' + p.last).trim()].forEach(function(k) { if(k) known[k.toLowerCase()] = window.CRM.displayName(h); });
      });
    });
    out.forEach(function(r) {
      var keys = [r.email, (r.firstName + ' ' + r.lastName).trim()].filter(Boolean).map(function(k) { return k.toLowerCase(); });
      var hit = keys.find(function(k) { return known[k]; });
      if(hit) r.duplicate = known[hit];
      keys.forEach(function(k) { known[k] = known[k] || 'an earlier row'; });
    });
    return out;
  }

  function renderImportPreview(rows) {
    lastImportRows = rows;
    dom.importPreviewList.innerHTML = '';

    if(!rows.length) {
      dom.importPreviewList.innerHTML = '<div class="row"><div>No rows to import. Check your CSV has a header row and recognized columns.</div></div>';
      dom.confirmImportBtn.disabled = true;
      return;
    }

    rows.forEach(function(r) {
      var row = document.createElement('div');
      row.className = 'row';
      var name = (r.firstName + ' ' + r.lastName).trim() || '(no name)';
      var crumbs = [r.email, r.phone, r.linkedin, r.notes ? r.notes.slice(0, 40) : ''].filter(Boolean).join(' · ');
      row.innerHTML = '<div><label class=title><input type=checkbox' + (r.duplicate ? '' : ' checked') + '> ' + utils.esc(name) + (r.duplicate ? ' <span class="chip late">Already here: ' + utils.esc(r.duplicate) + '</span>' : '') + '</label><div class=crumbs>' + utils.esc(crumbs) + '</div></div>';
      dom.importPreviewList.appendChild(row);
    });

    dom.confirmImportBtn.disabled = false;
  }

  function runImport() {
    var ticks = Array.from(dom.importPreviewList.querySelectorAll('input[type=checkbox]'));
    var rows = lastImportRows.filter(function(r, i) { return ticks[i] && ticks[i].checked; });
    if(!rows.length) { alert('No rows are ticked.'); return; }

    // Into the selected tree, or the Lead tree when no tree is selected
    var parent = (state.selectedId && nodeOps.findNode(state.selectedId).node) || null;
    if(!parent || parent.isRoot || parent.template !== 'Sub-Tree' || nodeOps.findParentContact(parent.id)) parent = window.CRM.findTree('stage:lead') || state.map;
    window.UndoManager.capture('add', {parentId: parent.id});

    var importGroup = nodeOps.newNode('CSV Import ' + utils.formatDateDisplay(utils.today()), 'Sub-Tree', parent);
    parent.children.push(importGroup);

    rows.forEach(function(r) {
      var h = nodeOps.newNode((r.firstName + ' ' + r.lastName).trim() || r.email, 'Household', importGroup);
      h.fields['First Name'] = r.firstName;
      h.fields['Last Name'] = r.lastName;
      h.fields['Email'] = r.email;
      h.fields['Cell Number'] = r.phone;
      h.fields['LinkedIn'] = r.linkedin;
      importGroup.children.push(h);
      if(r.notes) {
        var n = nodeOps.newNode('Imported note', 'Note', h);
        n.notes = r.notes; n.source = 'import';
        h.children.push(n); h.collapsed = true;
      }
    });
    lastImportRows = [];
    dom.confirmImportBtn.disabled = true;

    window.Storage.markDirty();
    window.Render.renderMindMap();
    window.Render.buildList();

    dom.importBackdrop.style.display = 'none';
    dom.importBackdrop.setAttribute('aria-hidden', 'true');

    window.TouchTracker.showToast('Imported ' + rows.length + ' into "' + parent.title + '".');
  }

  function openMailing() { // opened from Settings
    refreshMailingPreview();
    dom.mailingBackdrop.style.display = 'flex';
    dom.mailingBackdrop.setAttribute('aria-hidden','false');
  }

  // Settings: daily limit, blocks, holidays and sound
  function openSettings() {
    var c = window.CRM.cfg(), D = window.CrmConfig.Defaults;
    function num(k, label) { return '<div class="field"><label>' + label + '</label><input type="number" min="0" data-set="' + k + '" value="' + c[k] + '"></div>'; }
    window.Popup.open('Settings', '<div class="grid2">' + num('dailyMin', 'Attempts a day, the goal') + num('dailyCap', 'Attempts a day, at most') + num('newPerDay', 'New households a day (more start when the day is short of the goal)') + num('clientsMin', 'Clients a day, at least') + num('clientsMax', 'Clients a day, at most') +
      num('taskDueDays', 'Days until a new task is due') + num('recheckDays', 'Days before calling again after reaching someone') + num('darkEver', 'Dark after more than this many attempts') + num('redSinceSuccess', 'Counter turns red above') + '</div>' +
      '<h3>Call blocks</h3><div class="grid2">' + c.blocks.map(function(b, i) { return '<div class="field"><label>' + b.name + '</label><span class="block-times"><input type="time" data-bs="' + i + '" value="' + b.start + '"> to <input type="time" data-be="' + i + '" value="' + b.end + '"></span></div>'; }).join('') + '</div>' +
      '<div class="field"><label>Days off, one date a line (YYYY-MM-DD)</label><textarea rows="6" id="set_hol">' + c.holidays.join('\n') + '</textarea></div>' +
      '<div class="field"><label>Your firm\'s email domains, ignored in the Outlook import</label><input id="set_dom" value="' + utils.esc(c.ownDomains.join(', ')) + '"></div>' +
      '<label class="check"><input type="checkbox" id="set_mute"' + (c.muted ? ' checked' : '') + '> Mute goal sounds</label>' +
      '<h3>Other tools</h3><button class="btn" type="button" id="set_mailing">Mailing list CSV</button> <button class="btn" type="button" id="set_newMap">Start a new, empty map</button>', [
      ['Preview fireworks', '', function() { window.Attempt.fireworks(4, 40); }],
      ['Reset to defaults', '', function() { window.UndoManager.capture('edit', {}); state.db.config = {}; done(); }],
      ['Cancel', '', window.Popup.close],
      ['Save', 'accent', function() {
        var out = {}, bad = '';
        document.querySelectorAll('[data-set]').forEach(function(i) { var v = parseInt(i.value, 10); if(!(v >= 0)) bad = 'Every number must be 0 or more.'; out[i.dataset.set] = v; });
        out.blocks = c.blocks.map(function(b, i) { return Object.assign({}, b, {start: document.querySelector('[data-bs="' + i + '"]').value, end: document.querySelector('[data-be="' + i + '"]').value}); });
        out.blocks.forEach(function(b, i) { if(!b.start || !b.end || b.start >= b.end || (i && out.blocks[i-1].end > b.start)) bad = 'Call blocks must be in order and can\'t overlap.'; });
        out.holidays = document.getElementById('set_hol').value.split(/[\s,]+/).filter(Boolean);
        if(out.holidays.some(function(d) { return !/^\d{4}-\d\d-\d\d$/.test(d) || isNaN(Date.parse(d)); })) bad = 'Days off must look like 2027-12-25.';
        if(out.dailyMin > out.dailyCap) bad = 'The daily goal can\'t be above the daily limit.';
        if(out.clientsMin > out.clientsMax) bad = 'The fewest clients a day can\'t be above the most.';
        out.ownDomains = document.getElementById('set_dom').value.toLowerCase().split(/[\s,]+/).filter(Boolean);
        if(bad) { alert(bad); return; }
        out.muted = document.getElementById('set_mute').checked;
        window.UndoManager.capture('edit', {});
        state.db.config = Object.assign({}, state.db.config, out);
        done();
      }]
    ]);
    document.getElementById('set_mailing').onclick = function() { window.Popup.close(); openMailing(); };
    document.getElementById('set_newMap').onclick = function() { window.Popup.close(); window.Events.newMap(); };
    function done() { window.Popup.close(); window.Storage.markDirty(); window.Render.renderMindMap(); window.Render.buildList(); showMute(); }
  }
  function showMute() { var m = window.CRM.cfg().muted; dom.muteBtn.textContent = m ? '🔇' : '🔊'; dom.muteBtn.title = m ? 'Goal sounds are off' : 'Goal sounds are on'; }

  // Initialize modal handlers
  function init() {
    // Backups modal
    dom.backupsBtn.onclick = function() {
      rebuildBackupsUI();
      dom.backupsBackdrop.style.display = 'flex';
      dom.backupsBackdrop.setAttribute('aria-hidden','false');
    };

    dom.closeBackupsBtn.onclick = function() {
      dom.backupsBackdrop.style.display = 'none';
      dom.backupsBackdrop.setAttribute('aria-hidden','true');
    };

    if(dom.restoreFromFolderBtn) {
      dom.restoreFromFolderBtn.onclick = function() {
        if(!window.FilePersistence) return;
        window.FilePersistence.readSnapshot().then(function(data) {
          if(!data || !data.map) {
            alert('No save file found in the connected CRM folder.');
            return;
          }
          dom.backupsBackdrop.style.display = 'none';
          storage.openAny(data, 'the file in your CRM folder');
        });
      };
    }

    dom.settingsBtn.onclick = openSettings;
    dom.muteBtn.onclick = function() {
      state.db.config.muted = !window.CRM.cfg().muted;
      window.Storage.markDirty();
      showMute();
    };

    dom.closeMailingBtn.onclick = function() {
      dom.mailingBackdrop.style.display = 'none';
      dom.mailingBackdrop.setAttribute('aria-hidden','true');
    };

    dom.refreshPreviewBtn.onclick = function() {
      return refreshMailingPreview();
    };

    dom.downloadCSVBtn.onclick = function() {
      return downloadCSV();
    };

    // Import modal
    dom.importBtn.onclick = function() {
      dom.importPreviewList.innerHTML = '';
      dom.confirmImportBtn.disabled = true;
      dom.importBackdrop.style.display = 'flex';
      dom.importBackdrop.setAttribute('aria-hidden', 'false');
    };

    dom.closeImportBtn.onclick = function() {
      dom.importBackdrop.style.display = 'none';
      dom.importBackdrop.setAttribute('aria-hidden', 'true');
    };

    dom.copyImportTemplateBtn.onclick = function() {
      var text = dom.importTemplateBox.value;
      if(navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(function() {
          dom.importTemplateBox.select();
          document.execCommand('copy');
        });
      } else {
        dom.importTemplateBox.select();
        document.execCommand('copy');
      }
    };

    dom.loadImportFileBtn.onclick = function() {
      dom.importFileInput.click();
    };

    dom.importFileInput.onchange = function() {
      var file = dom.importFileInput.files && dom.importFileInput.files[0];
      if(!file) return;
      var reader = new FileReader();
      reader.onload = function(e) {
        dom.importCsvText.value = e.target.result;
      };
      reader.readAsText(file);
      dom.importFileInput.value = '';
    };

    dom.previewImportBtn.onclick = function() {
      renderImportPreview(parseImportRows(dom.importCsvText.value));
    };

    dom.confirmImportBtn.onclick = function() {
      runImport();
    };

    // Search help modal
    dom.searchHelpBtn.onclick = function() {
      dom.searchHelpBackdrop.style.display = 'flex';
      dom.searchHelpBackdrop.setAttribute('aria-hidden','false');
    };

    dom.closeSearchHelpBtn.onclick = function() {
      dom.searchHelpBackdrop.style.display = 'none';
      dom.searchHelpBackdrop.setAttribute('aria-hidden','true');
    };

    // Shortcuts modal
    dom.shortcutsBtn.onclick = function() {
      dom.shortcutsBackdrop.style.display = 'flex';
      dom.shortcutsBackdrop.setAttribute('aria-hidden','false');
    };

    dom.closeShortcutsBtn.onclick = function() {
      dom.shortcutsBackdrop.style.display = 'none';
      dom.shortcutsBackdrop.setAttribute('aria-hidden','true');
    };

  }

  // Public API
  return {
    rebuildBackupsUI: rebuildBackupsUI,
    computeAudience: computeAudience,
    refreshMailingPreview: refreshMailingPreview,
    downloadCSV: downloadCSV,
    parseImportRows: parseImportRows,
    runImport: runImport,
    showMute: showMute,
    init: init
  };
})();
