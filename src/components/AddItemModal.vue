<template>
    <ion-modal class="edit-item-modal" ref="addItemModal" @ionModalDidPresent="onModalPresented" @ionModalWillDismiss="onModalWillDismiss" @ionModalDidDismiss="onModalDidDismiss">
        <div class="edit-item-shell">
        <ion-header>
            <ion-toolbar>
                <ion-buttons slot="start">
                    <ion-button @click="closeModal()">Cancel</ion-button>
                </ion-buttons>
                <ion-title>{{ title }}</ion-title>
                <ion-buttons slot="end">
                    <ion-button :strong="true" @click="confirm()">Confirm</ion-button>
                </ion-buttons>
            </ion-toolbar>
        </ion-header>
        <div class="edit-item-form">
            <ion-item class="item-legacy">
                <ion-input label="Item name" label-placement="stacked" ref="input" type="text"
                    v-model="addItemModalText"
                    :class="{ 'ion-invalid': nameInvalid, 'ion-touched': nameInvalid }"
                    :error-text="NAME_SEPARATOR_ERROR"></ion-input>
            </ion-item>
            <ion-item v-if="editing" class="item-legacy">
                <ion-input 
                    label="Note" 
                    label-placement="stacked"
                    v-model="localNote" 
                    placeholder="Add a note"
                    type="text"
                ></ion-input>
            </ion-item>
            <ion-item v-if="editing" class="item-legacy checkbox-item">
                <ion-label position="stacked">Checked</ion-label>
                <ion-checkbox 
                    slot="end"
                    :checked="localChecked"
                    :aria-label="`Toggle checked state for ${addItemModalText}`"
                    @ionChange="handleCheckboxChange"
                ></ion-checkbox>
            </ion-item>
            <ion-item class="item-legacy">
                <ion-select 
                    label="Parent (optional)" 
                    label-placement="stacked"
                    v-model="selectedParent" 
                    :compare-with="sameItem"
                    placeholder="None (root item)" 
                    interface="popover"
                >
                    <ion-select-option :value="null">None (root item)</ion-select-option>
                    <ion-select-option v-for="option in parentOptions" :key="option.item.id" :value="option.item">
                        {{ option.label }}
                    </ion-select-option>
                </ion-select>
            </ion-item>
            
            <!-- Add new child when editing -->
            <div v-if="editing" class="add-child-section">
                <ion-item class="item-legacy">
                    <ion-input 
                        label="Add sub-item" 
                        label-placement="stacked" 
                        v-model="newChildName" 
                        placeholder="Enter sub-item name"
                        :class="{ 'ion-invalid': childNameInvalid, 'ion-touched': childNameInvalid }"
                        :error-text="NAME_SEPARATOR_ERROR"
                        @keyup.enter="addChild"
                    ></ion-input>
                    <ion-button slot="end" @click="addChild" :disabled="!newChildName.trim() || childNameInvalid">
                        <ion-icon slot="icon-only" :icon="add"></ion-icon>
                    </ion-button>
                </ion-item>
            </div>
        </div>

            <!-- Sub-items scroll on their own. Text fields stay outside that
                 scroller, because Android misplaces inputs once it has to scroll. -->
            <div v-if="editing && localChildren.length > 0" class="children-section">
                <ion-item class="item-legacy sub-items-header">
                    <div><strong>Sub-items:</strong></div>
                </ion-item>
                <ion-item v-for="(child, index) in localChildren" :key="child.id ?? index" class="item-legacy sub-item-row">
                    <ion-label class="sub-item-name">{{ child.name }}</ion-label>
                    <ion-button slot="end" fill="clear" @click="removeChild(index)">
                        <ion-icon slot="icon-only" :icon="trash"></ion-icon>
                    </ion-button>
                </ion-item>
            </div>
        </div>
    </ion-modal>
</template>
  
