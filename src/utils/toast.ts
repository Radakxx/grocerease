import { toastController } from '@ionic/vue';

/** A short message at the top of the screen; the tab bar and add button sit at the bottom. */
export async function showToast(message: string, color?: string, duration = 2500): Promise<void> {
  const toast = await toastController.create({
    message,
    color,
    duration,
    position: 'top',
  });
  await toast.present();
}
