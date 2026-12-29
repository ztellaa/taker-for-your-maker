# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**The Seetal Cornish CRM** is a wealth management CRM system designed for RBC advisors. It provides a visual mind map of households, a rules engine that decides the next best call, a daily Tasks list, and a scorecard. It runs entirely in the browser, saving to IndexedDB and a user-chosen folder on disk. **It makes no network calls. Never add one, and never commit client data, saves, exports or imports** (`.gitignore` blocks them). Test data is always made up.

## Architecture

### Module Loading Order

The application uses vanilla JavaScript with modules loaded via script tags in a specific dependency order (see index.html):

1. **config.js** - Card templates, their card display and colours
2. **crm-config.js** - The rules Jon may tune: branches, stages, cadences, daily limit, blocks, goals, gap library, targets (`CrmConfig`)
3. **utils.js** - Dates (always Calgary time), escaping, CSV, UUIDs
4. **validation.js** - Field checks
5. **dom-refs.js** - DOM element references
6. **state.js** - `AppState`: `map` (card tree), `db` (logs and settings), `pristine`
7. **undo.js** - Snapshots of `map` and `db` together
8. **crm.js** - The rules engine (`CRM`), no DOM: roles, counters, ladder, daily plan, AUM, `record()` for exports
9. **node-operations.js** - Card CRUD, traversal, layout
10. **importer.js** - Converts any v12 to v14 save, with a report. Pure: writes nothing
11. **file-persistence.js** - CRM folder (File System Access API) and IndexedDB
12. **storage.js** - Saving, loading, exports, permanent backups (`protect`)
13. **render.js** - Mind map
14. **touch-tracker.js** - Toast helper (old name)
15. **attempt.js** - Attempt window, goal fireworks and sound, `Popup`, the general window, and `Movable`, which lets a window be dragged by its heading
16. **card-forms.js** - The part of the edit window that differs by card type (Bio, note, meeting, gaps, tree role), and the Gaps window, which isn't a modal and saves as you go
17. **worklist.js** - Tasks view, notice strip, tree roles window
18. **import-ui.js** - Dry-run report and Migrate
19. **clients.js** - Weekly Salesforce CSV and warm-up list
20. **outlook.js** - Outlook calendar import: `parse()` and `plan()` are pure, `preview()` shows the result, nothing changes until Import
21. **complications.js** - Non-modal window of data tools (`TOOLS`); first one finds and merges duplicates
22. **cairn.js** - Cairn prompts and `cairn_exports.txt`
23. **scorecard.js** - Scorecard view
24. **editor.js**, **modals.js** (backups, mailing, lead CSV, settings), **events.js**, **search-advanced.js**, **main.js**

All modules expose their functionality through `window.*` namespaces (e.g., `window.Utils`, `window.AppState`, `window.NodeOps`).

### Core Data Structure

Every card is `{id, title, template, status, due, notes, fields, freq, highlight, collapsed, color, bgColor, children, pos}`. `template` is `Household`, `Task`, `Note`, `Gaps`, `Meeting` or `Sub-Tree`. Extra keys by type:
- **Sub-Tree**: `label` = `'branch:<key>'` or `'stage:<key>'` (its role), `isRoot` on the one root
- **Household**: the first person lives in `fields`, others in `people[]`; `crm` = `{createdAt, migrated, override{profile,pattern,frequency,pausedUntil}, displayName, leadSource, type, owner, large, stage, stageAt, highlightUntil, cad, darkResetAt, sfExportedAt, sfDismissed}`
- **Note**: `kind` (`'info'` or `'contact'`), `channel`, `at`, `source`, `revisions[]`, `entryId` (its line in the attempt log)
- **Meeting**: `start`, `end`, `mtype`, `location`, `status` (`scheduled`, `held`, `cancelled`), `source`; `title` is its name. From Outlook also `okeys[]`, `ostart`, `osubject` (what the calendar last said)
- **Task**: `repeat` (a key of `CrmConfig.Repeats`, or empty), `repeatDay`, `doneLog[]`. Finish one with `CRM.completeTask()`, never by setting `status`
- **Gaps**: `slots[]` of `{code, text}`, up to 8; one card per household

`state.db` holds `config` (overrides of `CrmConfig.Defaults`), `attempts` (the log every counter is worked out from), `stageLog`, `clients`, `days` (goals fired, warm-up picks), `imports`, `legacyWeekly`, `notDuplicates` and `outlook`. `v151` marks a save that has had its old tasks cleared, `v152` one with room for the larger trees (`Storage.upgrade`, once, after a backup).

Local date-times are `YYYY-MM-DDTHH:MM` in Calgary time. Use `Utils.today()`, `Utils.calgaryNow()` and `CRM.stamp()`, never `new Date().toISOString()`.

### Rules worth knowing

