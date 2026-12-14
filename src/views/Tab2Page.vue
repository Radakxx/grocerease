<template>
  <ion-page class="shopping-list-page">
    <ion-content :fullscreen="true">
      <AddOneTimeItemModal ref="oneTimeItemModal" @item-added="handleOneTimeItemAdded" />

      <ion-item v-if="checkedItemsCount === 0 && oneTimeItems.length === 0 && (!historyEnabled || historyItems.length === 0)">
        <ion-title>Your list is empty</ion-title>
      </ion-item>

      <ion-list ref="ionListRef" lines="full" v-if="checkedItemsCount > 0 || oneTimeItems.length > 0">
        <!-- One-time items -->
        <div v-for="item in oneTimeItems" :key="item.id" class="item-wrapper">
          <ion-item :class="['item-legacy', `note-layout-${noteRowLayoutClass}`, { 'has-note': !!item.note }]">
            <ion-label class="item-label">
              <span class="item-name">{{ item.name }}</span>
              <span v-if="item.note" class="item-note">{{ item.note }}</span>
            </ion-label>
            <ion-checkbox 
              slot="end" 
              :checked="item.checked"
              :aria-label="`Toggle ${item.name}`"
              @ionChange="(event) => handleOneTimeItemCheck(item, event)"
            ></ion-checkbox>
          </ion-item>
        </div>
        
        <!-- Regular items from Items tab -->
        <ShoppingListItemComponent
          v-for="item in items"
          :key="item.id"
          :item="item"
          :depth="0"
          @toggle-expand="toggleExpand"
          @check-item="handleItemCheck"
        />
      </ion-list>

      <ion-list
        v-if="historyEnabled && historyItems.length > 0"
        lines="full"
        class="history-list"
      >
        <ion-list-header class="history-list-header">
          <ion-label class="history-header">History</ion-label>
          <ion-button
            class="history-flush-button"
            fill="outline"
            size="small"
            aria-label="Flush history"
            @click.stop="handleFlushHistory"
          >
            Flush
          </ion-button>
        </ion-list-header>

        <ion-item
          v-for="entry in historyItems"
          :key="entry.entryId"
          class="history-row item-legacy"
          :class="[`note-layout-${noteRowLayoutClass}`, { 'has-note': !!entry.itemSnapshot.note }]"
          @click="handleUndoHistory(entry)"
        >
          <ion-label class="history-item-label">
            <span class="item-name">{{ entry.itemSnapshot.name }}</span>
            <span v-if="entry.itemSnapshot.note" class="item-note">{{ entry.itemSnapshot.note }}</span>
          </ion-label>
        </ion-item>
      </ion-list>
    </ion-content>
  </ion-page>
</template>

<script setup lang="ts">
import { computed, ref, watch, inject, onMounted, onUnmounted } from 'vue';
import { IonPage, IonTitle, IonContent, IonList, IonListHeader, IonItem, IonLabel, IonCheckbox, IonButton, alertController } from '@ionic/vue';
import { useItemsList, type ShoppingListItem, type OneTimeItem } from '@/composables/items';
import ShoppingListItemComponent from '@/components/ShoppingListItem.vue';
import AddOneTimeItemModal from '@/components/AddOneTimeItemModal.vue';
import { useSettings } from '@/composables/settings';
import { useHistory, type HistoryEntry, type RegularItemSnapshot, type OneTimeItemSnapshot } from '@/composables/history';
import {
  expandNewlyChecked,
  finishOneTimeItem,
  finishRegularItem,
  restoreOneTimeFromSnapshot,
  restoreRegularFromHistory,
} from '@/utils/shoppingList';
import { showToast } from '@/utils/toast';

const { historyEnabled, noteRowLayoutClass } = useSettings();

const { 
  items, 
  oneTimeItems, 
  addOneTimeItem,
  removeOneTimeItem,
} = useItemsList();

const {
  historyItems,
  addToHistoryFromRegular,
  addToHistoryFromOneTime,
  flushHistory,
  removeHistoryEntry,
} = useHistory();

const oneTimeItemModal = ref<InstanceType<typeof AddOneTimeItemModal>>();
const registerAddHandler = inject<(path: string, fn: (() => void) | null) => void>('registerAddHandler')!;

const checkedItemsCount = computed(() => {
  const countChecked = (itemList: ShoppingListItem[]): number => {
    let count = 0;
    for (const item of itemList) {
      if (item.checked) count++;
      if (item.children) {
        count += countChecked(item.children);
      }
    }
    return count;
  };
  // One-time items are removed when checked, so we only count regular items
  return countChecked(items.value);
});

// Track which items were checked in the previous watch cycle
const previouslyCheckedItems = ref<Set<ShoppingListItem>>(new Set());

onMounted(() => {
  registerAddHandler('/tabs/tab2', () => openOneTimeItemModal());
});

onUnmounted(() => {
  registerAddHandler('/tabs/tab2', null);
});

// Watch for items becoming checked and auto-expand them and their descendants
watch(
  () => items.value,
  () => {
    previouslyCheckedItems.value = expandNewlyChecked(items.value, previouslyCheckedItems.value);
  },
  { deep: true, immediate: false }
);

const toggleExpand = (item: ShoppingListItem) => {
  item.expandedShoppingList = !item.expandedShoppingList;
};

const handleItemCheck = async (item: ShoppingListItem, checked: boolean) => {
  await finishRegularItem(item, checked, historyEnabled.value, addToHistoryFromRegular);
};

const openOneTimeItemModal = () => {
  oneTimeItemModal.value?.openModal();
};

