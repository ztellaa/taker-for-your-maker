// Main Initialization
window.Main = (function() {
  var state = window.AppState;
  var storage = window.Storage;
  var render = window.Render;
  var events = window.Events;
  var dom = window.DOM;

  var SNAPSHOT_MS = 5 * 60 * 1000;
  var WEEK_MS = 7 * 24 * 60 * 60 * 1000;
  var lastSnapshot = 0;

  // A snapshot in the CRM folder every 5 minutes while there are changes, and
  // whenever the tab is hidden or closed with changes in it.
  function initAutosave() {
    function snap(reason) {
      if(state.lastDirty <= lastSnapshot || state.pristine) return;
      lastSnapshot = Date.now();
      storage.snapshotBackup(reason);
    }
    setInterval(function() { snap('timer'); }, SNAPSHOT_MS);

    // A pending folder write would be lost if the tab closed first, so flush it
    document.addEventListener('visibilitychange', function() {
      if(!document.hidden) return;
      window.FilePersistence.flushPending();
      snap('hide');
    });
    window.addEventListener('beforeunload', function() { window.FilePersistence.flushPending(); });
  }

  function checkBackupReminder() {
    if(!dom.backupReminderPopup || state.pristine) return;
    var last = parseInt(localStorage.getItem('wm.lastBackupReminder') || '0', 10);
    if(Date.now() - last < WEEK_MS) return;

    dom.backupReminderPopup.hidden = false;

    var dismiss = function() {
      localStorage.setItem('wm.lastBackupReminder', String(Date.now()));
      dom.backupReminderPopup.hidden = true;
    };

    if(dom.dismissBackupReminderBtn) dom.dismissBackupReminderBtn.onclick = dismiss;
    if(dom.closeBackupReminderBtn) dom.closeBackupReminderBtn.onclick = dismiss;
  }

  function init() {
    // An empty map first, so nothing on screen waits for the saved copy
    storage.startEmpty();

    events.initStageClick();
    events.initWheelZoom();
    events.initPanning();
    events.initDragAndDrop();
    events.initButtonHandlers();
    events.initNodeClickHandlers();
    events.initKeyboardShortcuts();
    events.initSearch();
    events.initViewToggles();
    window.Editor.init();
    window.Modals.init();
    window.CardForms.init();
    window.Worklist.init();
    window.Attempt.init();
    window.Clients.init();
    window.Outlook.init();
    window.Complications.init();
    window.addEventListener('resize', function() { render.renderMindMap(); });

    return storage.restore().then(function() {
      window.FilePersistence.initButton();
      return window.FilePersistence.init();
    }).then(function() {
      window.Modals.showMute();
      initAutosave();
      checkBackupReminder();
      document.body.dataset.ready = '1';
    });
  }

  return {init: init};
})();

// Auto-initialize when DOM is ready
if(document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', window.Main.init);
} else {
  window.Main.init();
}