- A household's character and stage come from its **nearest labelled ancestor**. Several trees may share a role. Unlabelled trees get no calls and are named in the notice strip. Labelled trees can't be deleted. Households never sit inside households.
- **Ladder** (`crm.js: sync/advance/endCycle`): prospects 3,2,1,1,0,0,2 attempts over 7 workdays, resting 1 week, 1 month, then 3 months. COIs, Socials and Not Ready run on a period with one retry the next week. No phone number: 3 messages a cycle to get one.
- **Order**: task due, later stage, known AUM first, oldest attempt. Goal 35 attempts a day (`dailyMin`), limit 45 (`dailyCap`). 4 new households start a day, and more while the day is short of the goal.
- **Projects** (`branch:projects`) hold Task cards, never people. `CRM.seedProjects()` adds the first two once.
- **Next Contact** is written by `CRM.refresh()` and is read-only in the edit window. A date to wait for is `override.pausedUntil`.
- **Tasks view** shows the next 5, 10, 20 or all contacts per group (`perGroup`, 0 = all): today's list first, then whoever is due soonest.
- **Clients**: 2 to 4 a day (`clientsMin`, `clientsMax`). Those due, topped up to 2 with clients due within 2 weeks. More than today's show only under the Clients filter.
- **Success** resets "since last successful" and returns a prospect after 7 days, unless a meeting is booked. A held meeting's Note resets the counters but isn't an attempt.
- **Salesforce client CSV** dates are YYYY-MM-DD. DD/MM/YYYY is still read.
- **Discovery**: a prospect who moves there from an earlier stage sets off one small firework (`Attempt.pop`, from `CRM.takeMoves()`).
- **Dark**: prospects only, above 30 misses since the last success or reset. They leave the list until reviewed.
- The importer leaves old tasks out and lists them in its report. Migrated history never counts in the counters, goals or scorecard.
- After changing cards or logs directly, call `Storage.markDirty()` (it also clears the CRM cache), then `Render.renderMindMap()` and `Render.buildList()`. If you read CRM results before that, call `CRM.invalidate()` first.

### Persistence

Each change goes to IndexedDB and, about 2 seconds later, to `crm-v15-database.json` in the connected folder (Chrome and Edge only). Rules that protect data:
- A `pristine` (new, empty) map is never saved.
- Nothing is written to a folder until `handshake()` has looked at what is there. A file changed elsewhere is never overwritten without asking.
- The v14 `crm-live-database.json` and `localStorage['wm.mindmap']` are only ever read.
- Opening, importing or New Map first calls `Storage.protect()`: a permanent backup in `backups/permanent/`. `backups/` also keeps the last 10 snapshots and one a day for 30 days.

Folder contents: `cairn_exports.txt`, `exports/` (`cairn`, `households`, `subtrees`, `salesforce`), `imports/salesforce/`.

### Rendering System

The mind map uses a dual-layer rendering approach:
- **SVG layer** (`#linkLayer`) - Bezier curves in the branch colour connecting parent-child nodes
  Line thickness starts at `lineWidth` and falls by `lineFade` percent each step, both set in the BG Color window
- **HTML layer** (`#nodeLayer`) - Positioned node cards with absolute positioning

Coordinates are managed through `state.zoom`, `state.tx`, `state.ty` and individual `node.pos` values. The stage transform combines global pan/zoom with per-node positions. On launch, the viewport is centered on the root node (`events.centerOnNode(state.map)`, called from `main.js:init()`).

Every card has a background (`--card`, drawn as a left to right gradient that ends in `--end`) and a frame (`--c`, also the icon and links). Background order: `bgColor` picked on the card, dark (deep red), the colour of its tree, default (`fillOf()` in `render.js`). Frame order: `CRM.pickedFrame()`, the colour of its tree, the type or branch (`lookOf()`). **Tree colours** are `treeColor {bg, frame}` on a Sub-Tree, set in the Tree roles window with `CRM.setTreeColor()` and inherited until a tree further in has its own. `CRM.reparent()` clears colours picked on a card that moves to another tree. A card moved to a new stage today gets a gold edge and a chip.

**Size**: trees are drawn at `scale` (default 1.5, `NodeOps.scaleOf()`) with the CSS `scale` property, so `offsetHeight` is the unscaled height. Use `NodeOps.setScale()` to change it. `NodeOps.makeRoom()` ran once per older save (`db.v152`). `.on-dark` flips the text for dark backgrounds.

- **Selection highlight** (v14.2.1) - `render.js:highlightSelection()` gives selected cards a thick blue outline (3px width), doubled reach for multi-selected cards (`state.multiSelectedIds`) vs. a single selection. Since `.node` cards live inside the zoom-scaled `#stage`, the outline width/offset are divided by `state.zoom` so they read as a consistent on-screen size at any zoom level - re-applied after every zoom change (`events.js`: `applyZoom()`, the wheel handler, and `zoomResetBtn`), not just on selection changes.

**Far zoom**: keep `.stage` free of `will-change`, group opacity and other things that give it or its cards a layer. A large map then needs hundreds of layers, and Chrome drops some of them (missing lines, missing top bar). Below 40% `stageTransform()` adds `.far`, which drops shadows and transitions.

Dragging the empty map and letting go throws it (`startGlide()` in `events.js`). Call `stopGlide()` before setting `state.tx` or `state.ty` yourself.

