# Grocerease — product requirements

This document describes **implemented** behavior: what the app does today, as reflected in the source code. It is not a roadmap unless a feature is explicitly called out as unavailable.

---

## Platform and architecture

- **Stack:** Ionic Vue (Vue 3), Vue Router, Capacitor (native filesystem and app lifecycle).
- **Persistence:** Lists and settings are stored as JSON files under Capacitor’s app **Data** directory using UTF-16 encoding (`itemslist.json`, `onetimeitems.json`, `settings.json`, `shoppinghistory.json`).
  - **Saving:** Writes of one file run one at a time; if several saves arrive while one is running, only the newest state is written next. Each save writes `<file>.tmp` and then renames it over the file.
  - **Loading:** A complete `<file>.tmp` (a save that was not renamed into place) is read before the file. Each file's shape is checked: Items list nodes and one-time items need a string `name`; a missing `note` becomes empty and `checked` becomes a boolean. If the file is damaged or has the wrong shape, its raw text is kept as `<file>.damaged-<timestamp>`. A damaged file's complete leading JSON document is used when there is one; otherwise the list stays as it is in memory (empty at startup), and history starts empty.
- **Identity:** Tree items and one-time items receive an id when missing (`crypto.randomUUID()`, with a fallback where the WebView lacks it), so nested structures remain addressable after load.
- **App icon:** One overlapping orange and apple outline mark (thick stroke, charcoal stem on a light gray field) for launcher, splash, recents, and favicon. Source file is `src/assets/logo-light.png`; `npm run icons` writes the Android mipmaps and splash images.

---

## Navigation and shell

- **Default route:** `/` redirects to **`/tabs/tab2`** (Shopping list).
- **Tabs:** Two tabs — **Items** (`/tabs/tab1`) and **Shopping list** (`/tabs/tab2`).
- **Header:** Title reflects the active tab (“Items” or “Shopping list”); a **settings** control opens Settings on both tabs. The settings icon uses the same end inset on both tabs so it lines up with list checkboxes.
- **Items tab header:** Includes a **search** field (native `input type="search"`), a **clear** control when the query is non-empty, and settings. Search uses shared state so the list and header stay in sync.
- **Floating add button:** A centered FAB above the tab bar invokes a **tab-specific** action: **Add item** on Items, **Add one-time item** on Shopping list. Styling differs per tab (green vs orange).

---

## Items tab

### Data model

- Items form a **tree:** each node has a name, optional note, `checked` (whether it is on the shopping list), optional `children`, and separate expansion flags for the Items UI vs the Shopping list UI.
- **Checked** on the Items tab means the same as elsewhere: the item is treated as **on the shopping list**.

### Viewing and expanding

- Rows are **indented by depth** (20px per level).
- **Row text:** Name on the first line, optional note on the second. Settings **Wrap name and note indefinitely** controls overflow:
  - **Off (default):** Each line **ellipsizes** if it is too long. Every row uses the **same height** as a name+note row; if there is no note, the name is **vertically centered**.
  - **On:** Name and note **wrap** onto as many lines as needed (long tokens break). The row grows with the text.
  In both modes the checkbox stays **vertically centered** in the **end** slot and does not wrap or leave the row. Full text is available by editing the item (Items tab). Tapping a Shopping list row completes/removes the item; it does not open the note.
- **Expand/collapse** applies to nodes with children. During **search**, matching branches stay visible; ancestors of matches are included; the filter drives which children appear. While search is active, expand **caret interaction is disabled** (subtrees follow the filter).

### Adding and editing items

- **Add** opens a modal: item name, optional **parent** (popover picker listing possible parents — every node except the item being edited and its descendants, to avoid cycles). Each parent is shown with its path from the root (for example `Breakfast & Dairy › Milk`), so equal names at different levels can be told apart; the picker matches the current parent by id.
- **Edit** opens the same modal (title includes the item name): name, optional **note**, **checked** toggle, parent selector, and when editing, **sub-items** (add by name with duplicate guard, list with remove).
  - The modal works on a **copy** of the sub-items, made once when it opens. **Confirm** applies the copy to the live sub-items, matched by id, so they keep their ids (and with them their history entries) and their open/closed state on both tabs. **Cancel**, or closing the modal any other way, changes nothing.
