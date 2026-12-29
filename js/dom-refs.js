// DOM Element References
window.DOM = (function() {
  var $ = window.Utils.$;

  return {
    // Stage elements
    stageWrap: $('#stageWrap'),
    stage: $('#stage'),
    linkLayer: $('#linkLayer'),
    nodeLayer: $('#nodeLayer'),

    // View toggle buttons
    viewMindBtn: $('#viewMind'),
    viewListBtn: $('#viewList'),
    viewAnalyticsBtn: $('#viewAnalytics'),

    // Toolbar buttons
    addRootBtn: $('#addRoot'),
    shortcutsBtn: $('#shortcutsBtn'),
    addChildBtn: $('#addChild'),
    editNodeBtn: $('#editNode'),
    toggleHighlightBtn: $('#toggleHighlight'),
    deleteNodeBtn: $('#deleteNode'),
    foldBtn: $('#foldBtn'),
    distributeBtn: $('#distributeBtn'),
    templateSelect: $('#templateSelect'),
    searchInput: $('#search'),
    defaultOffsetInput: $('#defaultOffset'),

    // Zoom controls
    zoomInBtn: $('#zoomIn'),
    zoomOutBtn: $('#zoomOut'),
    zoomResetBtn: $('#zoomReset'),

    // Save/Load
    saveBtn: $('#saveBtn'),
    loadBtn: $('#loadBtn'),
    fileInput: $('#fileInput'),
    crmFolderBtn: $('#crmFolderBtn'),
    restoreFromFolderBtn: $('#restoreFromFolderBtn'),

    // Backup reminder popup (floating, non-modal)
    backupReminderPopup: $('#backupReminderPopup'),
    dismissBackupReminderBtn: $('#dismissBackupReminder'),
    closeBackupReminderBtn: $('#closeBackupReminder'),

    // List view
    listView: $('#listView'),
    mindmapView: $('#mindmapView'),
    analyticsView: $('#analyticsView'),
    taskList: $('#taskList'),
    statusFilters: $('#statusFilters'),
    showLimit: $('#showLimit'),

    // Editor modal
    editorBackdrop: $('#editorBackdrop'),
    editorTitle: $('#editorTitle'),
    f_title: $('#f_title'),
    f_template: $('#f_template'),
    f_status: $('#f_status'),
    f_due: $('#f_due'),
    f_notes: $('#f_notes'),
    f_freq: $('#f_freq'),
    f_lastcontact: $('#f_lastcontact'),
    f_nextcontact: $('#f_nextcontact'),
    kvArea: $('#kvArea'),
    recordFields: $('#recordFields'),
    extraArea: $('#extraArea'),
    addKVBtn: $('#addKV'),
    cancelEditBtn: $('#cancelEdit'),
    saveEditBtn: $('#saveEdit'),
    colorPalette: $('#colorPalette'),
    bgColorPalette: $('#bgColorPalette'),


    // Backups modal
    backupsBackdrop: $('#backupsBackdrop'),
    backupsList: $('#backupsList'),
    closeBackupsBtn: $('#closeBackups'),
    backupsBtn: $('#backupsBtn'),

    // Mailing modal
    mailingBackdrop: $('#mailingBackdrop'),
    mailingBtn: $('#mailingBtn'),
    audienceSel: $('#audience'),
    tagsFilter: $('#tagsFilter'),
    mailingPreview: $('#mailingPreview'),
    refreshPreviewBtn: $('#refreshPreview'),
    downloadCSVBtn: $('#downloadCSV'),
    closeMailingBtn: $('#closeMailing'),

    // Import modal
    importBtn: $('#importBtn'),
    importBackdrop: $('#importBackdrop'),
    importTemplateBox: $('#importTemplateBox'),
    copyImportTemplateBtn: $('#copyImportTemplateBtn'),
    importCsvText: $('#importCsvText'),
    importFileInput: $('#importFileInput'),
    loadImportFileBtn: $('#loadImportFileBtn'),
    previewImportBtn: $('#previewImportBtn'),
    importPreviewList: $('#importPreviewList'),
    confirmImportBtn: $('#confirmImportBtn'),
    closeImportBtn: $('#closeImportBtn'),

    // Search help modal
    searchHelpBackdrop: $('#searchHelpBackdrop'),
    searchHelpBtn: $('#searchHelpBtn'),
    closeSearchHelpBtn: $('#closeSearchHelp'),

    // Shortcuts modal
    shortcutsBackdrop: $('#shortcutsBackdrop'),
    closeShortcutsBtn: $('#closeShortcuts'),

    // Background color picker modal
    bgColorBackdrop: $('#bgColorBackdrop'),
    bgColorBtn: $('#bgColorBtn'),
    bgColorPicker: $('#bgColorPicker'),
    bgColorHex: $('#bgColorHex'),
    bgColorPreview: $('#bgColorPreview'),
    clearBgColorBtn: $('#clearBgColor'),
    cancelBgColorBtn: $('#cancelBgColor'),
    applyBgColorBtn: $('#applyBgColor'),

    // Stats
    statContacts: $('#statContacts'),
    statPotential: $('#statPotential'),
    statWon: $('#statWon'),
    statTasks: $('#statTasks'),
    todayCount: $('#todayCount'),
    todayBar: $('#todayBar'),

    // Strip under the toolbar, general popup and Attempt window
    notice: $('#notice'),
    popupBackdrop: $('#popupBackdrop'),
    popupTitle: $('#popupTitle'),
    popupBody: $('#popupBody'),
    popupActions: $('#popupActions'),
    attemptWindow: $('#attemptWindow'),
    attemptBtn: $('#attemptBtn'),
    cairnBtn: $('#cairnBtn'),
    rolesBtn: $('#rolesBtn'),
    clientsBtn: $('#clientsBtn'),
    clientsFile: $('#clientsFile'),
    outlookBtn: $('#outlookBtn'),
    outlookFile: $('#outlookFile'),
    complicationsBtn: $('#complicationsBtn'),
    toolWindow: $('#toolWindow'),
    selectionBar: $('#selectionBar'),
    settingsBtn: $('#settingsBtn'),
    muteBtn: $('#muteBtn'),
    scorecard: $('#scorecard')
  };
})();
