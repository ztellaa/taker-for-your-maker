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
    if(['Note','Meeting','Gaps'].indexOf(template) !== -1) {
      if(!owner) { shake(parentId); window.TouchTracker.showToast('Select a household first. A ' + template.toLowerCase() + ' belongs to a household.'); return; }
      if(template === 'Gaps' && nodeOps.getContactDescendants(owner, 'Gaps')[0]) { window.CardForms.openGaps(owner); return; }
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
    dom.stage.style.transform = 'translate('+state.tx+'px, '+state.ty+'px) scale('+state.zoom+')';
    utils.$('#zoomReset').textContent = Math.round(state.zoom*100)+'%';
  }

  // Center the viewport on a given node (used to center on root at launch)
  function centerOnNode(node) {
    if(!node || !node.pos) return;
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
    // Only recolor the base tint - leave .stage-wrap's ripple/checkerboard
    // background-image texture alone so it isn't lost on a color change.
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

    dom.stageWrap.addEventListener('pointerdown', function(e) {
      if(e.button!==0) return;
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
    });

    function endMarquee() {
      state.marquee = null;
      if(marqueeEl) {
        marqueeEl.remove();
        marqueeEl = null;
      }
    }

    dom.stageWrap.addEventListener('pointerup', function() {
      endMarquee();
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
      var rect = dom.stage.getBoundingClientRect();
      var localX = (e.clientX-rect.left)/state.zoom;
      var localY = (e.clientY-rect.top)/state.zoom;
      var node = nodeOps.findNode(id).node;
      state.drag = {
        id: id,
        offX: localX-node.pos.x,
        offY: localY-node.pos.y,
        group: isGroupDrag ? Array.from(state.multiSelectedIds) : null
      };
      state.dragStartPos = {x:e.clientX, y:e.clientY};
      card.classList.add('dragging');
      if(card.setPointerCapture) card.setPointerCapture(e.pointerId);
      node.anchored = false;
    });

    // Node dimensions for collision detection
    var nodeW = 260;
    var nodeH = 120;
    var centerThreshold = 50; // Distance from center to allow reparenting

    // Check if two nodes overlap
    function nodesOverlap(pos1, pos2) {
      return !(pos1.x + nodeW < pos2.x ||
               pos2.x + nodeW < pos1.x ||
               pos1.y + nodeH < pos2.y ||
               pos2.y + nodeH < pos1.y);
    }

    // Check if position is near the center of a node
    function isNearCenter(draggedPos, targetPos) {
      var draggedCenterX = draggedPos.x + nodeW / 2;
      var draggedCenterY = draggedPos.y + nodeH / 2;
      var targetCenterX = targetPos.x + nodeW / 2;
      var targetCenterY = targetPos.y + nodeH / 2;
      var dist = Math.sqrt(
        Math.pow(draggedCenterX - targetCenterX, 2) +
        Math.pow(draggedCenterY - targetCenterY, 2)
      );
      return dist < centerThreshold;
    }

    // Find all other CURRENTLY VISIBLE node positions - nodes hidden behind
    // a collapsed ancestor must not participate in overlap avoidance or
    // reparent-target detection, or dragging appears to snag on "nothing".
    function getOtherNodePositions(excludeId) {
      var positions = [];
      var visible = nodeOps.getVisibleIds();
      nodeOps.bfs(state.map, function(n) {
        if(n.id !== excludeId && n.pos && visible.has(n.id)) {
          positions.push({id: n.id, pos: n.pos});
        }
      });
      return positions;
    }

    // Adjust position to avoid overlap (unless near center, except for parent)
    function adjustForOverlap(newPos, dragId) {
      var others = getOtherNodePositions(dragId);
      var adjusted = {x: newPos.x, y: newPos.y};
      var padding = 10;

      // Get parent ID to enforce no overlap with parent
      var found = nodeOps.findNode(dragId);
      var parentId = found && found.parent ? found.parent.id : null;

      for(var i = 0; i < others.length; i++) {
        var other = others[i];
        if(nodesOverlap(adjusted, other.pos)) {
          // Never allow overlap with parent - always push away
          var isParent = (other.id === parentId);

          // Allow overlap if near center (for reparenting) - except with parent
          if(!isParent && isNearCenter(adjusted, other.pos)) {
            return adjusted;
          }
          // Push away from the overlapping node
          var dx = (adjusted.x + nodeW/2) - (other.pos.x + nodeW/2);
          var dy = (adjusted.y + nodeH/2) - (other.pos.y + nodeH/2);
          var dist = Math.sqrt(dx*dx + dy*dy) || 1;
          var pushDist = Math.sqrt(nodeW*nodeW + nodeH*nodeH) / 2 + padding;
          adjusted.x = other.pos.x + nodeW/2 + (dx/dist) * pushDist - nodeW/2;
          adjusted.y = other.pos.y + nodeH/2 + (dy/dist) * pushDist - nodeH/2;
        }
      }
      return adjusted;
    }

    dom.nodeLayer.addEventListener('pointermove', function(e) {
      if(!state.drag) return;
      // A plain click often wobbles by a pixel or two: that isn't a drag
      if(!state.drag.moved && Math.hypot(e.clientX - state.dragStartPos.x, e.clientY - state.dragStartPos.y) < 4) return;
      state.drag.moved = true;

      var rect = dom.stage.getBoundingClientRect();
      var localX = (e.clientX-rect.left)/state.zoom;
      var localY = (e.clientY-rect.top)/state.zoom;

      var found = nodeOps.findNode(state.drag.id);
      if(!found || !found.node) {
        state.drag = null;
        return;
      }

      var node = found.node;
      var prevX = node.pos.x, prevY = node.pos.y;

      var intendedPos = {
        x: localX - state.drag.offX,
        y: localY - state.drag.offY
      };

      // Ensure positions are valid numbers
      if(isNaN(intendedPos.x) || !isFinite(intendedPos.x)) intendedPos.x = prevX;
      if(isNaN(intendedPos.y) || !isFinite(intendedPos.y)) intendedPos.y = prevY;

      if(state.drag.group) {
        // Group drag: translate every selected node by the same raw delta,
        // skipping overlap-avoidance entirely so multiple simultaneously
        // moving nodes don't fight each other.
        var groupDx = intendedPos.x - prevX, groupDy = intendedPos.y - prevY;
        state.drag.group.forEach(function(gid) {
          var gn = nodeOps.findNode(gid).node;
          if(!gn) return;
          gn.pos.x += groupDx;
          gn.pos.y += groupDy;
          var gcard = dom.nodeLayer.querySelector('.node[data-id="'+gid+'"]');
          if(gcard) {
            gcard.style.left = gn.pos.x + 'px';
            gcard.style.top = gn.pos.y + 'px';
          }
        });
        window.Render.drawLinks(new Map(utils.$$('.node', dom.nodeLayer).map(function(el){
          return [el.dataset.id, el];
        })), new Set());
        return;
      }

      // Adjust position to prevent overlap (unless near center for reparenting)
      var adjustedPos = adjustForOverlap(intendedPos, state.drag.id);
      node.pos.x = adjustedPos.x;
      node.pos.y = adjustedPos.y;

      var dx = node.pos.x - prevX, dy = node.pos.y - prevY;

      (function moveAnchored(n) {
        n.children.forEach(function(c) {
          if(c.anchored) {
            c.pos.x += dx;
            c.pos.y += dy;
            moveAnchored(c);
          }
        });
      })(node);

      var card = dom.nodeLayer.querySelector('.node[data-id="'+state.drag.id+'"]');
      if(card) {
        card.style.left = node.pos.x + 'px';
        card.style.top = node.pos.y + 'px';
      }

      // Highlight potential drop target (for node reparenting)
      var path = document.elementsFromPoint(e.clientX, e.clientY);
      var allNodes = dom.nodeLayer.querySelectorAll('.node');
      allNodes.forEach(function(n) { n.classList.remove('drop-target'); });

      var targetEl = path.find(function(el){
        return el.classList && el.classList.contains('node') && el.dataset.id !== state.drag.id;
      });

      if(targetEl && !nodeOps.isDescendant(state.drag.id, targetEl.dataset.id)) {
        targetEl.classList.add('drop-target');
      }

      window.Render.drawLinks(new Map(utils.$$('.node', dom.nodeLayer).map(function(el){
        return [el.dataset.id, el];
      })), new Set());
    });

    dom.nodeLayer.addEventListener('pointerup', function(e) {
      if(!state.drag) return;
      var card = dom.nodeLayer.querySelector('.node[data-id="'+state.drag.id+'"]');
      if(card) {
        card.classList.remove('dragging');
      }

      // Remove drop-target class from all nodes
      var allNodes = dom.nodeLayer.querySelectorAll('.node');
      allNodes.forEach(function(n) { n.classList.remove('drop-target'); });

      if(!state.drag.moved) { // nothing changed, so nothing to save or redraw
        state.drag = null;
        state.dragStartPos = null;
        return;
      }

      if(state.drag.group) {
        // Group drags don't reparent - just finalize the move.
        state.drag = null;
        state.dragStartPos = null;
        window.Storage.markDirty();
        window.Render.renderMindMap();
        window.Render.buildList();
        return;
      }

      // Calculate drag distance
      var dragDistance = 0;
      if(state.dragStartPos) {
        var dx = e.clientX - state.dragStartPos.x;
        var dy = e.clientY - state.dragStartPos.y;
        dragDistance = Math.sqrt(dx*dx + dy*dy);
      }

      var draggedNode = nodeOps.findNode(state.drag.id).node;

      // Only reparent if dragged more than 25 pixels AND dropped near center of another node
      if(dragDistance > 25) {
        var others = getOtherNodePositions(state.drag.id);
        var targetNode = null;

        // Find a node whose center we're near
        for(var i = 0; i < others.length; i++) {
          if(isNearCenter(draggedNode.pos, others[i].pos)) {
            targetNode = others[i];
            break;
          }
        }

        if(targetNode) {
          var targetId = targetNode.id;
          if(!nodeOps.isDescendant(state.drag.id, targetId)) {
            var found = nodeOps.findNode(state.drag.id);
            var oldParent = found.parent;
            var me = found.node;

            var newParent = nodeOps.findNode(targetId).node;
            var problem = dropProblem(me, newParent);
            if(problem && oldParent && oldParent.id !== targetId) window.TouchTracker.showToast(problem);
            else if(oldParent && oldParent.id !== targetId) {

              // Confirmation popup before changing parent
              var confirmMsg = 'Move "' + me.title + '" to become a child of "' + newParent.title + '"?';
              if(confirm(confirmMsg)) {
                window.UndoManager.capture('move', {nodeId: state.drag.id, oldParentId: oldParent.id, newParentId: targetId});
                oldParent.children = oldParent.children.filter(function(c){
                  return c.id !== state.drag.id;
                });
                newParent.children.push(me);
                window.CRM.invalidate();
                nodeOps.bfs(me, function(x) { if(x.template === 'Note') window.CRM.syncNote(x); }); // a contact follows its note
              }
            }
          }
        }
      }

      state.drag = null;
      state.dragStartPos = null;
      window.Storage.markDirty();
      window.Render.renderMindMap();
      window.Render.buildList();
    });

    dom.nodeLayer.addEventListener('pointercancel', function() {
      // Clean up drag state and visual indicators
      if(state.drag) {
        var card = dom.nodeLayer.querySelector('.node[data-id="'+state.drag.id+'"]');
        if(card) card.classList.remove('dragging');
      }

      // Remove drop-target class from all nodes
      var allNodes = dom.nodeLayer.querySelectorAll('.node');
      allNodes.forEach(function(n) { n.classList.remove('drop-target'); });

      state.drag = null;
      state.dragStartPos = null;

      // Re-render to ensure consistent state
      window.Render.renderMindMap();
      window.Render.buildList();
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
      state.zoom = 1;
      state.tx = 40;
      state.ty = 45;
      stageTransform();
      window.Render.highlightSelection();
    };

    // Main action buttons
    dom.addRootBtn.onclick = function() {
      if(!confirm('Start a new, empty CRM?' + window.Storage.lossWarning(Infinity))) return;
      window.Storage.protect('before-new').then(function(ok) {
        if(!ok) return;
        window.Storage.startEmpty();
        state.multiSelectedIds.clear();
        window.UndoManager.clear();
        window.Storage.markDirty();
        window.Storage.refreshAll();
      });
    };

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

    // Mindmap background color picker. Per-card background is set separately,
    // via the node editor's own Background Color palette (editor.js) - this
    // toolbar button always targets the map/viewport, unambiguously.
    var currentBgColor = null;
    var originalBgColor = null; // Store original for cancel/revert
    var liveUpdateTimer = null; // Debounce timer

    function updateBgColorPreview(color) {
      dom.bgColorPreview.style.backgroundColor = color || '#f7f0db';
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
    }

    dom.bgColorBtn.onclick = function() {
      currentBgColor = state.mapBgColor || '#f7f0db';
      originalBgColor = state.mapBgColor || null;
      utils.$('#bgColorTitle').textContent = 'Mindmap Background Color';

      dom.bgColorPicker.value = currentBgColor || '#f7f0db';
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
        else if(!dom.attemptWindow.hidden) window.Attempt.close();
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
    switchToMind: switchToMind,
    switchToList: switchToList,
    selectedHousehold: selectedHousehold,
    stageTransform: stageTransform,
    centerOnNode: centerOnNode,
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