- **Duplicate names:** At the same **sibling** level only, names are compared case-insensitively after trim. If a duplicate exists, the user is prompted to **cancel** or **add anyway** (applies to top-level add/edit and duplicate sub-item names in the edit modal). The modal stays open behind the prompt: **cancel** returns to it with the edit intact.
- **Confirming add** requires a non-empty trimmed name.
- **Names can't contain `||`**, because export lines use it between name and note. The name field shows an error and Confirm does nothing until it is removed. This applies to item names, sub-item names, and one-time item names. Existing names are not checked: an item whose name already contains `||` can still be edited as long as its name is left unchanged.

### Checkboxes (Items tab)

- **Checking** an item sets it checked and **checks all descendants** (skipping already-checked descendants only in the recursive check helper — effectively all descendants end checked).
- **Unchecking** unchecks the item and **unchecks all descendants**.

### Notes

- **Swipe right** (or the “Add with note” option) opens **Add note**. Confirming saves the note text (trimmed), sets the item **checked**, and **checks all descendants** (same as checking the parent).
- **Swipe left** exposes **Delete**; confirming deletes the item and **all descendants**. Deleting a child can collapse a parent if it had no children left.

### Sorting (Settings — see below)

Three **mutually exclusive** modes:

1. **Creation order (default):** Both “custom sorting” and “alphabetical” are off. New items are inserted at the **beginning** of the root list or parent’s children.
2. **Custom sorting:** Drag-and-drop **reorder** handles appear. Root and nested levels each use reorder groups. Reordering is **disabled** when search is active, when **any root** item is expanded (root level), or when **any sibling at that parent’s level** is expanded (nested level).
3. **Alphabetical:** Entire tree is sorted **recursively** by name using `localeCompare` (case-insensitive, locale-aware). Toggling alphabetical on sorts the existing tree; new/edited items are placed in alphabetical order at their level.

### Search (Items tab only)

- **Filter:** Case-insensitive **substring** match on **item name** only (not note).
- **Behavior:** Only branches that contain a match or a matching descendant are shown; a map supplies visible children per parent during search. Reordering is disabled while search is active.

---

## Shopping list tab

### What appears on the list

- **One-time items** (see below) render **first**, then **regular** items from the master tree. One-time and **history** rows use the same **Wrapping** layout as the Items tab.
- **Regular items:** The tab shows the subtree of items that are **checked** on the Items tab. A parent may appear as a **header row** (no checkbox) if it is not checked but has checked descendants; fully checked nodes show a row with name, optional note, and the completion control. Name/note layout matches the **Wrapping** setting. The completion checkbox stays in the **end** slot.
- **Checkbox semantics (Shopping list):** The control is **inverted** visually: an item still “on the list” shows an **unchecked** box; marking it **checked** means **done** — the app **unchecks** the master item, **clears its note**, and (with history) records an undo snapshot first.

### One-time items

- Added via the FAB: **name** (required) and **note** (optional).
- Stored separately, persisted to `onetimeitems.json` (through the same delayed save as the Items list).
- Shown at the **top** of the shopping list list.
- When the user checks one off, it is **removed** from the one-time list by its id. With history enabled, a snapshot is stored before removal.

### Expansion on the Shopping list

- Uses `expandedShoppingList` (separate from Items-tab expansion).
- When an item **becomes checked** (from the Items tab or elsewhere), the app **expands that node, all its descendants, and every row above it** (including header rows) on the Shopping list so the new selection is visible.
- At startup every checked item counts as newly checked, so checked rows and the header rows above them open on each launch. Header rows with nothing checked under them keep their saved state.

### Empty state

- “Your list is empty” appears when there are **no** checked regular items, **no** one-time items, **and** either history is off **or** the history list is empty. If history is enabled and has entries, that banner is suppressed even when the active list has no lines.

---

## History (optional)

- **Setting:** “Enable history” in Settings. Persisted; when turned **off**, persisted history is **flushed** and cleared from storage.
- **When enabled:** Completing a **regular** item on the Shopping list or checking off a **one-time** item stores a **snapshot** (including nested structure for regular items). Newest entries appear **first**. Duplicate logical entries for the same source id are **replaced** (upsert).
- **UI:** A **History** section lists entries (tap target). **Tap an entry** to **undo**: for regular items, **checked** state is restored from the snapshot by id. The completed item's **note** comes back only if the item has no note now; a note written since then is kept. Names, and the notes of sub-items, are not overwritten; deleted tree nodes are not recreated. For one-time items, the item is **restored** to the one-time list. The entry is removed after undo, and each entry can be undone only once, even if it is tapped twice quickly. A toast confirms the undo. If the regular item was deleted since, a warning toast says it can't be put back, and the entry stays.
- **Flush:** A **Flush** control in the History section header clears all history entries after a confirmation (**Cancel** / **Clear**), because flushed entries can no longer be undone. It scrolls with that section.

