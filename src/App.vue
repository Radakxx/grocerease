<template>
  <ion-app>
    <ion-router-outlet />
  </ion-app>
</template>

<script setup lang="ts">
import { IonApp, IonRouterOutlet, toastController } from '@ionic/vue';
import { App } from '@capacitor/app';
import type { PluginListenerHandle } from '@capacitor/core';
import { onMounted, onUnmounted } from 'vue';
import { useSettings } from '@/composables/settings';
import { loadItemLists, type LoadStatus } from '@/composables/items';
import { loadHistory } from '@/composables/history';
import { flushWrites, onWriteError } from '@/utils/storage';

const handleBackButton = (event: CustomEvent) => {
  event.detail.register(50, () => {
    App.exitApp();
  });
};

async function showToast(message: string, color?: string) {
  const toast = await toastController.create({
    message,
    color,
    duration: 4000,
    // The tab bar and add button sit at the bottom.
    position: 'top',
  });
  await toast.present();
}

/** One toast per burst of failures, not one per file. */
let lastSaveErrorAt = 0;
function reportSaveError(path: string, error: unknown) {
  console.error(`Could not save ${path}:`, error);
  const now = Date.now();
  if (now - lastSaveErrorAt < 5000) return;
  lastSaveErrorAt = now;
  void showToast('Your changes could not be saved. Try again, or restart the app.', 'danger');
}

function reportLoadProblems(statuses: LoadStatus[]) {
  if (statuses.includes('unreadable')) {
    void showToast('Some saved data could not be read. A copy of the damaged file was kept.', 'warning');
  } else if (statuses.includes('recovered')) {
    void showToast('Your saved data was damaged and has been recovered.', 'warning');
  }
}

let pauseListener: PluginListenerHandle | null = null;

onMounted(async () => {
  document.addEventListener('ionBackButton', handleBackButton);
  onWriteError(reportSaveError);
  // Leaving the app (home, recents) pauses it before it can be swiped away.
  pauseListener = await App.addListener('pause', () => {
    void flushWrites();
  });

  // Settings first, so the item lists are read with the right sort order.
  const { loadSettings } = useSettings();
  const settingsStatus = await loadSettings();
  const [itemStatuses, historyStatus] = await Promise.all([loadItemLists(), loadHistory()]);
  reportLoadProblems([settingsStatus, ...itemStatuses, historyStatus]);
});

onUnmounted(() => {
  document.removeEventListener('ionBackButton', handleBackButton);
  onWriteError(null);
  void pauseListener?.remove();
});
</script>
