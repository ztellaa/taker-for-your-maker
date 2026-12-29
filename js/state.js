// Application State
window.AppState = {
  // Mind map data
  map: null,

  // Logs and settings that belong to the map (see js/crm.js:emptyDb)
  db: null,

  // True until the first real edit or import. A pristine map is never saved.
  pristine: true,
  selectedId: null,

  // View state
  zoom: 1,
  tx: 40,
  ty: 45,

  // UI state
  childCycleIndex: new Map(),
  lastDirty: Date.now(),
  listFilter: 'all',

  // Drag state
  drag: null,
  dragStartPos: null,
  isPanning: false,
  panStart: null,

  // Multi-selection state
  multiSelectedIds: new Set(),
  marquee: null,

  // Editor state
  selectedPaletteColor: null,

  // Mindmap background color
  mapBgColor: null
};
