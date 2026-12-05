import { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.radakxx.grocerease',
  appName: 'GrocerEase',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  },
  plugins: {
    SystemBars: {
      // MainActivity pads the WebView for the system bars. Leaving this on
      // clears that padding once the page reports viewport-fit=cover.
      insetsHandling: 'disable'
    }
  }
};

export default config;
