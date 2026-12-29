// Rendering Functions
window.Render = (function() {
  var utils = window.Utils;
  var config = window.AppConfig;
  var state = window.AppState;
  var dom = window.DOM;
  var nodeOps = window.NodeOps;
  var CRM = window.CRM;

  function clearLayers() {
    dom.nodeLayer.innerHTML = '';
    dom.linkLayer.innerHTML = '';
  }

  function money(n) { return '$' + Math.round(n).toLocaleString('en-CA'); }

  function updateStats() {
    var tasks = 0, t = CRM.totals(state.map);
    nodeOps.bfs(state.map, function(n) { if(n.template === 'Task' && n.status !== 'done' && n.status !== 'cancelled') tasks++; });
    dom.statContacts.textContent = CRM.households().length;
    dom.statPotential.textContent = money(t.potential) + (t.large ? ' (large: ' + money(t.large) + ')' : '');
    dom.statWon.textContent = money(t.won);
    dom.statTasks.textContent = tasks;
  }

  function highlightSelection() {
    // .node cards live inside #stage, which is scaled by state.zoom - a
    // fixed CSS px outline would visually shrink to nothing when zoomed
    // way out, so divide by zoom to keep a consistent on-screen thickness
    // and reach at any zoom level.
    var zoom = (state.zoom && state.zoom > 0) ? state.zoom : 1;
    var width = 3 / zoom;
    var singleOffset = 3 / zoom;
    var multiOffset = 9 / zoom; // keeps multi's total reach at 2x single's (width+offset: 12 vs 6)

    utils.$$('.node', dom.nodeLayer).forEach(function(el) {
      var isMulti = state.multiSelectedIds && state.multiSelectedIds.has(el.dataset.id);
      var isSingle = el.dataset.id === state.selectedId;
      if(isMulti || isSingle) {
        el.style.outline = width + 'px solid #ffffff';
        el.style.outlineOffset = (isMulti ? multiOffset : singleOffset) + 'px';
      } else {
        el.style.outline = 'none';
        el.style.outlineOffset = '0';
      }
    });
  }

  function selectNode(id) {
    state.selectedId = id;
    highlightSelection();
  }

  function drawLinks(cardMap, visible) {
    dom.linkLayer.innerHTML = '';
    var g = document.createElementNS('http://www.w3.org/2000/svg','g');
    g.setAttribute('fill','none');
    dom.linkLayer.appendChild(g);

    nodeOps.bfs(state.map, function(n,p) {
      if(!p) return;
      if(!visible.has(n.id) || !visible.has(p.id)) return;

      var nodeW = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--node-w')) || 260;
      var pe = cardMap.get(p.id), ce = cardMap.get(n.id);
      var y1 = p.pos.y + (((pe && pe.offsetHeight) || 80) / 2);
      var y2 = n.pos.y + (((ce && ce.offsetHeight) || 80) / 2);
      var x1 = p.pos.x + nodeW, x2 = n.pos.x, mid = (x1 + x2) / 2;

      var path = document.createElementNS('http://www.w3.org/2000/svg','path');
      path.setAttribute('d','M '+x1+' '+y1+' C '+mid+' '+y1+', '+mid+' '+y2+', '+x2+' '+y2);
      path.setAttribute('opacity','0.7');
      path.setAttribute('stroke', '#ffffff');
      path.setAttribute('stroke-width','4');
      g.appendChild(path);
    });
  }

  function chip(text, cls, title) { return '<span class="chip ' + (cls || '') + '"' + (title ? ' title="' + utils.esc(title) + '"' : '') + '>' + utils.esc(text) + '</span>'; }
  function link(url, text) { return /^https?:\/\//i.test(url || '') ? '<a class="chip sf" href="' + utils.esc(url.trim()) + '" target="_blank" rel="noopener">' + text + '</a>' : ''; }

  // Chips, dates and counters under a household's name
  function householdParts(n) {
    var p = CRM.place(n), c = CRM.counts(n), missing = CRM.missing(n), a = CRM.aum(n), stuck = CRM.stuck(n), f = n.fields;
    var active = ['prospect','coi','social'].indexOf(p.character) !== -1;
    var chips = [chip(CRM.stageName(CRM.stageKey(n)), p.branch ? 'role' : 'late')];
    if(CRM.isDark(n)) chips.push(chip('Dark', 'late', 'More than ' + CRM.cfg().darkEver + ' attempts with no contact. Review it in the Tasks view.'));
    if(active && missing.indexOf('phone') !== -1) chips.push(chip('No phone', 'late'));
    if(stuck) chips.push(chip('Stuck ' + stuck.days + ' days', 'late'));
    if(CRM.needsSalesforce(n)) chips.push(chip('Export to Salesforce', 'late', 'Open the card to export or dismiss'));
    chips.push(link(f['Salesforce'], 'Salesforce'), link(f['Web'], 'Web'));
    CRM.people(n).forEach(function(x) { chips.push(link(x.linkedin, 'LinkedIn')); });

    var lines = [];
    if(a) lines.push('<span>' + (p.stage && p.stage.counts === 'won' ? 'AUM' : 'Potential AUM') + ': <b>' + money(a) + '</b></span>');
    var m = CRM.openMeeting(n);
    if(m) lines.push('<span class="badge' + (CRM.meetingEnded(m) ? ' danger' : '') + '">' + utils.esc(window.CardForms.typeName(m.mtype)) + ' ' + window.CardForms.when(m.start) + '</span>');
    var t = nodeOps.getContactTasks(n).filter(function(x) { return x.status !== 'done' && x.status !== 'cancelled' && x.due; }).sort(function(x, y) { return x.due < y.due ? -1 : 1; })[0];
    if(t) lines.push('<span class="badge' + (t.due < utils.today() ? ' danger' : '') + '">Task due ' + utils.formatDateDisplay(t.due) + '</span>');
    var counters = active || c.ever ? '<div class="counters-card"><div>Attempted Contacts since last successful: <b class="' + (c.since > CRM.cfg().redSinceSuccess ? 'red' : '') + '">' + c.since + '</b></div><div>Attempted Contacts Ever: <b>' + c.ever + '</b></div></div>' : '';
    return {chips: chips.filter(Boolean).join(' '), html: (lines.length ? '<div class="meta">' + lines.join(' ') + '</div>' : '') + counters};
  }

  function cardParts(n) {
    if(n.template === 'Household') return householdParts(n);
    var out = {chips: '', html: ''};
    if(n.template === 'Sub-Tree') {
      var l = CRM.labelOf(n);
      if(n.isRoot) out.chips = chip('Root');
      else if(l) out.chips = chip((l.kind === 'branch' ? 'Branch: ' : 'Stage: ') + CRM.labelName(n), 'role');
      else out.chips = chip('Sub-Tree');
      return out;
    }
    out.chips = '<span class="chip"><span class="swatch" style="background:' + (config.TemplateChipColors[n.template] || '#6b7280') + '"></span>' + utils.esc(n.template) + '</span>';
    if(n.template === 'Note') {
      out.html = '<div class="meta"><span>' + window.CardForms.when(n.at) + '</span>' + (n.kind === 'contact' ? '<span class="badge">Contact: ' + utils.esc(window.CardForms.chName(n.channel).toLowerCase()) + '</span>' : '<span>For information only</span>') + '</div>';
    } else if(n.template === 'Meeting') {
      out.html = '<div class="meta"><span class="badge' + (n.status === 'scheduled' && CRM.meetingEnded(n) ? ' danger">Was it held?' : '">' + utils.esc(n.status)) + '</span></div>';
    } else if(n.template === 'Task') {
      var late = n.due && n.due < utils.today() && n.status !== 'done' && n.status !== 'cancelled';
      out.html = '<div class="meta"><span class="badge">' + utils.labelStatus(n.status) + '</span>' + (n.due ? '<span class="badge' + (late ? ' danger' : '') + '">Due ' + utils.formatDateDisplay(n.due) + '</span>' : '') + '</div>' + (n.notes ? '<div class="card-text">' + utils.esc(n.notes.slice(0, 120)) + (n.notes.length > 120 ? '…' : '') + '</div>' : '');
    }
    return out;
  }

  function renderMindMap() {
    if(!state.map) {
      clearLayers();
      return;
    }

    nodeOps.ensurePositions();
    nodeOps.propagateProxyHighlights();
    clearLayers();
    updateStats();

    var visible = nodeOps.getVisibleIds();
    var cardMap = new Map();
    var tdy = utils.today();

    nodeOps.bfs(state.map, function(n, p, depth) {
      if(!visible.has(n.id)) return;

      var card = document.createElement('div');
      var household = n.template === 'Household';
      card.className = 'node' + (n.highlight ? ' highlight' : (n.proxyHighlight ? ' proxy-highlight' : '')) +
        (n.template === 'Sub-Tree' ? ' subtree' : '') + (n.template === 'Task' && n.status === 'done' ? ' task-done' : '');
      card.style.left = n.pos.x + 'px';
      card.style.top = n.pos.y + 'px';
      card.dataset.id = n.id;
      card.dataset.template = n.template;
      card.style.borderColor = utils.shade(n.color, -0.2);

      // Colour order: dark, moved to a new stage today, Jon's own colour, default
      if(household && CRM.isDark(n)) card.classList.add('dark-card');
      else if(household && n.crm.highlightUntil === tdy) card.classList.add('moved-card');
      else if(n.bgColor) {
        card.style.backgroundColor = n.bgColor;
        card.style.backgroundImage = 'none'; // so it also wins over .task-done's gradient
      }

      var show = config.Templates[n.template] && config.Templates[n.template].show;
      var parts = cardParts(n);
      var hidden = n.collapsed && n.children.length ? '<span class="badge" title="Folded">▸ ' + n.children.length + '</span>' : '';

      card.innerHTML = '<div class="title"><div class="card-body">' + (show ? show(n, depth) : '<strong>' + utils.esc(n.title) + '</strong>') + '</div>' + parts.chips + ' ' + hidden + '</div>' + parts.html +
        '<div class="actions">' +
        (household ? '<button class="btn accent" data-act="attempt" type="button">Attempt</button>' : '') +
        '<button class="btn" data-act="child" type="button">Child</button>' +
        '<button class="btn" data-act="add" type="button">+Child</button>' +
        '<button class="btn" data-act="fold" type="button">' + (n.collapsed ? 'Unfold' : 'Fold') + '</button>' +
        '<button class="btn" data-act="edit" type="button">Edit</button>' +
        '<button class="btn" data-act="hl" type="button">' + (n.highlight ? 'Unflag' : 'Flag') + '</button>' +
        (n.isRoot ? '' : '<button class="btn danger" data-act="del" type="button">Delete</button>') + '</div>';
      dom.nodeLayer.appendChild(card);
      cardMap.set(n.id, card);
    });

    drawLinks(cardMap, visible);
    highlightSelection();
  }

  function buildList() { window.Worklist.build(); }

  // Unfold the way to a card, switch to the map and centre on it
  function reveal(id) {
    var f = nodeOps.findNode(id);
    while(f.parent) { f.parent.collapsed = false; f = nodeOps.findNode(f.parent.id); }
    window.Events.switchToMind();
    renderMindMap();
    selectNode(id);
    window.Events.centerOnNode(nodeOps.findNode(id).node);
  }

  // Public API
  return {
    renderMindMap: renderMindMap,
    drawLinks: drawLinks,
    buildList: buildList,
    updateStats: updateStats,
    clearLayers: clearLayers,
    highlightSelection: highlightSelection,
    selectNode: selectNode,
    reveal: reveal
  };
})();
