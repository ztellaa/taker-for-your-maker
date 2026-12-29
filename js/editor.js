// Editor Modal Functionality
window.Editor = (function() {
  var utils = window.Utils;
  var config = window.AppConfig;
  var state = window.AppState;
  var dom = window.DOM;
  var nodeOps = window.NodeOps;

  // Validation state
  var validationErrors = {};
  var currentNodeTemplate = null;
  var pendingNewId = null; // a card created just to be edited: Cancel removes it
  var currentNodeId = null;

  // Show validation error for a field
  function showFieldError(kvLine, message) {
    var existing = kvLine.querySelector('.validation-error');
    if(existing) existing.remove();
    kvLine.classList.remove('has-error');

    if(message) {
      var errorDiv = document.createElement('div');
      errorDiv.className = 'validation-error';
      errorDiv.textContent = message;
      kvLine.appendChild(errorDiv);
      kvLine.classList.add('has-error');
    }
  }

  // Validate a single KV field
  function validateKVField(kvLine, template) {
    var keyInput = utils.$('input[data-k]', kvLine);
    var valueInput = utils.$('input[data-v]', kvLine);
    if(!keyInput || !valueInput) return;

    var fieldName = keyInput.value.trim();
    var fieldValue = valueInput.value.trim();

    if(!fieldName) {
      showFieldError(kvLine, null);
      delete validationErrors[fieldName];
      return;
    }

    var allFields = {};
    utils.$$('.kv-line', dom.kvArea).forEach(function(line) {
      var k = utils.$('input[data-k]', line).value.trim();
      var v = utils.$('input[data-v]', line).value.trim();
      if(k) allFields[k] = v;
    });

    allFields['Last Contact'] = dom.f_lastcontact.value;
    allFields['Next Contact'] = dom.f_nextcontact.value;

    var result = window.Validation.validateField(template, fieldName, fieldValue, allFields);

    if(!result.valid) {
      showFieldError(kvLine, result.message);
      validationErrors[fieldName] = result.message;
    } else {
      showFieldError(kvLine, null);
      delete validationErrors[fieldName];
    }
  }

  // Track selected background color
  var selectedBgColor = null;

  // The colours on offer, and the card's own when it isn't one of them
  function swatches(current) { return current && config.Palette.indexOf(current) === -1 ? config.Palette.concat(current) : config.Palette; }
  function autoSwatch(box, current, clear) {
    var b = document.createElement('button');
    b.className = 'swatchbtn auto'; b.type = 'button'; b.textContent = 'Auto';
    b.title = 'Use the colour of the tree this card is in';
    b.setAttribute('aria-pressed', String(!current));
    b.onclick = function() {
      clear();
      utils.$$('.swatchbtn', box).forEach(function(x) { x.setAttribute('aria-pressed', 'false'); });
      b.setAttribute('aria-pressed', 'true');
    };
    box.appendChild(b);
  }

  function buildPalette(current) {
    dom.colorPalette.innerHTML = '';
    state.selectedPaletteColor = null;
    autoSwatch(dom.colorPalette, current, function() { state.selectedPaletteColor = null; });

    swatches(current).forEach(function(hex) {
      var b = document.createElement('button');
      b.className = 'swatchbtn';
      b.type = 'button';
      b.style.background = hex;
      b.setAttribute('aria-pressed', String(hex===current));
      if(hex===current) state.selectedPaletteColor = current;

      b.onclick = function() {
        state.selectedPaletteColor = hex;
        utils.$$('.swatchbtn', dom.colorPalette).forEach(function(x){
          x.setAttribute('aria-pressed','false');
        });
        b.setAttribute('aria-pressed','true');
      };

      dom.colorPalette.appendChild(b);
    });
  }

  function buildBgPalette(current) {
    dom.bgColorPalette.innerHTML = '';
    selectedBgColor = null;

    autoSwatch(dom.bgColorPalette, current, function() { selectedBgColor = null; });

    swatches(current).forEach(function(hex) {
      var b = document.createElement('button');
      b.className = 'swatchbtn';
      b.type = 'button';
      b.style.background = hex;
      b.setAttribute('aria-pressed', String(hex===current));
      if(hex===current) selectedBgColor = current;

      b.onclick = function() {
        selectedBgColor = hex;
        utils.$$('.swatchbtn', dom.bgColorPalette).forEach(function(x){
          x.setAttribute('aria-pressed','false');
        });
        b.setAttribute('aria-pressed','true');
      };

      dom.bgColorPalette.appendChild(b);
    });
  }

  function rebuildTemplateSelect(sel) {
    sel.innerHTML = '<option value="Household">Household</option><option value="Note">Note</option><option value="Task">Task</option><option value="Gaps">Gaps</option><option value="Meeting">Meeting</option><option value="Sub-Tree">Sub-Tree</option>';
  }

  function addKVRow(k, v) {
    if(k===undefined) k = '';
    if(v===undefined) v = '';

    var line = document.createElement('div');
    line.className = 'kv-line';
    line.innerHTML = '<input data-k placeholder="Field name" value="'+utils.esc(k)+'" /><input data-v placeholder="Value" value="'+utils.esc(v)+'" /><button class="btn" type="button" title="Remove">✕</button>';

    utils.$('button', line).onclick = function() {
      line.remove();
      var fieldName = utils.$('input[data-k]', line).value.trim();
      if(fieldName) delete validationErrors[fieldName];
    };

    var valueInput = utils.$('input[data-v]', line);
    valueInput.addEventListener('blur', function() {
      if(currentNodeTemplate) {
        validateKVField(line, currentNodeTemplate);
      }
    });

    dom.kvArea.appendChild(line);
  }

  function setStatusOptions(tmpl, current) {
    var taskOpts = ['open','done','cancelled'];
    var tierOpts = ['A-tier','B-tier','C-tier','Dormant'];
    var opts = [];

    if(tmpl === 'Task') {
      opts = taskOpts;
    } else if(tmpl === 'Household') {
      opts = tierOpts;
    } else {
      opts = [];
    }

    dom.f_status.innerHTML = opts.map(function(v){
      return '<option value="'+v+'">'+utils.labelStatus(v)+'</option>';
    }).join('');

    if(opts.length) {
      dom.f_status.disabled = false;
      dom.f_status.value = opts.indexOf(current)!==-1 ? current : opts[0];
    } else {
      dom.f_status.innerHTML = '';
      dom.f_status.disabled = true;
    }
  }

  function show(el, on) { el.style.display = on ? '' : 'none'; }

  function applyVisibility(tmpl) {
    var isHousehold = tmpl === 'Household', isTask = tmpl === 'Task';
    var plain = isTask || tmpl === 'Sub-Tree';
    show(dom.f_title.closest('.field'), !isHousehold && tmpl !== 'Gaps'); // a household is named after its people
    show(dom.f_freq.closest('.field'), isHousehold);
    show(dom.f_due.closest('.field'), isTask);
    show(dom.f_status.closest('.field'), isHousehold || isTask);
    dom.f_status.closest('.field').querySelector('label').textContent = isHousehold ? 'Relationship tier' : 'Status';
    show(dom.f_lastcontact.closest('.field'), isHousehold);
    show(dom.f_nextcontact.closest('.field'), isHousehold);
    show(dom.f_notes.closest('.field'), tmpl !== 'Gaps');
    dom.f_notes.rows = tmpl === 'Note' ? 12 : 3;
    dom.f_notes.closest('.field').querySelector('label').textContent = isHousehold ? 'Add a note (for information only)' : 'Notes';
    show(dom.recordFields, isHousehold || plain);
  }

  function openEditor(id, opts) {
    var node = nodeOps.findNode(id).node;
    if(!node) return;
    pendingNewId = opts && opts.isNew ? id : null;
    var noteOptions = opts || {};

    if(dom.editorTitle) {
      dom.editorTitle.textContent = 'Edit ' + (node.isRoot ? 'root' : node.template) + ' - ' + (node.title || 'Untitled');
    }

    // Reset validation state
    validationErrors = {};
    currentNodeTemplate = node.template;
    currentNodeId = id;

    dom.f_title.value = node.title || '';
    dom.f_due.value = node.due || '';
    dom.f_notes.value = node.template === 'Household' ? '' : (node.notes || '');
    rebuildTemplateSelect(dom.f_template);
    dom.f_template.value = node.template || '';
    dom.f_template.disabled = true; // a card's type is chosen when it is added
    dom.f_freq.value = node.freq || '';

    // Set contact dates if they exist
    dom.f_lastcontact.value = utils.normalizeDate((node.fields && node.fields['Last Contact']) || '');
    dom.f_nextcontact.readOnly = true; // worked out by the CRM (CRM.nextContact)
    dom.f_nextcontact.value = utils.normalizeDate((node.fields && node.fields['Next Contact']) || '');

    window.CardForms.closeGaps(true); // so that two windows never edit the same gaps
    var frameWas = window.CRM.pickedFrame(node);
    buildPalette(frameWas);
    buildBgPalette(node.bgColor || null);
    dom.kvArea.innerHTML = '';
    var entries = Object.entries(node.fields||{}).filter(function(entry){
      // Filter out fields we handle separately
      return ['Last Contact','Next Contact'].indexOf(entry[0])===-1;
    });
    if(entries.length===0) {
      addKVRow('','');
    } else {
      entries.forEach(function(pair){
        addKVRow(pair[0], String(pair[1]));
      });
    }

    setStatusOptions(node.template, node.status||'');
    applyVisibility(node.template);
    window.CardForms.fill(node, noteOptions);

    dom.f_template.onchange = function() {
      currentNodeTemplate = dom.f_template.value;
      setStatusOptions(dom.f_template.value, dom.f_status.value);
      applyVisibility(dom.f_template.value);
      validationErrors = {};
      utils.$$('.kv-line', dom.kvArea).forEach(function(line) {
        showFieldError(line, null);
      });
    };

    dom.editorBackdrop.style.display = 'flex';
    dom.editorBackdrop.querySelector('.modal').style.translate = ''; // back to the middle
    dom.editorBackdrop.setAttribute('aria-hidden','false');
    function performSave() {
      var problem = window.CardForms.check(node);
      if(problem) { alert(problem); return; }

      var tempNode = {
        template: dom.f_template.value || node.template,
        fields: {}
      };

      utils.$$('.kv-line', dom.kvArea).forEach(function(line) {
        var k = utils.$('input[data-k]', line).value.trim();
        var v = utils.$('input[data-v]', line).value.trim();
        if(k) tempNode.fields[k] = v;
      });

      var lastContactField = dom.f_lastcontact.closest('.field');
      var nextContactField = dom.f_nextcontact.closest('.field');
      if(lastContactField.style.display !== 'none') {
        tempNode.fields['Last Contact'] = dom.f_lastcontact.value || '';
      }
      if(nextContactField.style.display !== 'none') {
        tempNode.fields['Next Contact'] = dom.f_nextcontact.value || '';
      }

      var validationResult = window.Validation.validateNode(tempNode);
      // Old details that were already there don't block a save. New ones do.
      Object.keys(validationResult.errors).forEach(function(k) {
        if(String((node.fields && node.fields[k]) || '') === String(tempNode.fields[k])) delete validationResult.errors[k];
      });
      validationResult.valid = !Object.keys(validationResult.errors).length;
      if(!validationResult.valid) {
        utils.$$('.kv-line', dom.kvArea).forEach(function(line) {
          var fieldName = utils.$('input[data-k]', line).value.trim();
          if(fieldName && validationResult.errors[fieldName]) {
            showFieldError(line, validationResult.errors[fieldName]);
          }
        });
        alert('Please fix these before saving:\n\n' + Object.keys(validationResult.errors).map(function(k) { return k + ': ' + validationResult.errors[k]; }).join('\n'));
        return;
      }

      window.UndoManager.capture('edit', {nodeId: node.id, title: node.title});
      var prevTemplate = node.template;

      if(node.template !== 'Household') node.title = dom.f_title.value.trim() || node.title || 'Untitled';
      node.due = dom.f_due.value;
      noteOptions.before = node.notes;
      if(node.template !== 'Household') node.notes = dom.f_notes.value.trim();
      node.template = dom.f_template.value || prevTemplate;
      node.freq = dom.f_freq.value || '';

      if(!dom.f_status.disabled) {
        node.status = dom.f_status.value;
      }

      var freqField = dom.f_freq.closest('.field');
      if(freqField.style.display!=='none') {
        node.freq = dom.f_freq.value || '';
      } else {
        node.freq = '';
      }

      if(node.template !== prevTemplate) {
        var defaults = (config.Templates[node.template] && config.Templates[node.template].fields) || {};
        var merged = {};
        for(var k in defaults) {
          if(Object.prototype.hasOwnProperty.call(defaults,k)) merged[k] = defaults[k];
        }
        for(var k2 in node.fields) {
          if(Object.prototype.hasOwnProperty.call(node.fields,k2)) merged[k2] = node.fields[k2];
        }
        node.fields = merged;
        node.color = nodeOps.defaultColorForTemplate(node.template);
        nodeOps.ensureTags(node);
      }

      node.fields = {};
      utils.$$('.kv-line', dom.kvArea).forEach(function(line) {
        var k = utils.$('input[data-k]', line).value.trim();
        var v = utils.$('input[data-v]', line).value.trim();
        if(k) node.fields[k] = v;
      });

      // Save contact dates if visible
      if(lastContactField.style.display !== 'none') {
        node.fields['Last Contact'] = dom.f_lastcontact.value || '';
      }
      if(nextContactField.style.display !== 'none') {
        node.fields['Next Contact'] = dom.f_nextcontact.value || '';
      }

      nodeOps.ensureTags(node);
      if(state.selectedPaletteColor !== frameWas) {
        if(state.selectedPaletteColor) { node.color = state.selectedPaletteColor; node.colorIsCustom = true; }
        else window.CRM.clearFrame(node);
      }
      node.bgColor = selectedBgColor || null;

      dom.editorBackdrop.style.display = 'none';
      dom.editorBackdrop.setAttribute('aria-hidden','true');

      pendingNewId = null;
      window.CardForms.save(node, noteOptions, dom.f_notes.value.trim());

      window.Storage.markDirty();
      window.Render.renderMindMap();
      window.Render.buildList();
    }

    dom.saveEditBtn.onclick = performSave;
    dom.cancelEditBtn.onclick = closeEditor;
  }

  function closeEditor() {
    dom.editorBackdrop.style.display = 'none';
    dom.editorBackdrop.setAttribute('aria-hidden','true');
    if(pendingNewId) {
      var f = nodeOps.findNode(pendingNewId);
      if(f.node && f.parent) {
        f.parent.children = f.parent.children.filter(function(c) { return c !== f.node; });
        state.selectedId = f.parent.id;
        window.UndoManager.discard();
        window.Storage.markDirty();
        window.Render.renderMindMap();
        window.Render.buildList();
      }
      pendingNewId = null;
    }
  }

  // Create a card and open it. Cancelling removes it again.
  function createAndEdit(parent, template, opts) {
    window.UndoManager.capture('add', {parentId: parent.id, template: template});
    parent.collapsed = false;
    var names = {Household: 'New household', Note: 'Note', Task: 'New task', Meeting: 'Meeting', Gaps: 'Gaps', 'Sub-Tree': 'New tree'};
    var n = nodeOps.newNode(names[template] || template, template, parent);
    if(template === 'Task') { n.status = 'open'; n.due = utils.advanceDate(utils.today(), window.CRM.cfg().taskDueDays); }
    parent.children.push(n);
    state.selectedId = n.id;
    window.Storage.markDirty();
    window.Render.renderMindMap();
    window.Render.buildList();
    openEditor(n.id, Object.assign({isNew: true}, opts || {}));
    return n;
  }

  function init() {
    window.Movable(dom.editorBackdrop.querySelector('.modal'), '#editorTitle');
    dom.addKVBtn.onclick = function() {
      return addKVRow();
    };
  }

  return {
    openEditor: openEditor,
    closeEditor: closeEditor,
    createAndEdit: createAndEdit,
    buildPalette: buildPalette,
    addKVRow: addKVRow,
    rebuildTemplateSelect: rebuildTemplateSelect,
    init: init
  };
})();
