// The Tasks view: today's meetings, warm-up and call blocks, in the order the
// CRM decides. Also holds the lists for review (dark, stuck, missing details).
window.Worklist = (function() {
  var CRM = window.CRM, C = window.CrmConfig, U = window.Utils, state = window.AppState, dom = window.DOM, esc = U.esc;
  var FILTERS = [['all','All'],['prospect','Prospecting'],['coi','COI'],['clients','Clients'],['social','Social'],['projects','Projects'],['dark','Dark review'],['stuck','Stuck'],['missing','Missing details'],['cards','Task cards']];
  var GROUPS = [['prospect','Prospecting'],['coi','COI'],['clients','Clients'],['social','Social']];
  var LIMITS = [[5,'5'],[10,'10'],[20,'20'],[0,'All']];
  var building = false;

  function btn(act, id, label, cls) { return '<button class="btn small ' + (cls || '') + '" type="button" data-w="' + act + '" data-id="' + esc(id) + '">' + label + '</button>'; }
  function money(n) { return '$' + Math.round(n).toLocaleString('en-CA'); }

  // Everyone's phone numbers and emails, ready to click
  function reach(h) {
    var ps = CRM.people(h), out = ps.map(function(p) {
      var x = [p.cell, p.phone].filter(Boolean).map(function(v) { return U.phoneLink(v); }).concat(U.emailLink(p.email)).filter(Boolean);
      return x.length ? '<span>' + (ps.length > 1 && p.first ? '<b>' + esc(p.first) + '</b> ' : '') + x.join(' · ') + '</span>' : '';
    }).filter(Boolean);
    return '<div class="reach">' + (out.join('') || '<span class="muted">No phone or email yet</span>') + '</div>';
  }
  function first(on) { return on ? '<span class="chip nextchip">Next</span> ' : ''; }
  function blockChip(r) { return ' <span class="chip">' + CRM.cfg().blocks[r.block].name + '</span>' + (r.late ? ' <span class="chip late">Carried over</span>' : ''); }

  function householdRow(r, isNext) {
    var h = r.h, n = CRM.counts(h), p = CRM.place(h), a = CRM.advice(h), cad = h.crm.cad, tasks = CRM.dueTasks(h), v = CRM.aum(h), next = h.fields['Next Contact'];
    return '<div class="row work' + (isNext ? ' next' : '') + (r.soon ? ' soon' : '') + '" data-hid="' + h.id + '"><div class="grow"><div class="title">' + first(isNext) + esc(CRM.displayName(h)) + (p.stage ? ' <span class="chip">' + esc(p.stage.name) + '</span>' : '') + (v ? ' <span class="chip aum">' + money(v) + '</span>' : '') +
        (r.soon ? ' <span class="chip">' + (CRM.why(h) === 'meeting' ? 'Meeting ' : 'Next contact ') + U.formatDateDisplay(next) + '</span>' : blockChip(r)) + '</div>' + reach(h) +
      '<div class="goal">' + esc(a.goal) + ' by ' + ({phone: 'phone', text: 'text', email: 'email', linkedin: 'LinkedIn'}[a.channel]) + (a.ask.length ? '. Also ask for: ' + esc(a.ask.join(', ')) : '') + '</div>' +
      tasks.map(function(t) { return '<div class="goal due">Task: ' + esc(t.title) + ' (due ' + U.formatDateDisplay(t.due) + ')</div>'; }).join('') +
      '<div class="crumbs">' + (r.soon ? '' : 'Cycle ' + cad.cycle + ' · day ' + (cad.day + 1) + ' · attempt ' + r.n + ' of ' + r.of + ' · ') + 'since last successful: <b class="' + (n.since > CRM.cfg().redSinceSuccess ? 'red' : '') + '">' + n.since + '</b> · ever: ' + n.ever + '</div></div>' +
      '<div class="right">' + btn('attempt', h.id, 'Attempt', r.soon ? '' : 'accent') + btn('open', h.id, 'Open') + '</div></div>';
  }
  function clientRow(r, isNext) {
    var c = r.client, links = [U.phoneLink(c.phone), U.emailLink(c.email)].filter(Boolean).join(' · ');
    return '<div class="row work' + (isNext ? ' next' : '') + (r.soon ? ' soon' : '') + '"><div class="grow"><div class="title">' + first(isNext) + esc(c.name) + ' <span class="chip client">Client ' + esc(c.segment) + '</span>' + (r.info.reviewLate ? ' <span class="chip late">Review overdue</span>' : '') +
      (r.soon ? ' <span class="chip">' + (r.info.isDue ? 'Due' : 'Next contact ' + U.formatDateDisplay(r.info.due)) + '</span>' : r.warm ? ' <span class="chip">Warm-up</span>' : blockChip(r)) + '</div><div class="reach">' + (links || '<span class="muted">No phone or email in the client list</span>') + '</div>' +
      '<div class="crumbs">Last phone touch: ' + (r.info.last ? U.formatDateDisplay(r.info.last) : 'never') + (r.soon ? '' : ' · attempt ' + r.n + ' of ' + r.of) + '</div></div><div class="right">' + btn('client', r.info.key, 'Attempt', r.soon ? '' : 'accent') + '</div></div>';
  }
  function meetingRow(m) {
    var h = window.NodeOps.findParentContact(m.id), over = CRM.meetingEnded(m), type = window.CardForms.typeName(m.mtype);
    return '<div class="row' + (over ? ' ask' : '') + '"><div class="grow"><div class="title">' + esc(h ? CRM.displayName(h) : m.title) + ' <span class="chip">' + esc(type) + '</span></div>' + (m.title && m.title !== type ? '<div class="goal">' + esc(m.title) + '</div>' : '') + (h ? reach(h) : '') + '<div class="crumbs">' + window.CardForms.when(m.start) + (m.location ? ' · ' + esc(m.location) : '') + '</div></div><div class="right">' +
      (over ? '<span>Was it held?</span>' + btn('held', m.id, 'Held', 'accent') + btn('nothold', m.id, 'New time') + btn('cancelm', m.id, 'Cancelled') : btn('open', m.id, 'Open')) + '</div></div>';
  }
  function simpleRow(h, text, extra) {
    return '<div class="row"><div class="grow"><div class="title">' + esc(CRM.displayName(h)) + ' <span class="chip">' + esc(CRM.stageName(CRM.stageKey(h))) + '</span></div>' + reach(h) + '<div class="crumbs">' + esc(text) + '</div></div><div class="right">' + (extra || '') + btn('open', h.id, 'Open') + '</div></div>';
  }
  // The next contacts of one kind: today's list in order, then whoever is due soonest.
  // Clients beyond today's few show only under the Clients filter.
  function groupRows(key, plan) {
    var rows = plan.rows.filter(function(r) { return key === 'clients' ? r.type === 'client' : r.type === 'household' && CRM.place(r.h).character === key; }), today = rows.length;
    var on = rows.map(function(r) { return key === 'clients' ? r.info.key : r.h; });
    if(key === 'clients') {
      if(state.listFilter !== 'clients') return {rows: rows, today: today};
      var day = CRM.dayRecord().warm || [];
      rows = rows.concat(CRM.clients().map(function(c) { return {type: 'client', client: c, info: CRM.clientInfo(c), soon: true}; })
        .filter(function(r) { return r.info.due !== null && on.indexOf(r.info.key) === -1 && !r.info.doneToday && day.indexOf(r.info.key) === -1; })
        .sort(function(a, b) { return a.info.due < b.info.due ? -1 : a.info.due > b.info.due ? 1 : 0; }));
    } else rows = rows.concat(CRM.upcoming(key).filter(function(h) { return on.indexOf(h) === -1; }).map(function(h) { return {type: 'household', h: h, soon: true}; }));
    return {rows: rows, today: today};
  }
  function section(title, sub, html) { return '<div class="block-head"><h3>' + title + '</h3><span class="muted">' + (sub || '') + '</span></div>' + html; }

  function build() {
    if(!state.map || building) return;
    building = true;
    CRM.invalidate();
    if(CRM.refresh() && !state.pristine) window.Storage.markDirty();
    building = false;
    cheer(CRM.takeMoves());
    updateCount();
    renderNotice();
    if(!dom.listView.classList.contains('active')) return;
    var f = state.listFilter, plan = CRM.plan(), html = '', cf = CRM.cfg(), hs = CRM.households();
    dom.statusFilters.innerHTML = FILTERS.map(function(x) {
      var n = x[0] === 'dark' ? hs.filter(CRM.isDark).length : x[0] === 'stuck' ? hs.filter(CRM.stuck).length : 0;
      return '<button class="btn' + (f === x[0] ? ' active' : '') + '" type="button" data-filter="' + x[0] + '">' + x[1] + (n ? ' (' + n + ')' : '') + '</button>';
    }).join('');
    dom.showLimit.innerHTML = '<span class="muted">Show next</span> <span class="toggle">' + LIMITS.map(function(x) { return '<button class="btn' + (cf.perGroup === x[0] ? ' active' : '') + '" type="button" data-limit="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</span>';

    if(f === 'dark') html = section('Dark review', 'More than ' + cf.darkEver + ' attempts with no contact. They stay off the call list until you decide.',
      hs.filter(CRM.isDark).map(function(h) { return simpleRow(h, 'Attempts ever: ' + CRM.counts(h).ever, btn('reset', h.id, 'Reset') + btn('dqa', h.id, 'Disqualify: assets') + btn('dqi', h.id, 'Disqualify: interest')); }).join('') || empty('No dark cards.'));
    else if(f === 'stuck') html = section('Stuck', 'Past the time limit for their stage', hs.filter(CRM.stuck).map(function(h) { var s = CRM.stuck(h); return simpleRow(h, s.days + ' days in this stage. The limit is ' + s.limit + '.'); }).join('') || empty('Nobody is stuck.'));
    else if(f === 'missing') {
      var act = hs.filter(function(h) { return ['prospect','coi','social'].indexOf(CRM.place(h).character) !== -1 && CRM.missing(h).length; }).sort(CRM.order);
      html = section('Missing details', act.length + ' households', act.map(function(h) { return simpleRow(h, 'Missing: ' + CRM.missing(h).join(', ') + (CRM.why(h) === 'unreachable' ? '. No way to reach them, so they are not on the call list.' : '')); }).join('') || empty('Nothing missing.'));
    } else if(f === 'cards') {
      var ts = []; window.NodeOps.bfs(state.map, function(n) { if(n.template === 'Task') ts.push(n); });
      ts.sort(function(a, b) { return (a.status === 'done') - (b.status === 'done') || ((a.due || '9') < (b.due || '9') ? -1 : 1); });
      html = section('Task cards', ts.length + '', ts.map(taskRow).join('') || empty('No task cards.'));
    } else {
      var ms = []; window.NodeOps.bfs(state.map, function(n) { if(n.template === 'Meeting' && n.status === 'scheduled' && (CRM.meetingEnded(n) || n.start.slice(0,10) === plan.date)) ms.push(n); });
      ms.sort(function(a, b) { return a.start < b.start ? -1 : 1; });
      if(f === 'all' && ms.length) html += section('Meetings', 'Today, and any waiting for an answer', ms.map(meetingRow).join(''));
      var pt = CRM.projectTasks().filter(function(t) { return t.status !== 'done' && t.status !== 'cancelled'; });
      var dueNow = pt.filter(function(t) { return t.due && t.due <= plan.date; });
      if(f === 'projects') html += section('Projects', 'Things to do, soonest first', pt.map(taskRow).join('') || empty('No project tasks. Add a Task card to your Projects tree.'));
      else if(!plan.workday) html += empty('Today isn\'t a workday, so there are no calls planned.');
      else {
        var show = cf.perGroup, next = plan.rows.find(function(r) { return r.h && r.block === CRM.blockNow() && CRM.place(r.h).character === 'prospect'; }) || plan.rows[0];
        GROUPS.forEach(function(g) {
          if(f !== 'all' && f !== g[0]) return;
          var x = groupRows(g[0], plan), list = show ? x.rows.slice(0, show) : x.rows;
          var none = g[0] === 'clients' && !CRM.clients().length ? 'No client list yet. Use Clients CSV in the toolbar.' : g[0] === 'clients' ? ((CRM.dayRecord().warm || []).length ? 'Today\'s clients are done.' : 'No clients to call today.') : 'Nobody to contact here.';
          html += section(g[1], (x.today ? x.today + ' on today\'s list' : 'Nothing due today') + (x.rows.length > list.length ? ' · showing the next ' + list.length + ' of ' + x.rows.length : ''),
            list.map(function(r) { return r.type === 'client' ? clientRow(r, r === next) : householdRow(r, r === next); }).join('') || empty(none));
        });
        var foot = [];
        if(plan.deferred.length) foot.push(plan.deferred.length + ' moved to the next workday by the daily limit of ' + plan.cap);
        if(plan.used + plan.planned < cf.dailyMin) foot.push('Today adds up to ' + (plan.used + plan.planned) + ' attempts, short of ' + cf.dailyMin + '. ' + (plan.waiting ? '' : 'Add leads to fill the day.'));
        if(plan.waiting) foot.push(plan.waiting + ' waiting to start');
        if(foot.length) html += '<p class="muted foot">' + foot.join(' · ') + '</p>';
      }
      if(f === 'all' && dueNow.length) html += section('Projects', 'Due today or late', dueNow.map(taskRow).join(''));
      if(f === 'clients') html += window.Clients.listHtml();
      if(f === 'all') {
        var loose = []; window.NodeOps.bfs(state.map, function(n) {
          if(n.template !== 'Task' || n.status === 'done' || n.status === 'cancelled' || !n.due || n.due > plan.date || CRM.isProject(n)) return;
          var h = window.NodeOps.findParentContact(n.id);
          if(!h || !plan.rows.some(function(r) { return r.h === h; })) loose.push(n);
        });
        if(loose.length) html += section('Other tasks due', '', loose.map(taskRow).join(''));
      }
    }
    dom.taskList.innerHTML = html;
  }
  // One small firework when a prospect reaches Discovery from an earlier stage
  function cheer(moved) {
    var up = moved.find(function(m) {
      var from = CRM.stageDef(m.from);
      return m.to === 'discovery' && !(from && (from.counts === 'won' || from.rank > 4));
    });
    if(!up) return;
    var el = dom.mindmapView.classList.contains('active') && dom.nodeLayer.querySelector('.node[data-id="' + up.h.id + '"]'), r = el && el.getBoundingClientRect();
    var x = r ? r.left + r.width / 2 : -1, y = r ? r.top + r.height / 2 : -1;
    if(x < 0 || y < 0 || x > innerWidth || y > innerHeight) { x = innerWidth / 2; y = innerHeight / 3; }
    window.Attempt.pop(x, y);
  }
  function taskRow(t) {
    var h = window.NodeOps.findParentContact(t.id), late = t.due && t.due < U.today() && t.status !== 'done' && t.status !== 'cancelled';
    return '<div class="row"><div class="grow"><div class="title">' + esc(t.title) + '' + (t.repeat ? ' <span class="chip">' + esc((C.Repeats.find(function(x) { return x[0] === t.repeat; }) || ['', ''])[1]) + '</span>' : '') + '</div>' + (t.notes ? '<div class="goal">' + esc(t.notes.slice(0, 160)) + '</div>' : '') + (h ? reach(h) : '') + '<div class="crumbs">' + esc(h ? CRM.displayName(h) : window.NodeOps.crumbsOf(t.id).join(' / ')) + '</div></div><div class="right"><span class="badge">' + esc(U.labelStatus(t.status)) + '</span>' + (t.due ? '<span class="badge' + (late ? ' danger' : '') + '">' + U.formatDateDisplay(t.due) + '</span>' : '') + (t.status !== 'done' ? btn('donet', t.id, 'Done') : '') + btn('open', t.id, 'Open') + '</div></div>';
  }
  function empty(t) { return '<p class="muted foot">' + esc(t) + '</p>'; }

  function updateCount() {
    var n = CRM.countsToday(), cf = CRM.cfg();
    dom.todayCount.textContent = n + ' / ' + cf.dailyMin;
    dom.todayCount.closest('.today-count').title = 'Attempts today. Goal ' + cf.dailyMin + ', limit ' + cf.dailyCap;
    dom.todayBar.style.width = Math.min(100, n / Math.max(1, cf.dailyMin) * 100) + '%';
  }
  // One strip under the toolbar for things that need Jon.
  function renderNotice() {
    var parts = [], un = CRM.unlabelled(), info = window.Storage.info();
    if(info.pristine) parts.push('This is a new, empty CRM. Connect your CRM folder, or <button class="link" type="button" data-n="old">import an old save</button>.');
    else if(un.length) {
      var hn = un.reduce(function(s, x) { return s + x.count; }, 0);
      parts.push('<b>' + un.length + (un.length === 1 ? ' tree has' : ' trees have') + ' no role yet:</b> ' + un.slice(0, 5).map(function(x) { return esc(x.root ? 'cards directly under the root' : x.node.title) + ' (' + x.count + ')'; }).join(', ') + (un.length > 5 ? ' and ' + (un.length - 5) + ' more' : '') + '. ' + (hn ? 'Their ' + hn + ' households get no calls. ' : '') + '<button class="link" type="button" data-n="roles">Set roles</button>');
    }
    if(state.db.tasksCleared) parts.push('Version 15.1 started with a clean task list: ' + state.db.tasksCleared + ' old task card' + (state.db.tasksCleared > 1 ? 's were' : ' was') + ' cleared. A copy from before is ' + (window.FilePersistence.isConnected() ? 'in backups/permanent' : 'kept in this browser until you connect your folder') + '. <button class="link" type="button" data-n="cleared">OK</button>');
    if(!info.pristine && window.FilePersistence.isSupported() && !window.FilePersistence.isConnected()) parts.push(window.FilePersistence.needsPermission() ? 'The browser asks for permission to use your CRM folder again. Nothing is saved to it until then. <button class="link" type="button" data-n="folder">Allow</button>' : 'No CRM folder is connected, so there are no backups on disk. <button class="link" type="button" data-n="folder">Connect</button>');
    var cl = state.db.clients;
    if(cl && U.daysBetween(cl.importedAt, U.today()) > CRM.cfg().csvMaxAgeDays) parts.push('The Salesforce client list is ' + U.daysBetween(cl.importedAt, U.today()) + ' days old. <button class="link" type="button" data-n="csv">Import a new one</button>');
    var h = parts.map(function(p) { return '<div>' + p + '</div>'; }).join('');
    if(dom.notice.innerHTML !== h) dom.notice.innerHTML = h;
    dom.notice.hidden = !parts.length;
  }

  function held(m) {
    var h = window.NodeOps.findParentContact(m.id); if(!h) return;
    window.Editor.createAndEdit(h, 'Note', {reached: true, channel: 'meeting', meetingId: m.id});
    var at = window.DOM.extraArea.querySelector('#x_at'); if(at && m.start) at.value = m.start;
  }
  function changed(kind) { window.Storage.markDirty(); window.Render.renderMindMap(); build(); }
  function act(a, id) {
    var n = window.NodeOps.findNode(id).node;
    if(a === 'attempt') window.Attempt.openHousehold(n);
    if(a === 'client') window.Attempt.openClient(CRM.clients().find(function(c) { return CRM.clientKey(c) === id; }));
    if(a === 'open') window.Editor.openEditor(id);
    if(a === 'held') held(n);
    if(a === 'nothold') window.Editor.openEditor(id);
    if(['cancelm','reset','dqa','dqi','donet'].indexOf(a) === -1) return;
    window.UndoManager.capture('edit', {nodeId: id});
    if(a === 'cancelm') CRM.cancelMeeting(n);
    if(a === 'reset') { n.crm.darkResetAt = CRM.stamp() + '~'; CRM.invalidate(); CRM.restartNow(n); }
    if(a === 'dqa') CRM.moveTo(n, 'stage:dq_assets');
    if(a === 'dqi') CRM.moveTo(n, 'stage:dq_interest');
    if(a === 'donet') { CRM.completeTask(n); if(n.repeat) window.TouchTracker.showToast('Done. Back on ' + U.formatDateDisplay(n.due) + '.'); }
    changed();
  }

  // ---------- roles window ----------
  function openRoles() {
    var rows = [], C2 = C;
    window.NodeOps.bfs(state.map, function(n, p, d) { if(n.template === 'Sub-Tree' && !n.isRoot && !inHousehold(n)) rows.push({n: n, d: d}); });
    // depth-first order, so nested trees sit under their parent
    var ord = []; (function walk(n) { ord.push(n.id); n.children.forEach(walk); })(state.map);
    rows.sort(function(a, b) { return ord.indexOf(a.n.id) - ord.indexOf(b.n.id); });
    var options = [['','Not labelled']].concat(C2.Branches.map(function(b) { return ['branch:' + b.key, b.name]; })).concat(C2.Stages.map(function(s) { return ['stage:' + s.key, (s.branch === 'coi' ? '' : 'Prospecting › ') + CRM.stageName(s.key)]; }));
    var un = CRM.unlabelled().map(function(x) { return x.node.id; });
    window.Popup.open('Set tree roles', '<p class="muted">Pick what each of your trees is for. A tree inside another follows its parent unless you give it a role or colours of its own. Trees without a role get no calls.<br>A colour set here covers every card in the tree, also cards you coloured one by one. A card moved to another tree takes the colours of that tree.</p><div class="roles"><div class="role-row role-head"><span class="grow">Tree</span><span>Role</span><span>Background</span><span>Frame</span><span>Size %</span></div>' + (rows.map(function(r) {
      var c = 0; window.NodeOps.bfs(r.n, function(x) { if(x.template === 'Household') c++; });
      var hint = r.n.label ? '' : suggest(r.n);
      return '<div class="role-row' + (un.indexOf(r.n.id) !== -1 ? ' need' : '') + '" style="padding-left:' + (r.d - 1) * 20 + 'px"><span class="grow">' + esc(r.n.title) + ' <span class="muted">' + c + (hint ? ' · looks like ' + hint : '') + '</span></span><select data-role="' + r.n.id + '">' + window.CardForms.opts(options, r.n.label || '') + '</select>' + tint(r.n, 'bg', 'Background') + tint(r.n, 'frame', 'Frame') + '<input type="number" min="50" max="300" step="10" data-size="' + r.n.id + '" aria-label="Size of ' + esc(r.n.title) + ' in percent" value="' + Math.round(window.NodeOps.scaleOf(r.n) * 100) + '"></div>';
    }).join('') || '<p class="muted">No trees yet.</p>') + '</div>', [
      ['Add the missing trees', '', function() { window.UndoManager.capture('edit', {}); applyRoles(); CRM.addAllTrees(); changed(); openRoles(); }],
      ['Cancel', '', window.Popup.close],
      ['Save roles', 'accent', function() { window.UndoManager.capture('edit', {}); applyRoles(); changed(); window.Popup.close(); }]
    ], true);
    dom.popupBody.querySelector('.roles').oninput = function(e) { if(e.target.dataset.tint) e.target.closest('.tint').classList.remove('unset'); };
    dom.popupBody.querySelector('.roles').onclick = function(e) { if(e.target.dataset.untint) e.target.closest('.tint').classList.add('unset'); };
  }
  // A colour input can't be empty, so .unset marks a tree without one of its own
  function tint(n, key, name) {
    var own = n.treeColor && n.treeColor[key], seen = own || CRM.treeColor(n)[key] || (key === 'bg' ? '#ffffff' : (CRM.placeUnder(n).branch || {color: '#475569'}).color);
    return '<span class="tint' + (own ? '' : ' unset') + '"><input type="color" data-tint="' + key + '" data-id="' + n.id + '" aria-label="' + name + ' colour of ' + esc(n.title) + '" value="' + seen + '"><button class="btn small" type="button" data-untint="1" title="No colour of its own" aria-label="Clear">×</button></span>';
  }
  function inHousehold(n) { while((n = CRM.parentOf(n))) if(n.template === 'Household') return true; return false; }
  function applyRoles() { document.querySelectorAll('[data-role]').forEach(function(s) { var n = CRM.byId(s.dataset.role); if(n && (n.label || '') !== s.value) window.CardForms.setRole(n, s.value || null); });
    document.querySelectorAll('[data-tint="bg"]').forEach(function(i) {
      var n = CRM.byId(i.dataset.id), f = document.querySelector('[data-tint="frame"][data-id="' + i.dataset.id + '"]'); if(!n) return;
      function get(x) { return x.closest('.tint').classList.contains('unset') ? null : x.value; }
      CRM.setTreeColor(n, get(i), get(f));
    });
    document.querySelectorAll('[data-size]').forEach(function(i) { var n = CRM.byId(i.dataset.size), v = parseInt(i.value, 10); if(n && v > 0 && v !== Math.round(window.NodeOps.scaleOf(n) * 100)) window.NodeOps.setScale(n, v / 100); });
    CRM.invalidate();
  }
  function suggest(n) {
    var t = n.title.toLowerCase(), coi = 0, all = 0;
    if(/\bcois?\b|centre.?of.?influence|center.?of.?influence|referral/.test(t)) return 'COI';
    if(/social|friend|family/.test(t)) return 'Social';
    if(/board|community|volunteer|charit/.test(t)) return 'Community Work';
    if(/project|to.?do/.test(t)) return 'Projects';
    if(/client/.test(t)) return 'Won Clients';
    if(/lead|prospect|mailing|seminar|linkedin|csv import/.test(t)) return 'Lead';
    n.children.forEach(function(c) { if(c.template === 'Household') { all++; if(c.oldType === 'COI') coi++; } });
    return all && coi / all > 0.5 ? 'COI' : '';
  }

  function init() {
    dom.taskList.addEventListener('click', function(e) {
      var b = e.target.closest('[data-w]');
      if(b) { act(b.dataset.w, b.dataset.id); return; }
      var r = e.target.closest('[data-hid]'); if(r && !e.target.closest('a')) window.Render.selectNode(r.dataset.hid);
    });
    dom.taskList.addEventListener('dblclick', function(e) {
      var r = e.target.closest('[data-hid]'); if(r && !e.target.closest('.btn')) window.Render.reveal(r.dataset.hid);
    });
    dom.statusFilters.addEventListener('click', function(e) { var b = e.target.closest('[data-filter]'); if(b) { state.listFilter = b.dataset.filter; build(); } });
    dom.showLimit.addEventListener('click', function(e) {
      var b = e.target.closest('[data-limit]'); if(!b) return;
      state.db.config.perGroup = +b.dataset.limit;
      if(!state.pristine) window.Storage.markDirty();
      build();
    });
    dom.notice.addEventListener('click', function(e) {
      var n = e.target.dataset && e.target.dataset.n;
      if(n === 'roles') openRoles();
      if(n === 'folder') dom.crmFolderBtn.click();
      if(n === 'csv') window.Clients.open();
      if(n === 'cleared') { state.db.tasksCleared = 0; window.Storage.markDirty(); renderNotice(); }
      if(n === 'old') window.ImportUI.choose();
    });
    dom.rolesBtn.onclick = openRoles;
    // Move through the day: blocks change, meetings end, midnight passes
    setInterval(function() { if(!window.Popup.isOpen() && dom.editorBackdrop.style.display !== 'flex') build(); }, 60000);
  }
  return {build: build, renderNotice: renderNotice, init: init, held: held, openRoles: openRoles, updateCount: updateCount};
})();