### Multi-select (v14.2)

Hold **Shift** or **Ctrl** (treated identically - no range-vs-toggle distinction) and drag from empty canvas to draw a marquee-select rectangle (`events.js:initPanning()`, `.marquee-select` in `styles.css` - a screen-space `position:fixed` div, not affected by canvas zoom/pan); every card intersecting it (via `getBoundingClientRect()`) is added to `state.multiSelectedIds`. Shift/ctrl+click a single card toggles it into/out of that set instead of starting a drag. Dragging any card of the selection drags them all. The card under the pointer is the drop target: `events.js:movable()` says what may go there and `moveCards()` moves it, one card or many. The bar at the bottom of the map (`selectionBar()`) does the same from a list of trees. A moved card gets the next free place from `NodeOps.nextChildPos(parent, card)` and is `anchored`, so it then moves with its tree. A card dropped on another without joining it slides to a free place (`NodeOps.settle`). A plain click on empty canvas (`initStageClick()`) clears `multiSelectedIds` along with resetting `state.selectedId` to root.

### View Modes

Three view modes toggle visibility:
1. **Mind Map** - Visual tree with drag-and-drop positioning
2. **Tasks** - Meetings, then Prospecting, COI, Clients, Social and Projects, with filters and phone and email links
3. **Scorecard** - Activity, results and targets

All views operate on the same underlying data structure (`state.map`).

## Development Commands

This is a static HTML/CSS/JS application with no build system.

**To run locally:**
```bash
# Open index.html in a browser
# Or use a simple HTTP server:
python -m http.server 8000
# Then visit http://localhost:8000
```

**No build, lint, or test commands** - this is vanilla JavaScript with no dependencies.

## Key Architectural Patterns

1. **Namespace pattern** - Each module uses an IIFE returning an object assigned to `window.*`
2. **Separation of concerns** - State, rendering, events, and storage are cleanly separated
3. **BFS/DFS traversal** - Tree operations use `nodeOps.bfs()` for efficient tree walking
4. **Dirty tracking** - `state.lastDirty` timestamp enables efficient auto-save
5. **Event delegation** - Node buttons use event delegation via `data-act` attributes
6. **Undo/Redo** - State snapshots managed by `window.UndoManager`

## Keyboard Shortcuts

- **Arrow keys** - Navigate nodes
- **E** - Edit selected node
- **C** - Add a card of the type chosen in the toolbar
- **P** - New household
- **T** - New note on the household
- **M** - New meeting on the household
- **Esc** - Close the open window (a card just created is removed)
- **F** - Fold/unfold node
- **H** - Highlight/flag node
- **D** - Auto-arrange subtree (`nodeOps.tidySubtree()`, wraps after 8 siblings, spaced by real card height)
- **Delete** - Delete node
- **Shift/Ctrl + drag** (empty canvas) - Marquee-select multiple cards (v14.2)
- **Ctrl+Z** - Undo
- **Ctrl+Shift+Z** - Redo

## Common Tasks

### Adding a new template
1. Add template definition to `config.js:Templates`
2. Add color mappings to `TemplateDefaultsColor` and `TemplateChipColors`
3. Update template select options in `index.html`
4. Add validation rules in `validation.js` if needed

### Modifying node rendering
- Card structure, chips and counters: `render.js` (`householdParts`, `cardParts`); text: `show()` in `config.js`
- Stages, cadences, gaps, targets: `crm-config.js`

### Adding event handlers
- All event binding happens in `events.js`
- Button handlers: `events.js:initButtonHandlers()`
- Keyboard shortcuts: `events.js:initKeyboardShortcuts()`

### Changing persistence format
- `Storage.VERSION`, `payload()` and `applyV15()` in `storage.js`; older versions in `importer.js`
- Current version: 15.2.0. The Outlook import is described in `docs/outlook-calendar-import.md`; its macro is `docs/outlook-export.bas`

## Date Formatting

The application uses **DD/MM/YY** display format for Canadian users, but stores dates internally as ISO 8601 (YYYY-MM-DD). Date inputs use native HTML5 `type="date"` which automatically adapts to user locale.

Conversion utilities:
- `utils.formatDateDisplay()` - ISO to DD/MM/YY display
- `utils.parseCanadianDate()` - DD/MM/YY to ISO storage

## RBC Branding

The application uses RBC's official brand colors defined in CSS variables:
- `--rbc-blue: #003168` (primary brand color)
- `--rbc-light-blue: #005daa` (interactive elements)

Template colors follow RBC's brand guidelines with accessible contrast ratios for text legibility.

## Key Node Operations

In `node-operations.js`: `findParentContact(id)` (the household above a card), `getContactDescendants(household, template)`, `nextChildPos(parent)`, `tidySubtree(id)`.
In `crm.js`: `place(h)`, `counts(h)`, `why(h)` (why a household is or isn't on the list), `plan()`, `advice(h)`, `moveTo(h, label)`, `recordMiss`, `syncNote`, `record(h)`.
