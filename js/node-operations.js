// Node Operations and Manipulation
window.NodeOps = (function() {
  var config = window.AppConfig;
  var utils = window.Utils;
  var state = window.AppState;

  function defaultColorForTemplate(t) {
    return config.TemplateDefaultsColor[t] || '#003168';
  }

  function ensureTags(n) {
    var t = (n.fields['Tags']||'').split(',').map(function(s){return s.trim();}).filter(Boolean);
    var wanted = ['template','node',(n.template||'').toLowerCase()];
    wanted.forEach(function(tag){
      if(t.indexOf(tag)===-1) t.push(tag);
    });
    n.fields['Tags'] = t.join(', ');
  }

  // Height of a card on the map, or a typical one when it isn't drawn yet
  var CARD_W = 260, GAP_X = 40, GAP_Y = 20, PER_COLUMN = 8, TREE_SCALE = 1.5;
  // Trees are drawn 50% larger than other cards unless their size was changed
  function scaleOf(n) { return n.template === 'Sub-Tree' ? n.scale || TREE_SCALE : 1; }
  function cardWidth(n) { return CARD_W * scaleOf(n); }
  function cardHeight(n) {
    var el = n.id && document.querySelector('.node[data-id="' + n.id + '"]');
    return ((el && el.offsetHeight) || (n.template === 'Household' ? 200 : 110)) * scaleOf(n);
  }
  // Boxes of every card on show, except `card` and what sits under it
  function boxes(card) {
    var skip = new Set(), out = [], visible = getVisibleIds();
    if(card && card.id) bfs(card, function(n) { skip.add(n.id); });
    bfs(state.map, function(n) { if(n.pos && visible.has(n.id) && !skip.has(n.id)) out.push({x: n.pos.x, y: n.pos.y, w: cardWidth(n), h: cardHeight(n)}); });
    return out;
  }
  function isFree(list, x, y, w, h) {
    return !list.some(function(b) { return x < b.x + b.w + 10 && b.x < x + w + 10 && y < b.y + b.h + 10 && b.y < y + h + 10; });
  }

  // Where a card added to `parent` lands: the next place Arrange would give it.
  // That is below the last card of its column, or in a new column once there
  // are 8, and never on top of a card that is already there. Only the new card
  // moves. `card` is the one being placed, or just {template} for a new one.
  function nextChildPos(parent, card) {
    if(!parent || !parent.pos) return {x:0, y:0};
    var sibs = (parent.children || []).filter(function(c) { return c.pos && c !== card; });
    card = card || {template: 'Household'};
    var h = cardHeight(card), w = cardWidth(card), step = w + GAP_X + 20, x = parent.pos.x + cardWidth(parent) + GAP_X, top = parent.pos.y, y = top, count = 0;
    if(sibs.length) {
      var last = sibs[sibs.length - 1], col = column(last);
      if(!last.anchored) sibs.forEach(function(s) { var c = column(s); if(c.length > col.length) col = c; });
      x = col[0].pos.x; count = col.length;
      top = Math.min.apply(null, sibs.map(function(s) { return s.pos.y; }));
      y = Math.max.apply(null, col.map(function(c) { return c.pos.y + cardHeight(c) + GAP_Y; }));
    }
    function column(s) { return sibs.filter(function(c) { return Math.abs(c.pos.x - s.pos.x) < 60; }); }
    if(!state.map || parent.collapsed || !getVisibleIds().has(parent.id)) return count >= PER_COLUMN ? {x: x + step, y: top} : {x: x, y: y};
    var list = boxes(card);
    if(count < PER_COLUMN && isFree(list, x, y, w, h)) return {x: x, y: y};
    for(var k = 1; k <= 8; k++) {
      for(var j = 0; j < PER_COLUMN; j++) {
        var px = x + k * step, py = top + j * (h + GAP_Y);
        if(isFree(list, px, py, w, h)) return {x: px, y: py};
      }
    }
    while(!isFree(list, x, y, w, h)) y += 40;
    return {x: x, y: y};
  }

  // A card dropped on top of another slides to the nearest free place
  function settle(n) {
    var list = boxes(n), w = cardWidth(n), h = cardHeight(n), best = null;
    if(isFree(list, n.pos.x, n.pos.y, w, h)) return;
    for(var dx = -640; dx <= 640; dx += 40) for(var dy = -800; dy <= 800; dy += 20) {
      var d = dx * dx + dy * dy;
      if((!best || d < best.d) && isFree(list, n.pos.x + dx, n.pos.y + dy, w, h)) best = {d: d, dx: dx, dy: dy};
    }
    if(best) bfs(n, function(x) { if(x.pos && (x === n || x.anchored || n.collapsed)) { x.pos.x += best.dx; x.pos.y += best.dy; } });
  }

  // Change the size of a tree. What sits to its right moves over to make room.
  function setScale(n, s) {
    s = Math.min(3, Math.max(0.5, s || TREE_SCALE));
    var grow = (s - scaleOf(n)) * CARD_W; if(!grow) return;
    n.scale = s;
    n.children.forEach(function(c) { if(c.pos && c.pos.x > n.pos.x) bfs(c, function(x) { if(x.pos) x.pos.x += grow; }); });
    if(grow > 0 && getVisibleIds().has(n.id)) settle(n);
  }

  // Version 15.2 made trees larger, so an older map needs room for them. Trees
  // spread out and the cards around each one stay as they were. If that would
  // put cards on top of each other, the whole map is spread out evenly instead,
  // which can't.
  function makeRoom() {
    var root = state.map, ox = root.pos.x, oy = root.pos.y, k = TREE_SCALE, visible = getVisibleIds(), all = [];
    bfs(root, function(n) { all.push({n: n, x: n.pos.x, y: n.pos.y, w: cardWidth(n), h: cardHeight(n), s: scaleOf(n), on: visible.has(n.id)}); });
    function overlaps(small) {
      var c = 0, b = all.filter(function(a) { return a.on; }).map(function(a) { return {x: small ? a.x : a.n.pos.x, y: small ? a.y : a.n.pos.y, w: small ? a.w / a.s : a.w, h: small ? a.h / a.s : a.h}; });
      for(var i = 0; i < b.length; i++) for(var j = i + 1; j < b.length; j++) if(b[i].x < b[j].x + b[j].w && b[j].x < b[i].x + b[i].w && b[i].y < b[j].y + b[j].h && b[j].y < b[i].y + b[i].h) c++;
      return c;
    }
    (function walk(t, dx, dy) {
      t.children.forEach(function(c) {
        if(c.template === 'Sub-Tree') { var x = c.pos.x, y = c.pos.y; c.pos.x = ox + (x - ox) * k; c.pos.y = oy + (y - oy) * k; walk(c, c.pos.x - x, c.pos.y - y); return; }
        var side = c.pos.x > t.pos.x - dx ? CARD_W * (k - 1) : 0;
        bfs(c, function(n) { n.pos.x += dx + side; n.pos.y += dy; });
      });
    })(root, 0, 0);
    if(overlaps() > overlaps(true)) all.forEach(function(a) { a.n.pos.x = ox + (a.x - ox) * k; a.n.pos.y = oy + (a.y - oy) * k; });
  }

  function newNode(title, tmpl, parent) {
    if(title===undefined) title="Untitled";
    if(tmpl===undefined) tmpl="";
    if(parent===undefined) parent=null;

    var effective = tmpl || (parent && parent.template) || 'Household';
    var tFields = (config.Templates[effective] && config.Templates[effective].fields) ?
      (function(o){var c={}; for(var k in o){ if(Object.prototype.hasOwnProperty.call(o,k)) c[k]=o[k]; } return c;})(config.Templates[effective].fields) : {};
    if(!tFields['Tags']) tFields['Tags']='';
    var color = defaultColorForTemplate(effective); // it shows the colours of its tree until one is picked

    // Set default status based on template
    var defaultStatus = '';
    if (effective === 'Task') {
      defaultStatus = 'open';
    } else if (effective === 'Household') {
      defaultStatus = 'A-tier';
    }

    var node = {
      id: utils.uuid(),
      title: title,
      template: effective,
      status: defaultStatus,
      due: '',
      notes: '',
      fields: tFields,
      freq: '',
      highlight: false,
      proxyHighlight: false,
      collapsed: false,
      color: color,
      colorIsCustom: false,
      anchored: !!parent, // moves with its parent, like a card placed by Arrange
      children: [],
      pos: parent ? nextChildPos(parent, {template: effective}) : {x:0,y:0}
    };

    if(effective === 'Household') { node.people = []; node.crm = {createdAt: utils.today(), override: {}}; }
    if(effective === 'Note') { node.kind = 'info'; node.channel = ''; node.at = window.CRM.stamp(); node.source = 'manual'; node.revisions = []; }
    if(effective === 'Meeting') { node.status = 'scheduled'; node.mtype = 'call'; node.start = ''; node.end = ''; node.location = ''; node.source = 'manual'; }
    if(effective === 'Gaps') { node.slots = []; }

    ensureTags(node);

    return node;
  }

  // Traversal helpers
  function bfs(root, fn) {
    var q = [{node:root, parent:null, depth:0}];
    while(q.length) {
      var cur = q.shift();
      fn(cur.node, cur.parent, cur.depth);
      cur.node.children.forEach(function(c){
        q.push({node:c, parent:cur.node, depth:cur.depth+1});
      });
    }
  }

  function findNode(id) {
    var out = null, parent = null;
    bfs(state.map, function(n,p){
      if(n.id===id) { out=n; parent=p; }
    });
    return {node:out, parent:parent};
  }

  // Set of ids currently visible in the rendered tree (excludes descendants
  // of a collapsed node). Shared by render.js and the drag-overlap logic in
  // events.js so dragging can't collide with cards the user can't see.
  function getVisibleIds() {
    var visible = new Set();
    (function walk(n) {
      visible.add(n.id);
      if(n.collapsed) return;
      n.children.forEach(walk);
    })(state.map);
    return visible;
  }

  function isDescendant(ancestorId, id) {
    var res = false;
    var a = findNode(ancestorId).node;
    if(!a) return false;
    bfs(a, function(n){ if(n.id===id) res=true; });
    return res;
  }

  function depthOf(id) {
    var d = 0;
    (function dfs(n,dd){
      if(n.id===id) { d=dd; return true; }
      for(var i=0; i<n.children.length; i++) {
        if(dfs(n.children[i], dd+1)) return true;
      }
      return false;
    })(state.map, 0);
    return d;
  }

  function ensurePositions() {
    if(!state.map.pos) state.map.pos = {x:0,y:0};
    bfs(state.map, function(n,p){
      if(!n.pos) {
        var base = (p && p.pos) || {x:0,y:0};
        n.pos = {x:base.x+280, y:base.y+(p?p.children.indexOf(n)*100:0)};
      }
      if(!n.color) n.color = defaultColorForTemplate(n.template||'Household');
      if(typeof n.collapsed!=='boolean') n.collapsed = false;
      if(typeof n.anchored!=='boolean') n.anchored = false;
      if(typeof n.proxyHighlight!=='boolean') n.proxyHighlight = false;
      if(n.freq==null) n.freq = '';

      ensureTags(n);
    });
  }

  function tidySubtree(rootId) {
    var root = findNode(rootId).node;
    if(!root) return;

    // First, fold all grandchildren (children of root's children)
    if(root.children) {
      root.children.forEach(function(child) {
        if(child.children && child.children.length > 0) {
          child.collapsed = true;
        }
      });
    }

    var gapY = GAP_Y, widths = {};
    var maxPerColumn = 8;
    var start = depthOf(rootId);
    var origin = {x:root.pos.x, y:root.pos.y};
    (function widest(n, d) { widths[d] = Math.max(widths[d] || 0, cardWidth(n)); if(!n.collapsed) n.children.forEach(function(c) { widest(c, d + 1); }); })(root, start);
    function columnX(depth) { var x = origin.x; for(var d = start; d < depth; d++) x += widths[d] + GAP_X; return x; }
    var columnCounts = {};
    var columnOffsets = {};
    var placed = [];
    var columnY = {}; // next free height at each depth
    function freeY(depth) { return columnY[depth] === undefined ? origin.y : columnY[depth]; }

    function getColumnOffset(depth) {
      if(columnOffsets[depth] === undefined) {
        columnOffsets[depth] = 0;
      }
      return columnOffsets[depth];
    }

    function incrementColumn(depth) {
      if(columnCounts[depth] === undefined) {
        columnCounts[depth] = 0;
      }
      columnCounts[depth]++;
      if(columnCounts[depth] >= maxPerColumn) {
        columnCounts[depth] = 0;
        columnOffsets[depth] = (columnOffsets[depth] || 0) + 1;
        columnY[depth] = origin.y;
      }
    }

    function setPos(n, depth, y) {
      var colOffset = getColumnOffset(depth);
      // Columns on same row (horizontal arrangement)
      n.pos.x = columnX(depth) + colOffset * (widths[depth] + GAP_X + 20);
      n.pos.y = y;
      columnY[depth] = y + cardHeight(n) + gapY;
      placed.push(n);
      if(n !== root) n.anchored = true;
    }

    function place(n, depth) {
      if(n.collapsed) {
        var baseY = freeY(depth);
        setPos(n, depth, baseY);
        incrementColumn(depth);
        return {top:n.pos.y, bottom:n.pos.y};
      }

      if(n.children.length===0) {
        var y = freeY(depth);
        setPos(n, depth, y);
        incrementColumn(depth);
        return {top:y, bottom:y};
      }

      var top = Infinity, bottom = -Infinity;
      for(var i=0; i<n.children.length; i++) {
        var span = place(n.children[i], depth+1);
        top = Math.min(top, span.top);
        bottom = Math.max(bottom, span.bottom);
      }

      var mid = (top+bottom)/2;
      var y2 = Math.max(mid, freeY(depth));
      setPos(n, depth, y2);
      incrementColumn(depth);
      return {top:Math.min(top,y2), bottom:Math.max(bottom,y2)};
    }

    place(root, start);
    // Keep the arranged card where it was, and centre its children on it
    var dy = origin.y - root.pos.y;
    placed.forEach(function(n){ n.pos.y += dy; });
  }

  function propagateProxyHighlights() {
    function hasHighlightedDesc(n) {
      var found = false;
      (function walk(x){
        if(x.highlight) { found=true; return; }
        x.children.forEach(walk);
      })(n);
      return found;
    }

    bfs(state.map, function(n){ n.proxyHighlight=false; });
    bfs(state.map, function(n){
      if(n.collapsed) {
        for(var i=0; i<n.children.length; i++) {
          var c = n.children[i];
          if(hasHighlightedDesc(c)) {
            n.proxyHighlight = true;
            break;
          }
        }
      }
    });
  }

  function nextDueForCard(n) {
    var direct = (n.children||[]).filter(function(c){ return c.template==='Task'; });
    var fromSubtrees = (n.children||[]).filter(function(c){ return c.template==='Sub-Tree'; }).flatMap(function(st){
      return (st.children||[]).filter(function(x){ return x.template==='Task'; });
    });
    var dues = direct.concat(fromSubtrees).map(function(t){ return t.due; }).filter(Boolean).sort();
    return dues[0]||'';
  }

  function crumbsOf(id) {
    var out = [];
    (function dfs(n,path){
      if(n.id===id) {
        Array.prototype.push.apply(out, path);
        return true;
      }
      for(var i=0; i<n.children.length; i++) {
        if(dfs(n.children[i], path.concat([n.title]))) return true;
      }
      return false;
    })(state.map, []);
    return out;
  }

  // Node operations
  function addChildOf(parentId) {
    var parent = findNode(parentId).node;
    if(!parent) return;

    var tmpl = window.DOM.templateSelect.value || parent.template || 'Household';

    // Default to Task for Contact, Account nodes when no template explicitly selected
    if(!window.DOM.templateSelect.value && parent.template==='Household') {
      tmpl = 'Task';
    }

    // One Gaps card per household, and only households hold these cards
    var owner = parent.template==='Household' ? parent : findParentContact(parent.id);
    if(['Gaps','Meeting','Note'].indexOf(tmpl)!==-1) {
      if(!owner) { alert('Select a household first. A '+tmpl+' card belongs to a household.'); return; }
      if(tmpl==='Gaps') {
        var existing = getContactDescendants(owner,'Gaps')[0];
        if(existing) { state.selectedId = existing.id; return existing.id; }
      }
      parent = owner;
    }

    var child = newNode(tmpl?tmpl:'New node', tmpl, parent);

    // Set due date for Task nodes
    if(tmpl==='Task' && !child.due) {
      child.due = utils.advanceDate(utils.today(), window.CRM.cfg().taskDueDays);
    }

    parent.children.push(child);
    state.selectedId = child.id;
    return child.id;
  }

  function toggleHighlightCascade(id) {
    var node = findNode(id).node;
    if(!node) return;
    var target = !node.highlight;
    (function apply(n){
      n.highlight = target;
      n.children.forEach(apply);
    })(node);
  }

  function toggleFold(id) {
    var node = findNode(id).node;
    if(!node) return;
    node.collapsed = !node.collapsed;
  }

  function deleteNodeCascade(id) {
    var found = findNode(id), node = found.node, parent = found.parent;
    if(!node) return false;

    if(state.map.id===id) { alert('The root card can\'t be deleted.'); return false; }
    var labelled = false;
    bfs(node, function(n){ if(n.label) labelled = true; });
    if(labelled) { alert('"'+node.title+'" has a role in the call plan, or holds a tree that does. Set its role to "Not labelled" first.'); return false; }

    var ok = window.confirm('Delete "'+node.title+'" and all of its children? Ctrl+Z brings it back.');
    if(!ok) return false;

    state.multiSelectedIds.clear();
    {
      bfs(node, function(n){ if(n.template==='Note' && n.entryId) window.CRM.removeEntry(n.entryId); });
      parent.children = parent.children.filter(function(c){ return c.id!==id; });
      state.selectedId = parent.id;
    }
    window.CRM.invalidate();
    return true;
  }

  // Find parent Contact for a node (traverses through Sub-Trees)
  function findParentContact(nodeId) {
    var current = findNode(nodeId);
    while(current.parent) {
      if(current.parent.template === 'Household') {
        return current.parent;
      }
      current = findNode(current.parent.id);
    }
    return null;
  }

  // Get all descendant nodes of a specific template type for a Contact (including Sub-Trees)
  function getContactDescendants(contactNode, templateType) {
    if(!contactNode || contactNode.template !== 'Household') return [];
    var results = [];
    bfs(contactNode, function(n) {
      if(n.template === templateType) {
        results.push(n);
      }
    });
    return results;
  }

  // Get all Tasks for a Contact (including those in Sub-Trees)
  function getContactTasks(contactNode) {
    return getContactDescendants(contactNode, 'Task');
  }

  // Public API
  return {
    newNode: newNode,
    nextChildPos: nextChildPos,
    settle: settle,
    scaleOf: scaleOf,
    setScale: setScale,
    makeRoom: makeRoom,
    bfs: bfs,
    findNode: findNode,
    getVisibleIds: getVisibleIds,
    isDescendant: isDescendant,
    depthOf: depthOf,
    ensurePositions: ensurePositions,
    tidySubtree: tidySubtree,
    propagateProxyHighlights: propagateProxyHighlights,
    nextDueForCard: nextDueForCard,
    crumbsOf: crumbsOf,
    ensureTags: ensureTags,
    defaultColorForTemplate: defaultColorForTemplate,
    addChildOf: addChildOf,
    toggleHighlightCascade: toggleHighlightCascade,
    toggleFold: toggleFold,
    deleteNodeCascade: deleteNodeCascade,
    findParentContact: findParentContact,
    getContactDescendants: getContactDescendants,
    getContactTasks: getContactTasks
  };
})();