const handleOneTimeItemAdded = async (name: string, note: string) => {
  await addOneTimeItem(name, note);
};

const handleOneTimeItemCheck = async (item: OneTimeItem, event: CustomEvent) => {
  await finishOneTimeItem(
    item,
    event.detail.checked,
    historyEnabled.value,
    addToHistoryFromOneTime,
    removeOneTimeItem,
  );
};

/** Asks first, because flushed entries can no longer be undone. */
const handleFlushHistory = async () => {
  const alert = await alertController.create({
    header: 'Clear history?',
    message: 'This removes every history entry. Completed items can then no longer be put back.',
    buttons: [
      { text: 'Cancel', role: 'cancel' },
      { text: 'Clear', role: 'destructive' },
    ],
  });
  await alert.present();
  const { role } = await alert.onDidDismiss();
  if (role !== 'destructive') return;
  await flushHistory();
};

const handleUndoHistory = async (entry: HistoryEntry) => {
  if (!historyEnabled.value) return;
  // A second tap can arrive before the row is gone; undo each entry only once.
  if (!historyItems.value.some((e) => e.entryId === entry.entryId)) return;
  const name = entry.itemSnapshot.name;

  if (entry.type === 'regular') {
    const restored = restoreRegularFromHistory(
      items.value,
      entry.sourceItemId,
      entry.itemSnapshot as RegularItemSnapshot,
    );
    if (!restored) {
      // Deleted items are not recreated, so the entry stays where it is.
      void showToast(`"${name}" is no longer on the Items tab, so it can't be put back.`, 'warning');
      return;
    }

    await removeHistoryEntry(entry.entryId);
    void showToast(`"${name}" is back on the shopping list.`);
    return;
  }

  restoreOneTimeFromSnapshot(oneTimeItems.value, entry.itemSnapshot as OneTimeItemSnapshot);
  await removeHistoryEntry(entry.entryId);
  void showToast(`"${name}" is back on the shopping list.`);
};

</script>

<style>
/* Ionic computes scroll insets dynamically in fullscreen mode. On Tab2 those insets
   can become much larger than the real content, creating a long blank scroll tail.
   Cap the bottom padding so the last history row can scroll clear of the tab bar. */
.shopping-list-page ion-content::part(scroll) {
  padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 112px) !important;
}

/* Right side: Ionic adds safe area only on .item-inner's right, so we zero end padding
   so the row/checkbox extends to the safe area edge (left side uses padding-start only). */
.shopping-list-page ion-list ion-item {
  --inner-padding-end: 0;
  --padding-end: 0;
  --border-width: 0; /* Hide Ionic's default border (it's inset due to padding) */
  position: relative;
  overflow: visible;
}

/* Ensure ion-list doesn't clip the separator line and remove any padding that would clip */
.shopping-list-page ion-list {
  overflow: visible;
  --padding-start: 0;
  --padding-end: 0;
}

/* Item wrapper for separator line positioning - extend to viewport edges */
.shopping-list-page ion-list .item-wrapper {
  position: relative;
  overflow: visible;
  margin-left: calc(-1 * var(--padding-start, 16px) - var(--ion-safe-area-left, 0px));
  margin-right: calc(-1 * var(--padding-end, 0px) - var(--ion-safe-area-right, 0px));
  padding-left: calc(var(--padding-start, 16px) + var(--ion-safe-area-left, 0px));
  padding-right: calc(var(--padding-end, 0px) + var(--ion-safe-area-right, 0px));
}

/* Full-width separator line that extends to screen edge */
.shopping-list-page ion-list .item-wrapper::after {
  content: '';
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  height: 0.55px;
  background-color: var(--ion-item-border-color, var(--ion-border-color, var(--ion-color-step-250, #c8c7cc)));
  pointer-events: none;
  z-index: 1;
}

/* Also handle ShoppingListItemComponent items that aren't wrapped */
.shopping-list-page ion-list ion-item::after {
  content: '';
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  height: 0.55px;
  background-color: var(--ion-item-border-color, var(--ion-border-color, var(--ion-color-step-250, #c8c7cc)));
  pointer-events: none;
  z-index: 1;
}

.shopping-list-page ion-checkbox {
  --size: 32px;
  --checkbox-background-checked: #ff6b47;
  flex-shrink: 0;
  margin-inline-end: 16px;
}

.shopping-list-page ion-checkbox::part(container) {
  border-radius: 6px;
  border: 2px solid #ff6b47;
}

.shopping-list-page {
  position: relative;
}

.history-list {
  margin-top: 8px;
}

.history-list-header {
  position: relative;
  align-items: center;
  min-height: 48px;
}

.history-header {
  text-align: center;
  width: 100%;
  font-weight: 500;
  color: var(--ion-color-dark);
  opacity: 0.7;
  pointer-events: none;
}

.history-row {
  cursor: pointer;
  opacity: 0.55;
  --background: transparent;
}

.history-row:hover {
  opacity: 0.7;
}

.history-flush-button {
  position: absolute;
  right: 12px;
  top: 50%;
  transform: translateY(-50%);
  z-index: 2;
  margin: 0;
  height: 32px;
  font-size: 13px;
  font-weight: 600;
  --padding-start: 12px;
  --padding-end: 12px;
  --border-width: 2px;
  --border-color: #2563eb;
  --border-style: solid;
  --color: #2563eb;
  --background: transparent;
  --background-activated: rgba(37, 99, 235, 0.08);
  --background-hover: rgba(37, 99, 235, 0.06);
  --border-radius: 8px;
}
</style>