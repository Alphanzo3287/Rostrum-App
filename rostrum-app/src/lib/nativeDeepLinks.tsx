// =====================================================================
// The Rostrum · src/lib/nativeDeepLinks.tsx
// Routes https://rostrums.site/... links opened from outside the app
// (App Links / Universal Links) to the matching in-app screen. Mounted
// inside <BrowserRouter>; a no-op on web.
//
// Uses the injected window.Capacitor bridge (no @capacitor/* import) for
// the same reason as native.ts: web builds must not depend on the
// Capacitor packages being installed.
// =====================================================================
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { isNativeApp, WEB_ORIGIN } from './native';

export function NativeDeepLinks() {
  const navigate = useNavigate();

  useEffect(() => {
    if (!isNativeApp) return;
    const AppPlugin = (window as any).Capacitor?.Plugins?.App;
    if (!AppPlugin?.addListener) return;

    const pending = AppPlugin.addListener('appUrlOpen', (event: { url: string }) => {
      try {
        const u = new URL(event.url);
        if (u.origin !== WEB_ORIGIN) return; // only our own links
        navigate(u.pathname + u.search + u.hash);
      } catch { /* malformed URL — ignore */ }
    });

    return () => {
      Promise.resolve(pending).then((h: any) => h?.remove?.()).catch(() => {});
    };
  }, [navigate]);

  return null;
}
