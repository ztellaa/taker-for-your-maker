// Event Handlers
window.Events = (function() {
  var utils = window.Utils;
  var state = window.AppState;
  var dom = window.DOM;
  var nodeOps = window.NodeOps;

  // View toggles
  function show(which) {
    [['viewMindBtn','mindmapView'],['viewListBtn','listView'],['viewAnalyticsBtn','analyticsView']].forEach(function(v) {
      dom[v[0]].classList.toggle('active', v[1] === which);
      dom[v[1]].classList.toggle('active', v[1] === which);
    });
  }
  function switchToMind() { show('mindmapView'); }
  function switchToList() { show('listView'); window.Render.buildList(); }
  function switchToAnalytics() { show('analyticsView'); window.Scorecard.build(); }

  // The household a card belongs to: itself, or the one above it
  function selectedHousehold() {
    var n = state.selectedId && nodeOps.findNode(state.selectedId).node;
    if(!n) return null;
    return n.template === 'Household' ? n : nodeOps.findParentContact(n.id);
  }

  function refresh() {
    window.Storage.markDirty();
    window.Render.renderMindMap();
    window.Render.buildList();
  }

  function removeCard(id) {
    var node = nodeOps.findNode(id).node;
    window.UndoManager.capture('delete', {nodeId: id, title: node ? node.title : ''});
    if(nodeOps.deleteNodeCascade(id)) refresh(); else window.UndoManager.discard();
  }

  // Add a card of the chosen type. Every type but a plain tree opens its form.
  function addCard(parentId, template) {
    var parent = nodeOps.findNode(parentId).node;
    if(!parent) return;
    var owner = parent.template === 'Household' ? parent : nodeOps.findParentContact(parentId);
    if(template === 'Household' && owner) {
      parent = owner; // households never sit inside one another
      while(parent && (parent.template === 'Household' || nodeOps.findParentContact(parent.id))) parent = nodeOps.findNode(parent.id).parent;
    }
    if(template === 'Household' && window.CRM.placeUnder(parent).character === 'project') { shake(parentId); window.TouchTracker.showToast('Projects hold things to do, not people. Add a Task here instead.'); return; }
    if(['Note','Meeting','Gaps'].indexOf(template) !== -1) {
      if(!owner) { shake(parentId); window.TouchTracker.showToast('Select a household first. A ' + template.toLowerCase() + ' belongs to a household.'); return; }
      if(template === 'Gaps') { window.CardForms.openGaps(owner); return; }
      parent = owner;
    }
    window.Editor.createAndEdit(parent, template);
  }

  function shake(id) {
    var el = document.querySelector('.node[data-id="' + id + '"]');
    if(!el) return;
    el.classList.remove('shake');
    void el.offsetWidth; // restart the animation
    el.classList.add('shake');
    setTimeout(function() { el.classList.remove('shake'); }, 400);
  }

  // Track last known mouse position for dynamic zoom
  var lastMouseX = null;
  var lastMouseY = null;

  // Transform & zoom
  function stageTransform() {
    // The dots of the canvas move and scale with the map
    var dot = 26 * state.zoom; while(dot < 16) dot *= 2; while(dot > 60) dot /= 2;
    dom.stageWrap.style.backgroundSize = dot + 'px ' + dot + 'px';
    dom.stageWrap.style.backgroundPosition = state.tx + 'px ' + state.ty + 'px';
    dom.stage.style.transform = 'translate('+state.tx+'px, '+state.ty+'px) scale('+state.zoom+')';
    dom.linkLayer.style.setProperty('--z', state.zoom);
    dom.stageWrap.classList.toggle('far', state.zoom < 0.4);
    utils.$('#zoomReset').textContent = Math.round(state.zoom*100)+'%';
  }

  // Throwing the map: it glides on after the mouse lets go and slows down by
  // itself. Speeds are in pixels per millisecond, and capped.
  var glide = null, GLIDE = {max: 2.4, least: 0.12, slow: 330};
  function stopGlide() {
    if(!glide) return null;
    cancelAnimationFrame(glide.frame);
    var was = {vx: glide.vx, vy: glide.vy}; glide = null;
    return was;
  }
  function startGlide(vx, vy) {
    var speed = Math.hypot(vx, vy);
    if(speed < GLIDE.least || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if(speed > GLIDE.max) { vx *= GLIDE.max / speed; vy *= GLIDE.max / speed; }
    glide = {vx: vx, vy: vy, at: performance.now(), frame: 0};
    (function step() {
      glide.frame = requestAnimationFrame(function(now) {
        var dt = Math.min(50, Math.max(0, now - glide.at)), keep = Math.exp(-dt / GLIDE.slow);
        glide.at = now;
        state.tx += glide.vx * GLIDE.slow * (1 - keep); state.ty += glide.vy * GLIDE.slow * (1 - keep);
        glide.vx *= keep; glide.vy *= keep;
        stageTransform();
        if(Math.hypot(glide.vx, glide.vy) < 0.02) glide = null; else step();
      });
    })();
  }

  // Center the viewport on a given node (used to center on root at launch)
  function centerOnNode(node) {
    if(!node || !node.pos) return;
    stopGlide();
    var containerRect = dom.stageWrap.getBoundingClientRect();
    state.tx = containerRect.width/2 - node.pos.x*state.zoom;
    state.ty = containerRect.height/2 - node.pos.y*state.zoom;
    stageTransform();

    // node.pos is the card's top-left corner - nudge so its rendered visual
    // center (not its origin) lands at the viewport center.
    var card = document.querySelector('.node[data-id="'+node.id+'"]');
    if(card) {
      var cardRect = card.getBoundingClientRect();
      state.tx += (containerRect.left + containerRect.width/2) - (cardRect.left + cardRect.width/2);
      state.ty += (containerRect.top + containerRect.height/2) - (cardRect.top + cardRect.height/2);
      stageTransform();
    }
  }

  // Apply (or clear) the mindmap canvas background color. Top-level (not
  // inside initButtonHandlers) so it's available to storage.js:restore(),
  // which runs before initButtonHandlers() during app init.
  function applyMapBackground(color) {
    // Only the base tint changes. The dots stay.
    dom.stageWrap.style.backgroundColor = color || '';
    state.mapBgColor = color;
  }

  /**
   * Zoom toward a specific screen point (or tracked mouse position, or viewport center)
   *
   * Math explanation:
   * - Container (stageWrap) has origin at its top-left corner
   * - Stage is transformed with: translate(tx, ty) scale(zoom)
   * - World coords are the untransformed stage coordinates
   * - Screen coords are client coordinates relative to the viewport
   *
   * Screen to World: worldX = (screenX - containerLeft - tx) / zoom
   * World to Screen: screenX = worldX * zoom + tx + containerLeft
   *
   * To zoom toward a point, we want the world point under the cursor to stay
   * at the same screen position after the zoom change.
   */
  function applyZoom(mult, clientX, clientY) {
    stopGlide();
    // Get container rect - this is our stable reference point
    var containerRect = dom.stageWrap.getBoundingClientRect();

    // Determine the zoom focus point (screen coordinates)
    var screenX, screenY;
    if(clientX !== undefined && clientY !== undefined) {
      // Explicit position provided
      screenX = clientX;
      screenY = clientY;
    } else if(lastMouseX !== null && lastMouseY !== null) {
      // Use tracked mouse position
      screenX = lastMouseX;
      screenY = lastMouseY;
    } else {
      // Fall back to viewport center
      screenX = containerRect.left + containerRect.width / 2;
      screenY = containerRect.top + containerRect.height / 2;
    }

    // Convert screen point to world coordinates (before zoom)
    var worldX = (screenX - containerRect.left - state.tx) / state.zoom;
    var worldY = (screenY - containerRect.top - state.ty) / state.zoom;

    // Calculate new zoom level
    var newZoom = utils.clamp(state.zoom * mult, 0.01, 4);

    // Calculate new translation to keep the world point at the same screen position
    // Rearranging: screenX = worldX * newZoom + newTx + containerLeft
    // So: newTx = screenX - worldX * newZoom - containerLeft
    state.tx = screenX - worldX * newZoom - containerRect.left;
    state.ty = screenY - worldY * newZoom - containerRect.top;
    state.zoom = newZoom;

    stageTransform();
    window.Render.highlightSelection(); // re-scale the selection outline for the new zoom
  }

  // Arrow-key navigation helpers
  function isTypingTarget(el) {
    return el && (el.tagName==='INPUT' || el.tagName==='TEXTAREA' || el.tagName==='SELECT' || el.isContentEditable);
  }

  function moveSelection(dir) {
    if(!state.selectedId || !state.map) return;
    var fp = nodeOps.findNode(state.selectedId);
    if(!fp || !fp.node) return;

    var node = fp.node, parent = fp.parent;

    if(dir==='left') {
      if(parent) {
        window.Render.selectNode(parent.id);
        window.Render.highlightSelection();
      }
      return;
    }

    if(dir==='right') {
      if(node.children && node.children.length) {
        window.Render.selectNode(node.children[0].id);
        window.Render.highlightSelection();
      }
      return;
    }

    if(!parent) return;
    var sibs = parent.children || [];
    var idx = sibs.findIndex(function(c){ return c.id===node.id; });
    if(idx===-1) return;

    if(dir==='up' && idx>0) {
      window.Render.selectNode(sibs[idx-1].id);
      window.Render.highlightSelection();
    }
    if(dir==='down' && idx<sibs.length-1) {
      window.Render.selectNode(sibs[idx+1].id);
      window.Render.highlightSelection();
    }
  }

  // Event handlers initialization
  function initWheelZoom() {
    dom.stageWrap.addEventListener('wheel', function(e) {
      e.preventDefault();
      stopGlide();

      // Use container rect for consistent coordinate system
      var containerRect = dom.stageWrap.getBoundingClientRect();

      // Update tracked mouse position
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;

      // Convert screen point to world coordinates
      var worldX = (e.clientX - containerRect.left - state.tx) / state.zoom;
      var worldY = (e.clientY - containerRect.top - state.ty) / state.zoom;

      // Calculate zoom factor from wheel delta
      var base = (e.deltaMode === 1 ? 15 : (e.deltaMode === 2 ? 360 : 1));
      var delta = e.deltaY * base;
      var factor = Math.pow(1.0012, -delta);
      var newZoom = utils.clamp(state.zoom * factor, 0.01, 4);

      // Calculate new translation to keep world point at same screen position
      state.tx = e.clientX - worldX * newZoom - containerRect.left;
      state.ty = e.clientY - worldY * newZoom - containerRect.top;
      state.zoom = newZoom;

      stageTransform();
      window.Render.highlightSelection(); // re-scale the selection outline for the new zoom
    }, {passive:false});
  }

  function initPanning() {
    // Track mouse position for dynamic zoom
    dom.stageWrap.addEventListener('mousemove', function(e) {
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
    });

    var marqueeEl = null;

    function updateMarqueeSelection(e) {
      var m = state.marquee;
      var x1 = Math.min(m.startX, e.clientX), x2 = Math.max(m.startX, e.clientX);
      var y1 = Math.min(m.startY, e.clientY), y2 = Math.max(m.startY, e.clientY);

      marqueeEl.style.left = x1 + 'px';
      marqueeEl.style.top = y1 + 'px';
      marqueeEl.style.width = (x2 - x1) + 'px';
      marqueeEl.style.height = (y2 - y1) + 'px';

      state.multiSelectedIds.clear();
      utils.$$('.node', dom.nodeLayer).forEach(function(el) {
        var r = el.getBoundingClientRect();
        var intersects = r.left < x2 && r.right > x1 && r.top < y2 && r.bottom > y1;
        if(intersects) state.multiSelectedIds.add(el.dataset.id);
      });
      window.Render.highlightSelection();
    }

    // The last few mouse positions give the speed at the moment of letting go
    var trail = [], caught = null;
    dom.stageWrap.addEventListener('pointerdown', function(e) {
      if(e.button!==0) return;
      caught = stopGlide(); if(caught) caught.at = e.timeStamp;
      if(e.target.closest('.node')) return;

      // Shift/ctrl + drag on empty canvas draws a marquee-select rectangle
      // instead of panning.
      if(e.shiftKey || e.ctrlKey) {
        state.marquee = {startX: e.clientX, startY: e.clientY};
        marqueeEl = document.createElement('div');
        marqueeEl.className = 'marquee-select';
        document.body.appendChild(marqueeEl);
        updateMarqueeSelection(e);
        dom.stageWrap.setPointerCapture(e.pointerId);
        return;
      }

      state.isPanning = true;
      state.panStart = {x:e.clientX, y:e.clientY, tx:state.tx, ty:state.ty};
      trail = [{x: e.clientX, y: e.clientY, t: e.timeStamp}];
      dom.stageWrap.setPointerCapture(e.pointerId);
    });

    dom.stageWrap.addEventListener('pointermove', function(e) {
      if(state.marquee) {
        updateMarqueeSelection(e);
        return;
      }
      if(!state.isPanning) return;
      var dx = e.clientX - state.panStart.x;
      var dy = e.clientY - state.panStart.y;
      state.tx = state.panStart.tx + dx;
      state.ty = state.panStart.ty + dy;
      stageTransform();
      trail.push({x: e.clientX, y: e.clientY, t: e.timeStamp});
      while(trail.length > 2 && e.timeStamp - trail[0].t > 90) trail.shift();
    });

    function endMarquee() {
      state.marquee = null;
      if(marqueeEl) {
        marqueeEl.remove();
        marqueeEl = null;
      }
    }

    dom.stageWrap.addEventListener('pointerup', function(e) {
      endMarquee();
      if(state.isPanning) {
        var a = trail[0], z = trail[trail.length - 1], dt = z.t - a.t;
        // Holding still before letting go means no throw
        if(dt > 0 && e.timeStamp - z.t < 60 && Math.hypot(z.x - a.x, z.y - a.y) > 4) {
          var vx = (z.x - a.x) / dt, vy = (z.y - a.y) / dt;
          // A second throw the same way soon after builds on the first
          if(caught && e.timeStamp - caught.at < 400 && vx * caught.vx + vy * caught.vy > 0) { vx += caught.vx * 0.5; vy += caught.vy * 0.5; }
          startGlide(vx, vy);
        }
      }
      state.isPanning = false;
    });

    dom.stageWrap.addEventListener('pointercancel', function() {
      endMarquee();
      state.isPanning = false;
    });
  }

  // Why a card can't live under another one, or null when it can
  function dropProblem(card, target) {
    var inHousehold = target.template === 'Household' || !!nodeOps.findParentContact(target.id);
    if(card.template !== 'Task' && card.template !== 'Sub-Tree' && window.CRM.placeUnder(target).character === 'project') return 'Projects hold things to do, not people.';
    if(card.template === 'Sub-Tree' && window.CRM.placeUnder(target).character === 'project') { var people = false; nodeOps.bfs(card, function(x) { if(x.template === 'Household') people = true; }); if(people) return 'Projects hold things to do, not people.'; }
    if(card.template === 'Household' && inHousehold) return 'A household can\'t go inside another household. Add the person in the edit window instead.';
    if(['Note','Meeting','Gaps'].indexOf(card.template) !== -1 && !inHousehold) return 'A ' + card.template.toLowerCase() + ' belongs to a household.';
    if(card.template === 'Gaps' && nodeOps.getContactDescendants(target.template === 'Household' ? target : nodeOps.findParentContact(target.id), 'Gaps').length) return 'That household already has a Gaps card.';
    if(card.template === 'Sub-Tree' && inHousehold && card.children.some(function(c) { return c.template === 'Household'; })) return 'A tree of households can\'t go inside a household.';
    return null;
  }

  function initDragAndDrop() {
    dom.nodeLayer.addEventListener('pointerdown', function(e) {
      var card = e.target.closest('.node');
      if(!card) return;
      if(e.button!==0) return;
      if(e.target.closest('.btn, input, textarea, select, a[href], [role="link"]')) return;

      var id = card.dataset.id;

      // Shift/ctrl+click toggles multi-selection instead of starting a drag.
      if(e.shiftKey || e.ctrlKey) {
        if(state.multiSelectedIds.has(id)) {
          state.multiSelectedIds.delete(id);
        } else {
          state.multiSelectedIds.add(id);
        }
        window.Render.highlightSelection();
        return;
      }

      // Clicking a card that's part of the current multi-selection drags
      // the whole group; any other plain click collapses back to a single selection.
      var isGroupDrag = state.multiSelectedIds.has(id) && state.multiSelectedIds.size > 1;
      if(!isGroupDrag) {
        state.multiSelectedIds.clear();
      }

      window.Render.selectNode(id);
      state.drag = {id: id, ids: isGroupDrag ? Array.from(state.multiSelectedIds) : [id], group: isGroupDrag, x: e.clientX, y: e.clientY, target: null};
      if(card.setPointerCapture) card.setPointerCapture(e.pointerId);
    });

    // Everything that travels with a dragged card: cards placed under it by
    // Arrange, and whatever is folded away inside it.
    function startMoving(d) {
      d.moved = true;
      d.nodes = new Map();
      function take(n, all) {
        if(d.nodes.has(n.id)) return;
        d.nodes.set(n.id, {n: n, x: n.pos.x, y: n.pos.y, el: dom.nodeLayer.querySelector('.node[data-id="' + n.id + '"]')});
        n.children.forEach(function(c) { if(all || n.collapsed || c.anchored) take(c, all || n.collapsed); });
      }
      d.ids.forEach(function(id) { var n = nodeOps.findNode(id).node; if(n) take(n); });
      d.under = new Set();
      d.ids.forEach(function(id) { var n = nodeOps.findNode(id).node; if(n) nodeOps.bfs(n, function(x) { d.under.add(x.id); }); });
      d.nodes.forEach(function(m) { if(m.el) m.el.classList.add('dragging'); });
    }
    function putBack(d) { d.nodes.forEach(function(m) { m.n.pos.x = m.x; m.n.pos.y = m.y; }); }
    function clearTarget() { utils.$$('.drop-target, .drop-no', dom.nodeLayer).forEach(function(n) { n.classList.remove('drop-target', 'drop-no'); }); }
    function endDrag() {
      if(state.drag && state.drag.frame) cancelAnimationFrame(state.drag.frame);
      state.drag = null;
      clearTarget();
    }

    dom.nodeLayer.addEventListener('pointermove', function(e) {
      var d = state.drag; if(!d) return;
      // A plain click often wobbles by a pixel or two: that isn't a drag
      if(!d.moved) { if(Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return; startMoving(d); }
      var dx = (e.clientX - d.x) / state.zoom, dy = (e.clientY - d.y) / state.zoom;
      d.nodes.forEach(function(m) {
        m.n.pos.x = m.x + dx; m.n.pos.y = m.y + dy;
        if(m.el) { m.el.style.left = m.n.pos.x + 'px'; m.el.style.top = m.n.pos.y + 'px'; }
      });

      // The card under the pointer is where a drop would move it
      var over = document.elementsFromPoint(e.clientX, e.clientY).map(function(el) { return el.closest && el.closest('.node'); }).find(function(el) { return el && !d.under.has(el.dataset.id); });
      clearTarget();
      d.target = null;
      if(over) {
        var t = nodeOps.findNode(over.dataset.id).node, move = movable(d.ids, t);
        if(move.cards.length || move.problem) { d.target = t.id; over.classList.add(move.cards.length ? 'drop-target' : 'drop-no'); }
      }
      if(!d.frame) d.frame = requestAnimationFrame(function() { d.frame = 0; window.Render.redrawLinks(); });
    });

    dom.nodeLayer.addEventListener('pointerup', function() {
      var d = state.drag; if(!d) return;
      endDrag();
      if(!d.moved) return; // nothing changed, so nothing to save or redraw
      if(d.target) {
        var t = nodeOps.findNode(d.target).node, move = movable(d.ids, t);
        if(move.cards.length) {
          putBack(d); // so that undo, or a no, returns the cards to where they were
          moveCards(d.ids, t);
          window.Render.renderMindMap();
          return;
        }
        if(move.problem) window.TouchTracker.showToast(move.problem);
      }
      d.ids.forEach(function(id) { var n = nodeOps.findNode(id).node; if(n) { n.anchored = false; if(!d.group) nodeOps.settle(n); } });
      refresh();
    });

    dom.nodeLayer.addEventListener('pointercancel', function() {
      var d = state.drag; if(!d) return;
      if(d.moved) putBack(d);
      endDrag();
      window.Render.renderMindMap();
    });
  }

  // Which of these cards can move under `target`. Cards inside another chosen
  // card travel with it, so only the outermost ones count.
  function movable(ids, target) {
    var chosen = new Set(ids), out = {cards: [], blocked: 0, problem: null}, up = new Set(), gaps = false;
    for(var p = target; p; p = nodeOps.findNode(p.id).parent) up.add(p.id);
    ids.forEach(function(id) {
      var f = nodeOps.findNode(id), n = f.node;
      if(!n || !f.parent || up.has(id) || f.parent === target) return;
      for(var a = f.parent; a; a = nodeOps.findNode(a.id).parent) if(chosen.has(a.id)) return;
      var why = dropProblem(n, target);
      if(!why && n.template === 'Gaps') { if(gaps) why = 'That household already has a Gaps card.'; gaps = true; }
      if(why) { out.blocked++; out.problem = why; } else out.cards.push(n);
    });
    return out;
  }
  // Move one card or a whole selection under another. Each lands in the next
  // free place there, as Arrange would put it. Nothing already there moves.
  function moveCards(ids, target) {
    var m = movable(ids, target), n = m.cards.length;
    if(!n) { window.TouchTracker.showToast(m.problem || 'These cards are already there.'); return false; }
    if(!confirm('Move ' + (n === 1 ? '"' + m.cards[0].title + '"' : n + ' cards') + ' to "' + target.title + '"?' + (m.blocked ? '\n\n' + m.blocked + ' of the cards you picked can\'t go there and will stay. ' + m.problem : ''))) return false;
    window.UndoManager.capture('move', {newParentId: target.id});
    m.cards.forEach(function(c) {
      window.CRM.reparent(c, target);
      nodeOps.bfs(c, function(x) { if(x.template === 'Note') window.CRM.syncNote(x); }); // a contact follows its note
    });
    state.multiSelectedIds.clear();
    refresh();
    window.TouchTracker.showToast('Moved ' + (n === 1 ? '"' + m.cards[0].title + '"' : n + ' cards') + ' to "' + target.title + '".');
    return true;
  }
  // The bar shown while several cards are selected
  function selectionBar() {
    var n = state.multiSelectedIds.size, bar = dom.selectionBar;
    bar.hidden = n < 2;
    if(n < 2 || +bar.dataset.n === n) { if(n < 2) bar.dataset.n = 0; return; }
    bar.dataset.n = n;
    var trees = [];
    (function walk(t, d) { if(t.template === 'Sub-Tree') trees.push([t.id, '\u00a0\u00a0'.repeat(d) + t.title]); if(t.template !== 'Household') t.children.forEach(function(c) { walk(c, d + 1); }); })(state.map, 0);
    bar.innerHTML = '<b>' + n + ' cards selected</b><select id="moveTo" aria-label="Move the selected cards to">' + window.CardForms.opts([['', 'Move to…']].concat(trees), '') + '</select><button class="btn small" type="button" id="clearSelection">Clear</button><span class="muted">or drag them onto a tree</span>';
    utils.$('#moveTo').onchange = function() {
      var t = nodeOps.findNode(this.value).node; this.value = '';
      if(t) moveCards(Array.from(state.multiSelectedIds), t);
    };
    utils.$('#clearSelection').onclick = function() { state.multiSelectedIds.clear(); window.Render.highlightSelection(); };
  }

  // Opened from Settings
  function newMap() {
    if(!confirm('Start a new, empty CRM?' + window.Storage.lossWarning(Infinity))) return;
    window.Storage.protect('before-new').then(function(ok) {
      if(!ok) return;
      window.Storage.startEmpty();
      state.multiSelectedIds.clear();
      window.UndoManager.clear();
      window.Storage.markDirty();
      window.Storage.refreshAll();
    });
  }

  function initButtonHandlers() {
    // Zoom buttons
    dom.zoomInBtn.onclick = function() {
      return applyZoom(1.15);
    };

    dom.zoomOutBtn.onclick = function() {
      return applyZoom(1/1.15);
    };

    dom.zoomResetBtn.onclick = function() {
      stopGlide();
      state.zoom = 1;
      state.tx = 40;
      state.ty = 45;
      stageTransform();
      window.Render.highlightSelection();
    };

    // Main action buttons
    dom.addChildBtn.onclick = function() {
      if(state.selectedId) addCard(state.selectedId, dom.templateSelect.value);
    };
    dom.attemptBtn.onclick = function() {
      var h = selectedHousehold();
      if(h) window.Attempt.openHousehold(h); else window.TouchTracker.showToast('Select a household first.');
    };
    dom.cairnBtn.onclick = function() {
      var h = selectedHousehold();
      if(h) window.Cairn.open(h); else window.TouchTracker.showToast('Select a household first. Cairn works on one card at a time.');
    };

    dom.editNodeBtn.onclick = function() {
      if(!state.selectedId) return;
      window.Editor.openEditor(state.selectedId);
    };

    dom.toggleHighlightBtn.onclick = function() {
      if(!state.selectedId) return;
      window.UndoManager.capture('highlight', {nodeId: state.selectedId});
      nodeOps.toggleHighlightCascade(state.selectedId);
      window.Storage.markDirty();
      window.Render.renderMindMap();
      window.Render.buildList();
    };

    dom.foldBtn.onclick = function() {
      if(!state.selectedId) return;
      window.UndoManager.capture('fold', {nodeId: state.selectedId});
      nodeOps.toggleFold(state.selectedId);
      window.Storage.markDirty();
      window.Render.renderMindMap();
    };

    dom.deleteNodeBtn.onclick = function() { if(state.selectedId) removeCard(state.selectedId); };

    dom.distributeBtn.onclick = function() {
      if(!state.selectedId) return;
      window.UndoManager.capture('move', {nodeId: state.selectedId});
      nodeOps.tidySubtree(state.selectedId);
      window.Storage.markDirty();
      window.Render.renderMindMap();
    };

    // Save/Load buttons
    dom.saveBtn.onclick = function() {
      return window.Storage.downloadCurrent();
    };

    dom.loadBtn.onclick = function() {
      return dom.fileInput.click();
    };

    dom.fileInput.onchange = function(e) {
      var file = e.target.files[0];
      if(!file) return;
      var reader = new FileReader();
      reader.onload = function() {
        var data = null;
        try { data = JSON.parse(reader.result); } catch(err) {}
        window.Storage.openAny(data, file.name);
      };
      reader.readAsText(file);
      dom.fileInput.value = '';
    };

    // Mindmap background color picker, with the thickness of the lines. Per-card background is set separately,
    // via the node editor's own Background Color palette (editor.js) - this
    // toolbar button always targets the map/viewport, unambiguously.
    var currentBgColor = null;
    var originalBgColor = null; // Store original for cancel/revert
    var liveUpdateTimer = null; // Debounce timer
    var linesBefore = null;
    function setLines(width, fade) {
      state.db.config.lineWidth = width; state.db.config.lineFade = fade;
      dom.lineWidth.value = width; dom.lineFade.value = fade;
      utils.$('#lineWidthOut').textContent = width + ' px';
      utils.$('#lineFadeOut').textContent = fade + '% thinner each step';
      window.Render.redrawLinks();
    }
    dom.lineWidth.oninput = dom.lineFade.oninput = function() { setLines(+dom.lineWidth.value, +dom.lineFade.value); };

    function updateBgColorPreview(color) {
      dom.bgColorPreview.style.backgroundColor = color || '#eaf0f7';
    }

    // Apply color live (debounced for performance)
    function applyLiveColorDebounced(color) {
      if(liveUpdateTimer) clearTimeout(liveUpdateTimer);
      liveUpdateTimer = setTimeout(function() {
        applyMapBackground(color);
      }, 150); // 150ms debounce
    }

    // Revert to original color (on cancel)
    function revertColor() {
      if(liveUpdateTimer) clearTimeout(liveUpdateTimer);
      applyMapBackground(originalBgColor);
      setLines(linesBefore.width, linesBefore.fade);
    }

    dom.bgColorBtn.onclick = function() {
      currentBgColor = state.mapBgColor || '#eaf0f7';
      originalBgColor = state.mapBgColor || null;
      utils.$('#bgColorTitle').textContent = 'Map background and lines';
      linesBefore = {width: window.CRM.cfg().lineWidth, fade: window.CRM.cfg().lineFade};
      setLines(linesBefore.width, linesBefore.fade);

      dom.bgColorPicker.value = currentBgColor || '#eaf0f7';
      dom.bgColorHex.value = currentBgColor || '';
      updateBgColorPreview(currentBgColor);

      dom.bgColorBackdrop.style.display = 'flex';
      dom.bgColorBackdrop.setAttribute('aria-hidden', 'false');
    };

    dom.bgColorPicker.oninput = function() {
      currentBgColor = this.value;
      dom.bgColorHex.value = this.value;
      updateBgColorPreview(currentBgColor);
      applyLiveColorDebounced(currentBgColor);
    };

    dom.bgColorHex.oninput = function() {
      var val = this.value.trim();
      if(/^#[0-9A-Fa-f]{6}$/.test(val)) {
        currentBgColor = val;
        dom.bgColorPicker.value = val;
        updateBgColorPreview(currentBgColor);
        applyLiveColorDebounced(currentBgColor);
      }
    };

    dom.clearBgColorBtn.onclick = function() {
      currentBgColor = null;
      dom.bgColorHex.value = '';
      updateBgColorPreview(null);
      applyLiveColorDebounced(null);
    };

    dom.cancelBgColorBtn.onclick = function() {
      revertColor();
      dom.bgColorBackdrop.style.display = 'none';
      dom.bgColorBackdrop.setAttribute('aria-hidden', 'true');
    };

    dom.applyBgColorBtn.onclick = function() {
      if(liveUpdateTimer) clearTimeout(liveUpdateTimer);
      applyMapBackground(currentBgColor);

      dom.bgColorBackdrop.style.display = 'none';
      dom.bgColorBackdrop.setAttribute('aria-hidden', 'true');

      window.Storage.markDirty();
      window.Render.renderMindMap();
    };

    // Close on backdrop click - revert color
    dom.bgColorBackdrop.onclick = function(e) {
      if(e.target === dom.bgColorBackdrop) {
        revertColor();
        dom.bgColorBackdrop.style.display = 'none';
        dom.bgColorBackdrop.setAttribute('aria-hidden', 'true');
      }
    };

  }

  function initNodeClickHandlers() {
    // General node click handler
    dom.nodeLayer.addEventListener('click', function(e) {
      if(e.target && e.target.closest('a[href]')) {
        return;
      }

      var nodeEl = e.target.closest('.node');
      if(!nodeEl) return;

      var id = nodeEl.dataset.id;
      window.Render.selectNode(id);

      var btn = e.target.closest('.btn');
      if(!btn) return;

      e.preventDefault();
      e.stopPropagation();

      var act = btn.dataset.act;

      if(act==='attempt') window.Attempt.openHousehold(nodeOps.findNode(id).node);

      if(act==='add') addCard(id, dom.templateSelect.value);

      if(act==='edit') {
        window.Editor.openEditor(id);
      }

      if(act==='hl') {
        window.UndoManager.capture('highlight', {nodeId: id});
        nodeOps.toggleHighlightCascade(id);
        window.Storage.markDirty();
        window.Render.renderMindMap();
        window.Render.buildList();
      }

      if(act==='del') removeCard(id);

      if(act==='fold') {
        window.UndoManager.capture('fold', {nodeId: id});
        nodeOps.toggleFold(id);
        window.Storage.markDirty();
        window.Render.renderMindMap();
      }

      if(act==='child') {
        var node = nodeOps.findNode(id).node;
        if(!node) return;

        if(node.children.length===0) { addCard(id, dom.templateSelect.value); return; }

        var last = state.childCycleIndex.has(id) ? state.childCycleIndex.get(id) : -1;
        var next = (last+1) % node.children.length;
        state.childCycleIndex.set(id, next);
        window.Render.selectNode(node.children[next].id);
        window.Render.highlightSelection();
      }
    });
  }

  function initKeyboardShortcuts() {
    window.addEventListener('keydown', function(e) {
      // Escape closes whatever window is open
      if(e.key === 'Escape') {
        if(dom.editorBackdrop.style.display === 'flex') window.Editor.closeEditor();
        else if(window.Popup.isOpen()) window.Popup.close();
        else if(!dom.gapsWindow.hidden) window.CardForms.closeGaps();
        else if(!dom.attemptWindow.hidden) window.Attempt.close();
        else if(!dom.toolWindow.hidden) window.Complications.close();
        else if(state.multiSelectedIds.size) { state.multiSelectedIds.clear(); window.Render.highlightSelection(); }
        return;
      }
      if(isTypingTarget(e.target)) return;
      if(utils.$$('.modal-backdrop').some(function(m) { return m.style.display === 'flex'; })) return;

      var k = e.key.toLowerCase();
      if(e.ctrlKey || e.metaKey || e.altKey) {
        if(e.altKey || k !== 'z') return; // leave Ctrl+C and the browser's own shortcuts alone
        if(e.shiftKey) window.UndoManager.redo(); else window.UndoManager.undo();
        e.preventDefault();
        return;
      }
      if(!dom.mindmapView.classList.contains('active') || !state.selectedId) return;

      var id = state.selectedId, arrows = {arrowup:'up', arrowdown:'down', arrowleft:'left', arrowright:'right'};
      if(arrows[k]) moveSelection(arrows[k]);
      else if(k === 't') addCard(id, 'Note');
      else if(k === 'm') addCard(id, 'Meeting');
      else if(k === 'p') addCard(id, 'Household');
      else if(k === 'c') addCard(id, dom.templateSelect.value);
      else if(k === 'e') window.Editor.openEditor(id);
      else if(k === 'f') dom.foldBtn.onclick();
      else if(k === 'h') dom.toggleHighlightBtn.onclick();
      else if(k === 'd') dom.distributeBtn.onclick();
      else if(k === 'delete') removeCard(id);
      else return;
      e.preventDefault();
    });
  }

  function initSearch() {
    if(dom.searchInput) {
      dom.searchInput.addEventListener('input', function() {
        window.SearchAdvanced.applyToMindMap(this.value);
      });

      dom.searchInput.addEventListener('keydown', function(e) {
        if(e.key==='Enter') {
          window.SearchAdvanced.applyToMindMap(this.value);
          e.preventDefault();
        }
        if(e.key==='Escape') {
          this.value = '';
          window.SearchAdvanced.applyToMindMap('');
        }
      });
    }
  }

  function initViewToggles() {
    dom.viewMindBtn.onclick = switchToMind;
    dom.viewListBtn.onclick = switchToList;
    dom.viewAnalyticsBtn.onclick = switchToAnalytics;
  }

  function initStageClick() {
    dom.stageWrap.addEventListener('click', function(e) {
      // A held modifier means this click is the tail end of a marquee-select
      // gesture, not a deselect-intent click - don't wipe what was just selected.
      if(e.shiftKey || e.ctrlKey) return;
      if(e.target===dom.stageWrap || e.target===dom.linkLayer) {
        state.selectedId = (state.map && state.map.id) || null;
        state.multiSelectedIds.clear();
        window.Render.highlightSelection();
      }
    });
  }

  // Public API
  return {
    newMap: newMap,
    stopGlide: stopGlide,
    switchToMind: switchToMind,
    switchToList: switchToList,
    selectedHousehold: selectedHousehold,
    stageTransform: stageTransform,
    centerOnNode: centerOnNode,
    selectionBar: selectionBar,
    moveCards: moveCards,
    applyMapBackground: applyMapBackground,
    applyZoom: applyZoom,
    initWheelZoom: initWheelZoom,
    initPanning: initPanning,
    initDragAndDrop: initDragAndDrop,
    initButtonHandlers: initButtonHandlers,
    initNodeClickHandlers: initNodeClickHandlers,
    initKeyboardShortcuts: initKeyboardShortcuts,
    initSearch: initSearch,
    initViewToggles: initViewToggles,
    initStageClick: initStageClick
  };
})();
