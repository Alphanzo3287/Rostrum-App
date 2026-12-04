import type { CapacitorConfig } from '@capacitor/cli';

// Bundle ID confirmed with the founder (2026-07-25): site.rostrums.app on
// both stores. NEVER change this after the first store submission.
const config: CapacitorConfig = {
  appId: 'site.rostrums.app',
  appName: 'The Rostrum',
  webDir: 'dist',
  // App theme background behind the WebView (matches the dark UI) so
  // launch/rotation never flashes white.
  backgroundColor: '#0C0B0D',
  server: {
    // Android WebView origin becomes https://localhost — kept in the CORS
    // allowlist in src/server/cors.ts alongside capacitor://localhost (iOS).
    androidScheme: 'https',
  },
  plugins: {
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#0C0B0D',
      overlaysWebView: false,
    },
  },
};

export default config;