<script setup lang="ts">
import {
    IonModal,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonButton,
    IonTitle,
    IonInput,
    IonItem,
    IonLabel,
    IonSelect,
    IonSelectOption,
    IonIcon,
    IonCheckbox,
    alertController,
} from '@ionic/vue';
import { ref, defineProps, defineEmits, computed } from 'vue';
import { add, trash } from 'ionicons/icons';
import type { ShoppingListItem } from '@/composables/items';
import { NAME_SEPARATOR_ERROR, nameHasSeparator } from '@/utils/itemTransfer';
import { createId } from '@/utils/ids';
import { cloneItemTree, sameItem, type ParentOption } from '@/utils/itemEdit';

defineProps<{ 
    title: string;
    parentOptions?: ParentOption[];
}>();

const emit = defineEmits<{
    (e: 'item-confirmed', name: string, parent: ShoppingListItem | null, children?: ShoppingListItem[], note?: string, checked?: boolean): void;
    (e: 'closed'): void;
}>();

const addItemModal = ref();
const addItemModalText = ref('');
const selectedParent = ref<ShoppingListItem | null>(null);
const newChildName = ref('');
const input = ref();
/** The live item being edited, or null when adding. Never changed by the modal. */
const sourceItem = ref<ShoppingListItem | null>(null);
const editing = computed(() => sourceItem.value !== null);
/** A deep copy of the sub-items, made once per edit; only Confirm hands it back. */
const localChildren = ref<ShoppingListItem[]>([]);
const localNote = ref('');
const localChecked = ref(false);

// Existing names are not checked, so an item that already has `||` can still be edited.
const nameInvalid = computed(() => {
    const name = addItemModalText.value.trim();
    if (sourceItem.value && name === sourceItem.value.name.trim()) return false;
    return nameHasSeparator(name);
});
const childNameInvalid = computed(() => nameHasSeparator(newChildName.value));
const hasDuplicateChildName = (name: string): boolean => {
    const normalized = name.trim().toLowerCase();
    return localChildren.value.some(
        (child) => child.name.trim().toLowerCase() === normalized
    );
};

/** `item` is null when adding. The modal reads it here, not from a prop, so it never sees a stale value. */
const openModal = (item: ShoppingListItem | null, currentParent: ShoppingListItem | null = null) => {
    sourceItem.value = item;
    addItemModalText.value = item ? item.name : '';
    selectedParent.value = currentParent;
    newChildName.value = '';
    localChildren.value = item?.children ? cloneItemTree(item.children) : [];
    localNote.value = item?.note || '';
    localChecked.value = item?.checked || false;
    addItemModal.value.$el.present();
}

function modalWrapper(): HTMLElement | null {
    const modalEl = addItemModal.value?.$el as HTMLElement | undefined;
    return modalEl?.shadowRoot?.querySelector('.modal-wrapper') ?? null;
}

function onModalPresented() {
    // Drop the leftover translate so Android does not paint the fields off their rows.
    // It is put back when closing so the dismiss animation can move the dialog.
    const wrapper = modalWrapper();
    if (wrapper) wrapper.style.transform = 'none';
    focusNameInput();
}

function onModalWillDismiss() {
    modalWrapper()?.style.removeProperty('transform');
}

/** Runs for every way of closing: Cancel, Confirm, or the back button. */
function onModalDidDismiss() {
    sourceItem.value = null;
    selectedParent.value = null;
    newChildName.value = '';
    localChildren.value = [];
    localNote.value = '';
    localChecked.value = false;
    emit('closed');
}

function focusNameInput() {
    const el = input.value?.$el ?? input.value;
    if (el?.setFocus) {
        el.setFocus();
    } else {
        const nativeInput = el?.shadowRoot?.querySelector('input') ?? el?.querySelector('input');
        nativeInput?.focus();
    }
}

const closeModal = () => {
    addItemModal.value.$el.dismiss();
};

