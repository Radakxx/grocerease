# Changelog

## 1.0.2

### Added

- Messages for empty or failed copies, failed saves, and undo results.
- A confirmation before clearing history.

### Changed

- Undo restores the item's note if it has none.
- The parent picker shows full paths.
- Item names can't contain "||".
- Ticking an item opens its group on the shopping list.

### Fixed

- The Items list could be emptied after an edit and an app restart. Lists damaged this way are recovered.
- Editing an item no longer resets its sub-items, and Cancel no longer changes them.
- Cancelling the duplicate-name prompt keeps the edit.
- Fast completions and undos no longer act on the wrong item.
- Alphabetical sorting applies right away from either tab.

## 1.0.1

### Added

- A privacy policy, linked from Settings.

### Fixed

- Content no longer draws behind the Android status and navigation bars.

## 1.0.0

First public release of GrocerEase, an on-device grocery list manager.

### Added

- Nested items with notes. Checking an item adds it and its child items to the shopping list. Swipe right to add a note, or swipe left to delete an item and its children.
- A shopping list of those checked items, plus one-time items that are removed when completed.
- Optional history, so a completed item can be restored, and a control to clear that history.
- Sorting by creation order, a custom order, or name.
- Search by item name.
- A setting to wrap long names and notes onto more than one line.
- Copy the current shopping list, or copy and restore the items list as text.