---

## Settings modal

- **Section help:** Each section title (Sorting, History, Wrapping, Share, Import/Export, Info) has a **question-mark** control. On a mouse it shows a short explanation on **hover**; on Android (and other touch) it shows on **tap**.
- **Sorting:** Toggles for **custom sorting**, **alphabetical sort**, and a **read-only** indicator for **creation order (default)** — the latter reflects “both others off.”
- **History:** Toggle as above.
- **Wrapping:** Toggle **Wrap name and note indefinitely**. Persisted in `settings.json` as `wrapNameAndNote` (boolean, default **false**).
- **Share:** Copies the current shopping list so it can be pasted into a message. **Share shopping list** builds a text representation: one-time lines first (`name` + optional note), then checked regular items in tree order with **two spaces per depth** for indentation; lines joined with `,\n`. Copies to the **clipboard** and shows a short **toast**. If nothing is on the list, nothing is copied and a toast says the list is empty. If the clipboard is unavailable or the copy fails, an error toast says so.
- **Import/Export:** Copies the Items list to the clipboard and restores a previous export, including notes and whether each item is on the shopping list.
  - **Export items:** Copies the Items list, then one-time items, to the clipboard. The first line is `Grocerease export 1`. Each Items list line is two spaces per depth, then `[x]` or `[ ]`, then `name || note` (the note may be empty, written as ` ||`). One-time lines add a `* ` before the checkbox and are not indented. Notes and checked state are kept. Nothing is copied when both lists are empty, and a toast says there are no items to export. A toast confirms a successful copy; a clipboard failure shows the same error toast as Share.
  - **Import from text:** Opens a text area for an items export. The paste is read as an **export** when the first non-empty line is `Grocerease export 1`. A preview shows how many items, nested items, and one-time items were recognized, plus warnings. Import assigns new ids and writes `checked` and `note` directly (it does not cascade checked state to descendants). An export paste restores name, note, checked state, nesting, and one-time items. A duplicate sibling name in the paste is skipped, and lines nested under that skipped name are dropped.
  - **Existing collection:** When the Items list and the one-time items are both empty, the paste is written immediately. Otherwise Import asks to **Add** or **Replace** and writes nothing if cancelled. **Replace** clears both lists, then writes the paste. History and settings are left as they are, so old history entries do not recreate replaced items. **Add** keeps current rows and appends pasted ones. A pasted name that matches an existing sibling (case-insensitive) is skipped, and that existing item stays as it is, including its children. One-time items use the same name rule. If alphabetical sort is on, the Items list is sorted after a successful import.
- **Info:** Static marketing text, a copyright line, and a **Privacy policy** row. The row opens `https://github.com/Radakxx/grocerease/blob/main/PRIVACY.md` in the browser.

---

## Persistence and lifecycle

- **Startup (`App.vue`):** Registers the Android-style **back** handler to **exit the app**. Loads **settings** first, then the Items list, the one-time list, and history, **once** for the whole session. If alphabetical sort is on, the Items list is sorted as it is loaded.
- **Items / one-time:** A **deep watch** saves the main list and the one-time list once changes have paused for **300 ms**; nothing is saved until the files have been read. When the app goes to the background (Android **pause**), pending saves are written at once.
- **Settings:** Saved when sorting, history, or **Wrapping** changes.
- **History:** Saved on add, flush, or remove.
- **Alphabetical sort:** Turning it on sorts the whole Items list immediately, from either tab.
- **Messages:** A toast at the top of the screen says when a save failed, when a damaged file was recovered at startup, or when a file could not be read.

---

## Explicit non-features or limitations

- **Share paste:** Not an explicit feature. Import from text still accepts a Share Shopping List copy as a workaround, a soft CSV import, so an older list can be restored. The whole line becomes the name, the note stays empty, and `checked` is **false** because that text does not record checked state. One-time lines become root items on the Items tab. An indented line with no parent line is placed under the nearest included ancestor.
- **Share and export:** Clipboard only (no native share sheet in code).

---

## Document maintenance

Update this file when user-visible behavior or persistence contracts change, so it stays an accurate description of the running app.