const confirmChildDuplicateProceed = async (): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
        alertController
            .create({
                header: 'Duplicate sub-item',
                message:
                    'A sub-item with this name already exists here. Do you want to add it anyway?',
                backdropDismiss: false,
                buttons: [
                    { text: 'Cancel', role: 'cancel', handler: () => resolve(false) },
                    { text: 'Add anyway', role: 'confirm', handler: () => resolve(true) },
                ],
            })
            .then((alert) => alert.present());
    });
};

const addChild = async () => {
    const name = newChildName.value.trim();
    if (!name || nameHasSeparator(name)) {
        return;
    }

    if (hasDuplicateChildName(name)) {
        const proceed = await confirmChildDuplicateProceed();
        if (!proceed) {
            return;
        }
    }

    // Insert at the beginning so the new sub-item appears at the top of the list.
    // The id is set here so rendering the list does not have to add one and save again.
    localChildren.value.unshift({
        id: createId(),
        name,
        note: '',
        checked: false,
    });
    newChildName.value = '';
};

const removeChild = (index: number) => {
    localChildren.value.splice(index, 1);
};

// Helper functions to check/uncheck all descendants (matching behavior from items list)
const checkAllDescendants = (children: ShoppingListItem[]) => {
    for (const child of children) {
        if (!child.checked) {
            child.checked = true;
        }
        if (child.children) {
            checkAllDescendants(child.children);
        }
    }
};

const uncheckAllDescendants = (children: ShoppingListItem[]) => {
    for (const child of children) {
        child.checked = false;
        if (child.children) {
            uncheckAllDescendants(child.children);
        }
    }
};

// Handle checkbox change - propagate to children like in the items list
const handleCheckboxChange = (event: CustomEvent) => {
    const checked = event.detail.checked;
    localChecked.value = checked;
    
    // Propagate to all children (matching behavior from HierarchicalItem)
    if (checked) {
        // Check parent: check all descendants
        checkAllDescendants(localChildren.value);
    } else {
        // Uncheck parent: uncheck all descendants
        uncheckAllDescendants(localChildren.value);
    }
};

/**
 * Hands the edit to the page. The modal stays open: the page closes it once the
 * edit is applied, and leaves it open if the user backs out of a duplicate-name prompt.
 */
const confirm = () => {
    if (input.value && addItemModalText.value.trim() && !nameInvalid.value) {
        const children = editing.value ? localChildren.value : undefined;
        const note = editing.value ? localNote.value : undefined;
        const checked = editing.value ? localChecked.value : undefined;
        emit('item-confirmed', addItemModalText.value.trim(), selectedParent.value, children, note, checked);
    }
};

defineExpose({
    openModal,
    closeModal,
})
</script>

<style scoped>
.edit-item-shell {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--ion-background-color, #fff);
}

.edit-item-form {
    flex: 0 0 auto;
    overflow: visible;
    padding: 16px 16px 0;
}

.children-section {
    flex: 1 1 auto;
    min-height: 0;
    margin: 16px 16px 0;
    border-top: 1px solid var(--ion-color-light);
    padding-top: 16px;
    padding-bottom: 16px;
    overflow-x: hidden;
    overflow-y: auto;
}

.add-child-section {
    margin-top: 16px;
    border-top: 1px solid var(--ion-color-light);
    padding-top: 16px;
}

ion-select {
    width: 100%;
    max-width: 100%;
}

ion-item {
    --min-height: auto;
}

ion-item ion-label[position="stacked"] {
    width: 100%;
}

.checkbox-item {
    --padding-start: 16px;
    --inner-padding-end: 16px;
    --min-height: 48px;
    width: 100%;
}

.checkbox-item ion-label[position="stacked"] {
    width: 100%;
    margin-bottom: 0;
}

.children-section ion-item {
    --padding-start: 16px;
    --inner-padding-end: 16px;
    width: 100%;
    max-width: 100%;
}

.children-section ion-item::part(native) {
    width: 100%;
    max-width: 100%;
}

.children-section .sub-item-row {
    width: 100%;
    max-width: 100%;
}

.children-section .sub-item-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>