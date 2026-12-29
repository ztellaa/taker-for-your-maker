// The part of the edit window that differs by card type. Household is the
// "Bio": everything known about the household, editable in one place.
window.CardForms = (function() {
  var C = window.CrmConfig, CRM = window.CRM, U = window.Utils, nodeOps = window.NodeOps, state = window.AppState;
  var esc = U.esc, area = function() { return window.DOM.extraArea; };
  function q(s) { return area().querySelector(s); }
  function qa(s) { return Array.from(area().querySelectorAll(s)); }
  function opts(list, cur) { return list.map(function(o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(cur == null ? '' : cur) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join(''); }
  function field(label, html, wide) { return '<div class="field"' + (wide ? ' style="grid-column:1/-1"' : '') + '><label>' + esc(label) + '</label>' + html + '</div>'; }
  function when(at) { return at ? U.formatDateDisplay(at.slice(0,10)) + (at.length > 10 && at.slice(11) !== '12:00' ? ' ' + at.slice(11,16) : '') : ''; }
  function chName(k) { var c = C.NoteChannels.find(function(x) { return x[0] === k; }); return c ? c[1] : ''; }

  var PERSON = [['first','First name'],['last','Last name'],['email','Email'],['cell','Cell number'],['phone','Phone'],['linkedin','LinkedIn'],['birthday','Birthday'],['occupation','Occupation'],['employer','Employer']];
  function personRow(p) {
    return '<div class="person-row grid2">' + PERSON.map(function(f) {
      return field(f[1], '<input data-p="' + f[0] + '" ' + (f[0] === 'birthday' ? 'type="date" ' : '') + 'value="' + esc(p[f[0]] || '') + '">');
    }).join('') + '<div class="field"><label>&nbsp;</label><button class="btn small" type="button" data-remove-person>Remove person</button></div></div>';
  }

  function roleOptions(h) {
    var cur = CRM.stageKey(h), out = cur ? [] : [['', 'Not labelled']], sel = '';
    C.Stages.forEach(function(s) {
      if(s.group && cur !== s.key) return;
      out.push(['stage:' + s.key, (s.branch === 'coi' ? '' : 'Prospecting › ') + CRM.stageName(s.key)]);
    });
    C.Branches.forEach(function(b) { if(b.key !== 'prospecting' && b.key !== 'projects') out.push(['branch:' + b.key, b.name]); });
    if(cur) sel = cur.indexOf('branch_') === 0 ? 'branch:' + cur.slice(7) : 'stage:' + cur;
    return {list: out, sel: sel};
  }

  function householdForm(h) {
    var c = CRM.ensure(h), n = CRM.counts(h), r = roleOptions(h), o = c.override, m = CRM.missing(h), a = CRM.aum(h), fe = CRM.fee(a);
    var cadName = C.Cadence[CRM.cadence(h)].name, why = {none: 'not on the call list', unlabelled: 'not on the call list until its tree has a role', dark: 'in dark review', meeting: 'meeting booked or waiting to be confirmed',
      paused: 'paused until ' + U.formatDateDisplay(o.pausedUntil || ''), unreachable: 'no phone, email or LinkedIn', rest: 'next due ' + U.formatDateDisplay((c.cad && c.cad.next) || ''), due: 'due today', 'new': 'waiting to start'}[CRM.why(h)];
    var gaps = CRM.gapsOf(h), stuck = CRM.stuck(h);
    var html = '<div class="bio-actions">' + [['log','Log contact'],['meeting','Add meeting (M)'],['gaps', gaps.length ? 'Edit gaps' : 'Add gaps'],['task','Add task'],['cairn','Cairn'],['export','Export JSON']]
      .map(function(b) { return '<button class="btn small" type="button" data-bio="' + b[0] + '">' + b[1] + '</button>'; }).join('') + '</div>';
    if(CRM.needsSalesforce(h)) html += '<div class="callout">Not yet exported to Salesforce. <button class="btn small accent" type="button" data-bio="sf">Export now</button> <button class="btn small" type="button" data-bio="sfx">Dismiss</button></div>';
    else if(c.sfExportedAt) html += '<p class="muted">Exported for Salesforce ' + when(c.sfExportedAt) + '</p>';
    html += '<p class="counters"><span>Attempted Contacts since last successful: <b class="' + (n.since > CRM.cfg().redSinceSuccess ? 'red' : '') + '">' + n.since + '</b></span><span>Attempted Contacts Ever: <b>' + n.ever + '</b></span><span>Last reached: <b>' + (when(n.lastSuccess) || 'never') + '</b></span></p>';
    html += '<p class="muted">' + esc(cadName) + ': ' + esc(why) + (m.length ? '. Missing: ' + esc(m.join(', ')) : '') + (stuck ? '. Stuck: ' + stuck.days + ' days in this stage (limit ' + stuck.limit + ')' : '') + (a ? '. Fee estimate: $' + Math.round(fe.amount).toLocaleString('en-CA') + ' at ' + (fe.rate*100).toFixed(2) + '%' + (fe.belowMinimum ? ' (below minimum)' : '') : '') + '</p>';
    var sf = CRM.clients().find(function(x) { return CRM.linkedHousehold(x) === h; });
    if(sf) html += '<p class="muted">On the Salesforce list as ' + esc(sf.name) + ', segment ' + esc(sf.segment) + '. Last review ' + (when(sf.reviewTouch) || 'unknown') + ', last phone touch ' + (when(sf.phoneTouch) || 'never') + '.</p>';
    html += '<div class="grid2">' +
      field('Client ID', '<input value="' + esc(h.id) + '" readonly>') +
      field('Display name (blank = people\'s names)', '<input id="x_name" value="' + esc(c.displayName || '') + '" placeholder="' + esc(CRM.displayName(h)) + '">') +
      field('Branch and stage', '<select id="x_stage">' + opts(r.list, r.sel) + '</select>') +
      field('Lead source', '<select id="x_source">' + opts(C.LeadSources, c.leadSource || '') + '</select>') +
      field('Household type', '<select id="x_type">' + opts(C.HouseholdTypes, c.type || '') + '</select>') +
      field('Owner', '<select id="x_owner">' + opts([['jon','Jon'],['kiran','Kiran']], c.owner || 'jon') + '</select>') +
      field('Large prospect', '<label class="check"><input type="checkbox" id="x_large"' + (c.large ? ' checked' : '') + '> Report separately from the base plan</label>') +
      '</div><details class="bio"><summary>Call plan</summary><div class="grid2">' +
      field('Call plan', '<select id="x_profile">' + opts([['','Use the tree\'s plan (' + C.Cadence[(CRM.place(h).stage || CRM.place(h).branch || {cadence: 'none'}).cadence].name + ')']].concat(Object.keys(C.Cadence).map(function(k) { return [k, C.Cadence[k].name]; })), o.profile || '') + '</select>') +
      field('Attempts per workday (blank = default)', '<input id="x_pattern" placeholder="3,2,1,1,0,0,2" value="' + esc((o.pattern || []).join(',')) + '">') +
      field('Social frequency', '<select id="x_freq">' + opts([['','Default (quarterly, or Contact Frequency above)']].concat(C.Frequencies.map(function(f) { return [f.key, f.name]; })), o.frequency || '') + '</select>') +
      field('Pause calls until', '<input type="date" id="x_pause" value="' + esc(o.pausedUntil || '') + '">') +
      field('Start over', '<label class="check"><input type="checkbox" id="x_restart"> Restart at cycle 1 when saved</label>') +
      '</div></details>';
    html += '<h3>Other people in this household</h3><div id="x_people">' + h.people.map(personRow).join('') + '</div><button class="btn small" type="button" id="x_addPerson">Add person</button>';
    html += '<details class="bio" open><summary>Gaps (' + gaps.length + ')</summary>' + (gaps.map(function(g) { return '<div class="gap ' + g.priority + '"><b>' + g.code + '</b> ' + esc(g.name) + (g.text ? '<div class="muted">' + esc(g.text) + '</div>' : '') + '</div>'; }).join('') || '<p class="muted">None selected.</p>') + '</details>';
    var notes = CRM.notesOf(h), ms = CRM.meetings(h), ts = nodeOps.getContactTasks(h), log = CRM.log(h.id).slice().reverse(), hist = state.db.stageLog.filter(function(s) { return s.hid === h.id; }).reverse();
    html += '<details class="bio" open><summary>Notes (' + notes.length + ')</summary>' + (notes.map(function(x) {
      return '<div class="bio-note"><div class="muted">' + when(x.at) + ' · ' + (x.kind === 'contact' ? '<b class="green">Contact</b> by ' + esc(chName(x.channel).toLowerCase() || 'unknown') : 'For information only') + ' · ' + esc(x.title) + (x.revisions && x.revisions.length ? ' · edited ' + x.revisions.length + ' time' + (x.revisions.length > 1 ? 's' : '') : '') + '</div><textarea rows="' + Math.min(10, Math.max(2, (x.notes || '').split('\n').length)) + '" data-note="' + x.id + '">' + esc(x.notes || '') + '</textarea></div>';
    }).join('') || '<p class="muted">None yet.</p>') + '</details>';
    function list(t, arr, fn) { return '<details class="bio"><summary>' + t + ' (' + arr.length + ')</summary>' + (arr.map(function(x) { return '<div class="bio-line">' + fn(x) + '</div>'; }).join('') || '<p class="muted">None.</p>') + '</details>'; }
    html += list('Meetings', ms.slice().reverse(), function(x) { return when(x.start) + ' · ' + esc(x.title) + ' · ' + esc(typeName(x.mtype)) + ' · ' + x.status + (x.location ? ' · ' + esc(x.location) : ''); });
    html += list('Tasks', ts, function(x) { return esc(x.title) + ' · ' + esc(U.labelStatus(x.status)) + (x.due ? ' · ' + when(x.due) : ''); });
    html += list('Attempt log', log, function(x) { return when(x.at) + ' · ' + esc(chName(x.channel) || 'channel unknown') + ' · ' + ({success: 'reached', missed: 'missed', unknown: 'result unknown (older version)'}[x.result]) + (x.notes ? '<div class="muted">' + esc(x.notes) + '</div>' : ''); });
    html += list('Stage history', hist, function(x) { return when(x.at) + ' · ' + (x.from ? esc(CRM.stageName(x.from)) + ' to ' : '') + esc(CRM.stageName(x.to)); });
    return html;
  }
  function typeName(k) { var t = C.MeetingTypes.find(function(x) { return x[0] === k; }); return t ? t[1] : k; }

  function gapsCard(h) { return h ? nodeOps.getContactDescendants(h, 'Gaps')[0] || null : null; }
  function noteForm(n, o) {
    var h = nodeOps.findParentContact(n.id), g = gapsCard(h) || {slots: []};
    var contact = o.reached || n.kind === 'contact';
    return '<div class="grid2"><div class="field" style="grid-column:1/-1"><label>What is this note?</label><div class="radios">' +
      '<label><input type="radio" name="x_kind" value="info"' + (contact ? '' : ' checked') + '> For information only</label>' +
      '<label><input type="radio" name="x_kind" value="contact"' + (contact ? ' checked' : '') + '> I reached them</label></div></div>' +
      field('Date and time', '<input type="datetime-local" id="x_at" value="' + esc((n.at || CRM.stamp()).slice(0,16)) + '">') +
      '<div class="field" id="x_chWrap"><label>Channel</label><select id="x_channel">' + opts(C.NoteChannels, o.channel || n.channel || 'phone') + '</select></div></div>' +
      (n.revisions && n.revisions.length ? '<details class="bio"><summary>Earlier versions (' + n.revisions.length + ')</summary>' + n.revisions.slice().reverse().map(function(r) { return '<div class="bio-line"><span class="muted">' + when(r.edited_at) + '</span><div>' + esc(r.text) + '</div></div>'; }).join('') + '</details>' : '') +
      // The household's gaps, open for editing while the note is being written
      (h ? '<details class="bio" id="x_gaps"><summary>Gaps for ' + esc(CRM.displayName(h)) + ' (' + g.slots.length + ')</summary>' + gapsForm(g) + '</details>' : '');
  }
  function meetingForm(m) {
    var mins = m.start && m.end ? Math.max(15, Math.round((Date.parse(m.end + ':00Z') - Date.parse(m.start + ':00Z')) / 60000)) : 60;
    return (m.source === 'outlook' ? '<p class="muted">From your Outlook calendar. What you change here stays, unless the time changes in Outlook.</p>' : '') + '<div class="grid2">' + field('Date and time', '<input type="datetime-local" id="x_start" value="' + esc(m.start || '') + '">') +
      field('Minutes', '<input type="number" id="x_mins" min="15" step="15" value="' + mins + '">') +
      field('Type', '<select id="x_mtype">' + opts(C.MeetingTypes, m.mtype) + '</select>') +
      field('Location', '<input id="x_loc" value="' + esc(m.location || '') + '">') +
      field('Status', '<select id="x_mstatus">' + opts([['scheduled','Scheduled'],['held','Held'],['cancelled','Cancelled']], m.status) + '</select>') + '</div>';
  }
  function taskForm(t) {
    return '<div class="grid2">' + field('How often', '<select id="x_repeat">' + opts(C.Repeats, t.repeat || '') + '</select>') + '</div>' +
      '<p class="muted">A repeating task comes back on its next date once you mark it done.' + (t.doneLog && t.doneLog.length ? ' Last done ' + when(t.doneLog[t.doneLog.length - 1]) + ', ' + t.doneLog.length + ' time' + (t.doneLog.length > 1 ? 's' : '') + ' so far.' : '') + '</p>';
  }
  function gapsForm(g) {
    var lib = [['','No gap selected']].concat(C.Gaps.map(function(x) { return [x.code, x.code + ' · ' + x.name]; })), html = '<div id="x_tip" class="callout" hidden></div>';
    for(var i = 0; i < 8; i++) {
      var s = (g.slots || [])[i] || {};
      html += '<div class="gap-slot"><select data-slot="' + i + '">' + opts(lib, s.code || '') + '</select><p class="muted" data-sig="' + i + '"></p><textarea rows="2" data-text="' + i + '" placeholder="About this gap for this household">' + esc(s.text || '') + '</textarea></div>';
    }
    return html;
  }
  // Mismatch codes and the pairs that point to them (all of [a], any of [b])
  var PAIRS = [['X-1', /^W1-/, /^C-F1$/], ['X-2', /^W3-/, /^C-G[13]$/], ['X-3', /^W2-6$/, /^C-B3$/], ['X-4', /^W2-2$/, /^C-W1$/], ['X-5', /^W2-4$/, /^C-W[13]$/], ['X-6', /^W4-/, /^C-P[12]$/]];
  function gapsChanged(root) {
    root = root && root.querySelector ? root : area();
    function q(s) { return root.querySelector(s); }
    function qa(s) { return Array.from(root.querySelectorAll(s)); }
    var codes = qa('[data-slot]').map(function(s) { return s.value; });
    codes.forEach(function(c, i) {
      var g = C.Gaps.find(function(x) { return x.code === c; });
      q('[data-text="' + i + '"]').style.display = g ? '' : 'none';
      q('[data-sig="' + i + '"]').textContent = g ? g.signal + (g.solved ? ' (Solved in: ' + g.solved + ')' : '') : '';
    });
    var tips = PAIRS.filter(function(p) { return codes.indexOf(p[0]) === -1 && codes.some(function(c) { return p[1].test(c); }) && codes.some(function(c) { return p[2].test(c); }); })
      .map(function(p) { return p[0] + ' (' + C.Gaps.find(function(x) { return x.code === p[0]; }).signal + ')'; });
    q('#x_tip').hidden = !tips.length; q('#x_tip').textContent = 'These gaps together suggest ' + tips.join('; ');
  }

  function sizeField(n) { return field('Size (%, 150 is normal)', '<input type="number" id="x_size" min="50" max="300" step="10" value="' + Math.round(nodeOps.scaleOf(n) * 100) + '">'); }
  function treeForm(n) {
    if(n.isRoot) return '<div class="grid2">' + sizeField(n) + '</div><p class="muted">This is the root. Trees directly under it can be given a role in the call plan.</p>';
    var list = [['','Not labelled']].concat(C.Branches.map(function(b) { return ['branch:' + b.key, 'Branch: ' + b.name]; }))
      .concat(C.Stages.map(function(s) { return ['stage:' + s.key, (s.branch === 'coi' ? 'Stage: ' : 'Prospecting stage: ') + CRM.stageName(s.key)]; }));
    return '<div class="grid2">' + field('Role in the call plan', '<select id="x_label">' + opts(list, n.label || '') + '</select>') + sizeField(n) + '</div><p class="muted">Everything inside this tree takes its role, unless a tree further in has its own. An unlabelled tree inside a labelled one follows it.</p><button class="btn small" type="button" data-bio="exportTree">Export JSON</button>';
  }

  function fill(node, o) {
    var t = node.template, a = area();
    a.innerHTML = t === 'Household' ? householdForm(node) : t === 'Note' ? noteForm(node, o) : t === 'Meeting' ? meetingForm(node) : t === 'Gaps' ? gapsForm(node) : t === 'Task' ? taskForm(node) : t === 'Sub-Tree' ? treeForm(node) : '';
    if(q('[data-slot]')) { a.onchange = function() { gapsChanged(); }; gapsChanged(); } else a.onchange = null;
    if(t === 'Note') {
      var tog = function() { q('#x_chWrap').style.display = q('[name=x_kind]:checked').value === 'contact' ? '' : 'none'; };
      qa('[name=x_kind]').forEach(function(r) { r.onchange = tog; }); tog();
    }
    if(t === 'Household') {
      q('#x_addPerson').onclick = function() { q('#x_people').insertAdjacentHTML('beforeend', personRow({})); };
    }
    a.onclick = function(e) {
      var rm = e.target.closest('[data-remove-person]'); if(rm) { rm.closest('.person-row').remove(); return; }
      var b = e.target.closest('[data-bio]'); if(!b) return;
      // Save first, so nothing typed is lost. Stay put if the save is refused.
      window.DOM.saveEditBtn.click();
      if(window.DOM.editorBackdrop.style.display !== 'none') return;
      var h = CRM.byId(node.id), act = b.dataset.bio;
      if(!h) return;
      if(act === 'log') window.Attempt.openHousehold(h);
      if(act === 'meeting') window.Editor.createAndEdit(h, 'Meeting');
      if(act === 'task') window.Editor.createAndEdit(h, 'Task');
      if(act === 'gaps') openGaps(h);
      if(act === 'cairn') window.Cairn.open(h);
      if(act === 'export') window.Storage.exportFile('exports/households/' + h.id + '.json', JSON.stringify(CRM.record(h), null, 2));
      if(act === 'exportTree') exportTree(h);
      if(act === 'sfx') { h.crm.sfDismissed = true; commit(); }
      if(act === 'sf') window.Storage.exportFile('exports/salesforce/' + U.sanitize(h.title) + '-' + h.id.slice(0,8) + '.json', JSON.stringify(CRM.record(h), null, 2)).then(function() { h.crm.sfExportedAt = CRM.stamp(); commit(); });
    };
  }
  function commit() { window.Storage.markDirty(); window.Render.renderMindMap(); window.Render.buildList(); }
  // The Gaps window. It isn't a modal: it sits beside the Attempt window, so
  // notes and gaps can be filled in together. Changes are saved as they are made.
  var gapsFor = null, gapsSeen = false;
  function openGaps(h) {
    var box = window.DOM.gapsWindow;
    if(gapsFor && gapsFor !== h.id && !closeGaps()) return;
    if(gapsFor === h.id) return;
    gapsFor = h.id; gapsSeen = false;
    box.innerHTML = '<div class="aw-head"><b>Gaps · ' + esc(CRM.displayName(h)) + '</b><button class="btn small" type="button" data-g="close" aria-label="Close">×</button></div>' + gapsForm(gapsCard(h) || {slots: []}) + '<p class="muted">Saved as you go.</p>';
    gapsChanged(box);
    box.hidden = false;
    window.Movable.beside(box, window.DOM.attemptWindow);
  }
  // False when the same gap is picked twice, which can't be saved
  function keepGaps(force) {
    var box = window.DOM.gapsWindow, h = CRM.byId(gapsFor); if(!h) return true;
    var slots = readSlots(box), seen = {}, once = slots.filter(function(s) { var first = !seen[s.code]; seen[s.code] = true; return first; });
    if(once.length !== slots.length && !force) return false;
    if(putGaps(h, once, function() { if(!gapsSeen) window.UndoManager.capture('edit', {nodeId: h.id}); gapsSeen = true; })) {
      commit();
      var b = window.DOM.attemptWindow.querySelector('[data-a=gaps]');
      if(b && window.Attempt.household() === h.id) b.textContent = 'Gaps (' + once.length + ')';
    }
    return true;
  }
  function closeGaps(force) {
    if(!gapsFor) return true;
    if(!keepGaps(force)) { alert('The same gap is selected twice.'); return false; }
    window.DOM.gapsWindow.hidden = true; gapsFor = null;
    return true;
  }
  function init() {
    var box = window.DOM.gapsWindow;
    window.Movable(box, '.aw-head');
    box.addEventListener('click', function(e) { if(e.target.dataset.g === 'close') closeGaps(); });
    box.addEventListener('change', function() {
      gapsChanged(box);
      if(!keepGaps()) { var t = box.querySelector('#x_tip'); t.hidden = false; t.textContent = 'The same gap is selected twice. Change one of them to save.'; }
    });
  }
  function exportTree(n) {
    var hs = []; nodeOps.bfs(n, function(x) { if(x.template === 'Household') hs.push(CRM.record(x)); });
    window.Storage.exportFile('exports/subtrees/' + n.id + '_' + U.today() + '.json', JSON.stringify({guid: n.id, name: n.title, role: CRM.labelName(n) || null, exported: CRM.stamp(), households: hs}, null, 2));
  }

  function peopleFromForm() {
    return qa('.person-row').map(function(r) {
      var p = {}; r.querySelectorAll('[data-p]').forEach(function(i) { p[i.dataset.p] = i.value.trim(); }); return p;
    }).filter(function(p) { return Object.keys(p).some(function(k) { return p[k]; }); });
  }
  function readPattern() { var t = q('#x_pattern').value.trim(); return t ? t.split(/[\s,]+/).map(Number) : null; }

  // Returns a message when something must be fixed before saving.
  function check(node) {
    if(node.template === 'Meeting') {
      if(!q('#x_start').value) return 'Choose the meeting\'s date and time.';
      if(!(parseInt(q('#x_mins').value, 10) > 0)) return 'Enter how many minutes the meeting lasts.';
    }
    if(node.template === 'Note') {
      if(!q('#x_at').value) return 'Choose a date and time.';
      if(q('[name=x_kind]:checked').value === 'contact' && q('#x_at').value.slice(0,10) > U.today()) return 'A contact can\'t be in the future.';
    }
    if(q('[data-slot]')) {
      var codes = qa('[data-slot]').map(function(s) { return s.value; }).filter(Boolean);
      if(new Set(codes).size !== codes.length) return 'The same gap is selected twice.';
    }
    if(node.template === 'Household') {
      var p = readPattern();
      if(p && (p.some(function(n) { return !Number.isInteger(n) || n < 0 || n > 3; }) || !p[0])) return 'Attempts per workday must be numbers from 0 to 3, separated by commas, starting with at least 1.';
      var bad = null;
      peopleFromForm().forEach(function(x) {
        var v = window.Validation.validateNode({template: 'Household', fields: {'Email': x.email, 'Cell Number': x.cell, 'Phone': x.phone, 'Birthday': x.birthday}});
        if(!v.valid) bad = (x.first || 'Second person') + ': ' + Object.keys(v.errors).map(function(k) { return v.errors[k]; }).join('. ');
      });
      if(bad) return bad;
      if(q('#x_stage').value === 'stage:presentation' && CRM.stageKey(node) !== 'presentation' && !CRM.gapsOf(node).length &&
        !confirm('This household has no gaps selected. Move it to Presentation anyway?')) return 'Not saved. Add a gap or choose another stage.';
    }
    return null;
  }

  function readSlots(root) { root = root || area(); return Array.from(root.querySelectorAll('[data-slot]')).map(function(s, i) { return s.value ? {code: s.value, text: root.querySelector('[data-text="' + i + '"]').value.trim()} : null; }).filter(Boolean); }
  // Gaps edited inside a note go to the household's Gaps card, made if needed
  function saveNoteGaps(h) {
    if(h && q('[data-slot]')) putGaps(h, readSlots());
  }
  function putGaps(h, slots, before) {
    var g = gapsCard(h), was = g ? g.slots.map(function(s) { return {code: s.code, text: s.text || ''}; }) : [];
    if(JSON.stringify(slots) === JSON.stringify(was)) return false;
    if(before) before();
    if(!g) { g = nodeOps.newNode('Gaps', 'Gaps', h); h.children.push(g); }
    g.slots = slots; g.updatedAt = CRM.stamp();
    CRM.invalidate();
    return true;
  }

  function save(node, o, text) {
    var t = node.template;
    if(t === 'Household') {
      var c = CRM.ensure(node), ov = c.override;
      node.people = peopleFromForm();
      c.displayName = q('#x_name').value.trim(); c.leadSource = q('#x_source').value; c.type = q('#x_type').value; c.owner = q('#x_owner').value; c.large = q('#x_large').checked;
      ov.profile = q('#x_profile').value || null; ov.pattern = readPattern(); ov.frequency = q('#x_freq').value || null; ov.pausedUntil = q('#x_pause').value || null;
      node.title = CRM.displayName(node);
      qa('[data-note]').forEach(function(ta) {
        var n = nodeOps.findNode(ta.dataset.note).node;
        if(n) editText(n, ta.value);
      });
      if(text) {
        var x = nodeOps.newNode('Note', 'Note', node); x.notes = text; x.title = text.split('\n')[0].slice(0, 50); x.source = 'bio'; node.children.push(x);
      }
      CRM.invalidate();
      var to = q('#x_stage').value, r = roleOptions(node);
      if(to && to !== r.sel) CRM.moveTo(node, to);
      if(q('#x_restart').checked) CRM.restartNow(node);
    }
    if(t === 'Note') {
      if(!o.isNew && o.before !== node.notes) (node.revisions = node.revisions || []).push({text: o.before, edited_at: CRM.stamp()});
      node.kind = q('[name=x_kind]:checked').value;
      node.at = q('#x_at').value.slice(0,16);
      node.channel = node.kind === 'contact' ? q('#x_channel').value : '';
      if((node.title === 'Note' || !node.title) && node.notes) node.title = node.notes.split('\n')[0].slice(0, 50);
      if(o.meetingId) {
        var m = nodeOps.findNode(o.meetingId).node;
        if(m) { m.status = 'held'; node.meetingId = m.id; node.source = 'meeting'; }
      }
      CRM.invalidate();
      CRM.syncNote(node, node.source);
      saveNoteGaps(nodeOps.findParentContact(node.id));
    }
    if(t === 'Meeting') {
      // A meeting nobody named goes by its type, and follows it when that changes
      if(!node.title || node.title === 'Meeting' || node.title === typeName(node.mtype)) node.title = typeName(q('#x_mtype').value);
      node.start = q('#x_start').value.slice(0,16);
      node.end = new Date(Date.parse(node.start + ':00Z') + parseInt(q('#x_mins').value, 10) * 60000).toISOString().slice(0,16);
      node.mtype = q('#x_mtype').value; node.location = q('#x_loc').value.trim();
      var was = node.status; node.status = q('#x_mstatus').value;
      CRM.invalidate();
      var h = nodeOps.findParentContact(node.id);
      if(node.status === 'cancelled' && was !== 'cancelled') CRM.cancelMeeting(node);
      if(node.status === 'held' && was !== 'held' && h) { node.status = was; setTimeout(function() { window.Worklist.held(node); }, 0); }
    }
    if(t === 'Task') {
      node.repeat = q('#x_repeat').value;
      if(node.repeat && !node.due) node.due = U.today();
      node.repeatDay = node.due ? +node.due.slice(8,10) : 0;
      if(node.status === 'done' && node.repeat) CRM.completeTask(node);
    }
    if(t === 'Gaps') {
      node.slots = readSlots();
      node.updatedAt = CRM.stamp(); node.title = 'Gaps';
    }
    if(t === 'Sub-Tree') { var pc = parseInt(q('#x_size').value, 10); if(pc > 0 && pc !== Math.round(nodeOps.scaleOf(node) * 100)) nodeOps.setScale(node, pc / 100); }
    if(t === 'Sub-Tree' && !node.isRoot) setRole(node, q('#x_label').value || null);
  }
  // Projects are things to do, so a tree with people in it can't be one
  function setRole(n, label) {
    var people = false;
    if(label === 'branch:projects') nodeOps.bfs(n, function(x) { if(x.template === 'Household') people = true; });
    if(people) { window.TouchTracker.showToast('"' + n.title + '" holds people, so it can\'t be a Projects tree.'); return false; }
    n.label = label; CRM.invalidate();
    return true;
  }
  function editText(n, v) {
    v = v.trim(); if(v === (n.notes || '').trim()) return;
    n.revisions = n.revisions || [];
    n.revisions.push({text: n.notes, edited_at: CRM.stamp()}); n.notes = v;
  }
  return {init: init, closeGaps: closeGaps, fill: fill, check: check, save: save, openGaps: openGaps, when: when, chName: chName, typeName: typeName, opts: opts, setRole: setRole};
})();
