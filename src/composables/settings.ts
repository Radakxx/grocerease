import { ref, computed, watch } from 'vue';
import { readJsonFile, writeJsonFile, type ReadResult } from '@/utils/storage';
import { flushHistory } from '@/composables/history';

const SETTINGS_FILENAME = "settings.json";

interface Settings {
    customSortEnabled: boolean;
    alphabeticalSortEnabled: boolean;
    historyEnabled: boolean;
    wrapNameAndNote?: boolean;
}

// Sorting state - mutually exclusive
const customSortEnabled = ref(false);
const alphabeticalSortEnabled = ref(false);

// History state
const historyEnabled = ref(false);

// When off, name and note sit on two ellipsized lines. When on, both wrap.
const wrapNameAndNote = ref(false);
const noteRowLayoutClass = computed(() => (wrapNameAndNote.value ? 'wrap' : 'stack'));

// Creation order sort is computed: it's ON when the other two are OFF
const creationOrderSortEnabled = computed(() => {
    return !customSortEnabled.value && !alphabeticalSortEnabled.value;
});

const isSettingsObject = (value: unknown): value is Partial<Settings> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** A missing or unusable file keeps the defaults. */
const loadSettings = async (): Promise<ReadResult<unknown>['status']> => {
    const result = await readJsonFile(SETTINGS_FILENAME, isSettingsObject);
    if (result.status !== 'ok' && result.status !== 'recovered') return result.status;
    const settings = result.value;
    if (settings.customSortEnabled !== undefined) {
        customSortEnabled.value = settings.customSortEnabled;
    }
    if (settings.alphabeticalSortEnabled !== undefined) {
        alphabeticalSortEnabled.value = settings.alphabeticalSortEnabled;
    }
    if (settings.historyEnabled !== undefined) {
        historyEnabled.value = settings.historyEnabled;
    }
    if (typeof settings.wrapNameAndNote === 'boolean') {
        wrapNameAndNote.value = settings.wrapNameAndNote;
    }
    return result.status;
};

const saveSettings = async () => {
    await writeJsonFile(SETTINGS_FILENAME, {
        customSortEnabled: customSortEnabled.value,
        alphabeticalSortEnabled: alphabeticalSortEnabled.value,
        historyEnabled: historyEnabled.value,
        wrapNameAndNote: wrapNameAndNote.value,
    });
};

// Watch for changes and auto-save
watch([customSortEnabled, alphabeticalSortEnabled, historyEnabled, wrapNameAndNote], saveSettings);

// When history is disabled, clear persisted history as well.
watch(historyEnabled, async (enabled) => {
    if (!enabled) {
        await flushHistory();
    }
});

export function useSettings() {
    function handleCustomSortingChange(isChecked: boolean) {
        if (isChecked) {
            // Turn off other options
            alphabeticalSortEnabled.value = false;
            customSortEnabled.value = true;
        } else {
            customSortEnabled.value = false;
        }
    }

    function handleAlphabeticalSortChange(isChecked: boolean) {
        if (isChecked) {
            // Turn off other options
            customSortEnabled.value = false;
            alphabeticalSortEnabled.value = true;
        } else {
            alphabeticalSortEnabled.value = false;
        }
    }

    function handleHistoryChange(isChecked: boolean) {
        historyEnabled.value = isChecked;
    }

    function handleWrapNameAndNoteChange(isChecked: boolean) {
        wrapNameAndNote.value = isChecked;
    }

    return {
        customSortEnabled,
        alphabeticalSortEnabled,
        creationOrderSortEnabled,
        historyEnabled,
        wrapNameAndNote,
        noteRowLayoutClass,
        handleCustomSortingChange,
        handleAlphabeticalSortChange,
        handleHistoryChange,
        handleWrapNameAndNoteChange,
        loadSettings,
    };
}
