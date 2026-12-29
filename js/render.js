// Rendering Functions
window.Render = (function() {
  var utils = window.Utils;
  var config = window.AppConfig;
  var state = window.AppState;
  var dom = window.DOM;
  var nodeOps = window.NodeOps;
  var CRM = window.CRM;

  var SELECT = '#1a73ff';
  var SMALL = ['Task','Note','Meeting','Gaps'];
  // The colour of the role a card has: its branch
  function baseOf(n) { var b = CRM.placeUnder(n).branch; return (b && b.color) || '#475569'; }
  // Frame, links and icon: picked on the card, else its tree's, else its type or branch
  function lookOf(n) {
    return CRM.pickedFrame(n) || CRM.treeColor(n).frame || (SMALL.indexOf(n.template) !== -1 ? config.TemplateChipColors[n.template] : baseOf(n));
  }
  // Background: picked on the card, else its tree's. Null means the default look.
  function fillOf(n, depth) {
    if(n.bgColor) return n.bgColor;
    var t = CRM.treeColor(n).bg; if(t) return t;
    if(n.template !== 'Sub-Tree' || n.isRoot || depth !== 1) return null;
    return (!n.colorIsCustom && CRM.pickedFrame(n)) || baseOf(n); // versions before 15.2 filled a branch with its frame colour
  }
  function isDarkColour(hex) { var c = utils.hexToRgb(hex); return (c.r * 299 + c.g * 587 + c.b * 114) / 1000 < 150; } // the card gets darker to the right

  var ICON = {
    Task: '<path d="M4 12.5l5 5L20 6.5"/>', Note: '<path d="M5 6h14M5 12h14M5 18h9"/>', Gaps: '<path d="M12 3l9 17H3zM12 10v4M12 17v.5"/>', Meeting: '<path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/>',
    child: '<path d="M5 12h13M13 7l5 5-5 5"/>', add: '<path d="M12 5v14M5 12h14"/>', fold: '<path d="M6 15l6-6 6 6"/>', unfold: '<path d="M6 9l6 6 6-6"/>',
    edit: '<path d="M4 20l1-4L16.5 4.500l3 3L8 19z"/>', hl: '<path d="M6 21V4h12l-3 4 3 4H6"/>', del: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>'
  };
  function icon(k) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[k] + '</svg>'; }
  function tool(act, k, label) { return '<button class="btn" data-act="' + act + '" type="button" title="' + label + '" aria-label="' + label + '">' + icon(k) + '</button>'; }
  function initials(n) { return CRM.people(n).map(function(p) { return (p.first || p.last || '').charAt(0); }).join('').slice(0, 2).toUpperCase() || CRM.displayName(n).charAt(0).toUpperCase(); }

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

    if(window.Events) window.Events.selectionBar();
    utils.$$('.node', dom.nodeLayer).forEach(function(el) {
      el.classList.toggle('selected', el.dataset.id === state.selectedId);
      var isMulti = state.multiSelectedIds && state.multiSelectedIds.has(el.dataset.id);
      var isSingle = el.dataset.id === state.selectedId;
      if(isMulti || isSingle) {
        var size = parseFloat(el.style.scale) || 1; // trees are drawn larger
        el.style.outline = width / size + 'px solid ' + SELECT;
        el.style.outlineOffset = (isMulti ? multiOffset : singleOffset) / size + 'px';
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
    g.setAttribute('stroke-linecap','round');
    g.setAttribute('stroke-opacity','0.55'); // per line: opacity on the group needs a layer as large as the map
    dom.linkLayer.appendChild(g);

    var at = {}, x0 = Infinity, y0 = Infinity, xe = -Infinity, ye = -Infinity, first = CRM.cfg().lineWidth, keep = 1 - CRM.cfg().lineFade / 100;
    cardMap.forEach(function(el, id) { at[id] = el.offsetHeight; }); // read every height once, before drawing
    nodeOps.bfs(state.map, function(n, p, depth) {
      if(!p || !visible.has(n.id) || !visible.has(p.id)) return;
      var sp = nodeOps.scaleOf(p), sn = nodeOps.scaleOf(n), wp = 260 * sp, wn = 260 * sn;
      var y1 = p.pos.y + (at[p.id] || 80) * sp / 2, y2 = n.pos.y + (at[n.id] || 80) * sn / 2;
      var right = n.pos.x + wn / 2 >= p.pos.x + wp / 2; // leave from the side the child is on
      var x1 = p.pos.x + (right ? wp : 0), x2 = n.pos.x + (right ? 0 : wn), bend = Math.max(40, Math.abs(x2 - x1) / 2) * (right ? 1 : -1);
      var path = document.createElementNS('http://www.w3.org/2000/svg','path');
      path.setAttribute('d', 'M ' + x1 + ' ' + y1 + ' C ' + (x1 + bend) + ' ' + y1 + ', ' + (x2 - bend) + ' ' + y2 + ', ' + x2 + ' ' + y2);
      path.setAttribute('stroke', lookOf(n.template === 'Household' || n.template === 'Sub-Tree' ? n : p));
      // Each step away from the root is thinner. --least keeps a line visible far
      // out, also thinner with every step.
      var part = Math.pow(keep, depth - 1);
      path.style.setProperty('--w', (first * part).toFixed(3));
      path.style.setProperty('--least', (0.6 + 1.6 * part).toFixed(3));
      x0 = Math.min(x0, x1, x2, x1 + bend, x2 - bend); xe = Math.max(xe, x1, x2, x1 + bend, x2 - bend); y0 = Math.min(y0, y1, y2); ye = Math.max(ye, y1, y2);
      g.appendChild(path);
    });
    // The drawing covers all its lines, so none is dropped as out of sight
    if(x0 < xe) {
      var pad = 60, w = xe - x0 + pad * 2, h = ye - y0 + pad * 2, s = dom.linkLayer.style;
      s.left = x0 - pad + 'px'; s.top = y0 - pad + 'px'; s.width = w + 'px'; s.height = h + 'px';
      dom.linkLayer.setAttribute('viewBox', (x0 - pad) + ' ' + (y0 - pad) + ' ' + w + ' ' + h);
    }
  }
  // While cards are being dragged: only the links change
  function redrawLinks() {
    drawLinks(new Map(utils.$$('.node', dom.nodeLayer).map(function(el) { return [el.dataset.id, el]; })), nodeOps.getVisibleIds());
  }

  function chip(text, cls, title) { return '<span class="chip ' + (cls || '') + '"' + (title ? ' title="' + utils.esc(title) + '"' : '') + '>' + utils.esc(text) + '</span>'; }
  function link(url, text) { return /^https?:\/\//i.test(url || '') ? '<a class="chip sf" href="' + utils.esc(url.trim()) + '" target="_blank" rel="noopener">' + text + '</a>' : ''; }

  // Chips, dates and counters under a household's name
  function householdParts(n) {
    var p = CRM.place(n), c = CRM.counts(n), missing = CRM.missing(n), a = CRM.aum(n), stuck = CRM.stuck(n), f = n.fields;
    var active = ['prospect','coi','social'].indexOf(p.character) !== -1;
    var chips = [chip(CRM.stageName(CRM.stageKey(n)), p.branch ? 'role' : 'late')];
    if(n.crm.highlightUntil === utils.today()) chips.push(chip('New stage today', 'moved'));
    if(CRM.isDark(n)) chips.push(chip('Dark', 'late', 'More than ' + CRM.cfg().darkEver + ' attempts with no contact. Review it in the Tasks view.'));
    if(active && missing.indexOf('phone') !== -1) chips.push(chip('No phone', 'late'));
    if(stuck) chips.push(chip('Stuck ' + stuck.days + ' days', 'late'));
    if(CRM.needsSalesforce(n)) chips.push(chip('Export to Salesforce', 'late', 'Open the card to export or dismiss'));
    chips.push(link(f['Salesforce'], 'Salesforce'), link(f['Web'], 'Web'));
    CRM.people(n).forEach(function(x) { chips.push(link(x.linkedin, 'LinkedIn')); });

    var lines = [];
    if(a) lines.push('<span>' + (p.stage && p.stage.counts === 'won' ? 'AUM' : 'Potential AUM') + ': <b>' + money(a) + '</b></span>');
    var m = CRM.openMeeting(n);
    if(m) lines.push('<span class="badge' + (CRM.meetingEnded(m) ? ' danger' : '') + '">' + utils.esc((m.title || window.CardForms.typeName(m.mtype)).slice(0, 32)) + ' ' + window.CardForms.when(m.start) + '</span>');
    var t = nodeOps.getContactTasks(n).filter(function(x) { return x.status !== 'done' && x.status !== 'cancelled' && x.due; }).sort(function(x, y) { return x.due < y.due ? -1 : 1; })[0];
    if(t) lines.push('<span class="badge' + (t.due < utils.today() ? ' danger' : '') + '">Task due ' + utils.formatDateDisplay(t.due) + '</span>');
    var next = !m && f['Next Contact'];
    if(next) lines.push('<span title="Worked out by the CRM">Next contact: <b>' + (next === utils.today() ? 'today' : utils.formatDateDisplay(next)) + '</b></span>');
    var counters = active || c.ever ? '<div class="counters-card"><div>Attempted Contacts since last successful: <b class="' + (c.since > CRM.cfg().redSinceSuccess ? 'red' : '') + '">' + c.since + '</b></div><div>Attempted Contacts Ever: <b>' + c.ever + '</b></div></div>' : '';
    return {chips: chips.filter(Boolean).join(' '), html: (lines.length ? '<div class="meta">' + lines.join(' ') + '</div>' : '') + counters};
  }

  function cardParts(n) {
    if(n.template === 'Household') return householdParts(n);
    var out = {chips: '', html: ''};
    if(n.template === 'Sub-Tree') {
      var l = CRM.labelOf(n);
      if(n.isRoot) out.chips = '<span class="chip">' + CRM.households().length + ' households</span>';
      else if(l) out.chips = chip((l.kind === 'branch' ? 'Branch: ' : 'Stage: ') + CRM.labelName(n), 'role');
      else out.chips = chip('Sub-Tree');
      return out;
    }
    out.chips = chip(n.template);
    if(n.template === 'Note') {
      out.html = '<div class="meta"><span>' + window.CardForms.when(n.at) + '</span>' + (n.kind === 'contact' ? '<span class="badge">Contact: ' + utils.esc(window.CardForms.chName(n.channel).toLowerCase()) + '</span>' : '<span>For information only</span>') + '</div>';
    } else if(n.template === 'Meeting') {
      out.html = '<div class="meta"><span class="badge' + (n.status === 'scheduled' && CRM.meetingEnded(n) ? ' danger">Was it held?' : '">' + utils.esc(n.status)) + '</span></div>';
    } else if(n.template === 'Task') {
      var late = n.due && n.due < utils.today() && n.status !== 'done' && n.status !== 'cancelled';
      out.html = '<div class="meta"><span class="badge">' + utils.labelStatus(n.status) + '</span>' + (n.due ? '<span class="badge' + (late ? ' danger' : '') + '">Due ' + utils.formatDateDisplay(n.due) + '</span>' : '') + (n.repeat ? '<span>' + utils.esc((window.CrmConfig.Repeats.find(function(x) { return x[0] === n.repeat; }) || ['', ''])[1]) + '</span>' : '') + '</div>' + (n.notes ? '<div class="card-text">' + utils.esc(n.notes.slice(0, 120)) + (n.notes.length > 120 ? '…' : '') + '</div>' : '');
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
        (n.template === 'Sub-Tree' ? ' subtree' + (n.isRoot ? ' root' : depth === 1 ? ' branch' : '') : household ? ' household' : ' small') + (n.collapsed && n.children.length ? ' folded' : '') + (n.template === 'Task' && n.status === 'done' ? ' task-done' : '');
      card.style.left = n.pos.x + 'px';
      card.style.top = n.pos.y + 'px';
      card.dataset.id = n.id;
      card.dataset.template = n.template;
      card.style.setProperty('--c', lookOf(n));
      card.style.setProperty('--b', baseOf(n));
      if(nodeOps.scaleOf(n) !== 1) card.style.scale = nodeOps.scaleOf(n);
      if(CRM.pickedFrame(n) || CRM.treeColor(n).frame) card.classList.add('framed');

      // Background order: picked on the card, dark, its tree's, default. A move to
      // a new stage today shows as a gold edge, so it never hides the colour.
      var fill = fillOf(n, depth), onDark = n.isRoot && !fill;
      if(household && CRM.isDark(n) && !n.bgColor) { card.classList.add('dark-card'); onDark = true; }
      else if(fill) { card.style.setProperty('--card', fill); card.classList.add('filled'); onDark = isDarkColour(fill); }
      if(household && n.crm.highlightUntil === tdy) card.classList.add('moved-card');
      if(onDark) card.classList.add('on-dark');

      var show = config.Templates[n.template] && config.Templates[n.template].show;
      var parts = cardParts(n);
      var hidden = n.collapsed && n.children.length ? '<span class="badge" title="Folded">▸ ' + n.children.length + '</span>' : '';

      var mark = household ? '<span class="avatar">' + utils.esc(initials(n)) + '</span>' : ICON[n.template] ? '<span class="avatar">' + icon(n.template) + '</span>' : '';
      card.innerHTML = '<div class="title">' + mark + '<div class="card-body">' + (show ? show(n, depth) : '<strong>' + utils.esc(n.title) + '</strong>') + '</div></div>' +
        '<div class="chips">' + parts.chips + ' ' + hidden + '</div>' + parts.html +
        '<div class="actions">' +
        (household ? '<button class="btn accent" data-act="attempt" type="button">Attempt</button>' : '') +
        tool('add', 'add', 'Add a card here') + tool('edit', 'edit', 'Edit') + tool('fold', n.collapsed ? 'unfold' : 'fold', n.collapsed ? 'Unfold' : 'Fold') +
        tool('child', 'child', 'Go to the next card inside') + tool('hl', 'hl', n.highlight ? 'Unflag' : 'Flag') +
        (n.isRoot ? '' : tool('del', 'del', 'Delete')) + '</div>';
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
    redrawLinks: redrawLinks,
    buildList: buildList,
    updateStats: updateStats,
    clearLayers: clearLayers,
    highlightSelection: highlightSelection,
    selectNode: selectNode,
    reveal: reveal
  };
})();
