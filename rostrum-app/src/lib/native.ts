// =====================================================================
// The Rostrum · src/lib/native.ts
// Native (Capacitor) awareness for the shared web codebase.
//
// Inside the Capacitor WebView the page origin is capacitor://localhost
// (iOS) or https://localhost (Android), so RELATIVE fetches to
// /.netlify/functions/* and share links built from window.location.origin
// both point at the wrong host. Everything origin-dependent must go
// through this module.
//
// IMPORTANT: this file must NOT import from @capacitor/*. The native
// bridge is detected via the window.Capacitor global the shell injects,
// so the web bundle builds and runs identically whether or not the
// Capacitor packages are installed.
// =====================================================================

const cap = typeof window !== 'undefined' ? (window as any).Capacitor : undefined;

/** True when running inside the iOS/Android app shell. */
export const isNativeApp: boolean = !!cap?.isNativePlatform?.();

/** 'ios' | 'android' | 'web' */
export const nativePlatform: string = cap?.getPlatform?.() ?? 'web';

/** Canonical web origin — where the shared backend and public URLs live.
 *  Override with VITE_WEB_ORIGIN for staging builds. */
export const WEB_ORIGIN: string =
  (import.meta.env.VITE_WEB_ORIGIN as string | undefined) || 'https://rostrums.site';

/** Origin for user-facing share/invite links. Never the WebView origin —
 *  a shared link must open the website (or deep-link into the app). */
export const shareOrigin: string =
  isNativeApp || typeof window === 'undefined' ? WEB_ORIGIN : window.location.origin;

/** URL for a Netlify function: relative on web (same-origin, unchanged
 *  behavior), absolute against the production backend on native. */
export const fnUrl = (fn: string): string =>
  `${isNativeApp ? WEB_ORIGIN : ''}/.netlify/functions/${fn}`;

/** v1 store policy (decided with the founder 2026-07): the native apps do
 *  not sell digital goods. Pro, tips and pay-per-view are purchased on the
 *  website; the shared account makes them work in-app immediately.
 *  Purchase entry points must check this before starting a checkout. */
export const canPurchaseInApp: boolean = !isNativeApp;

/** Consistent message for gated purchase paths on native. Keep wording
 *  neutral (no "go buy on the web" steering) for App Store review. */
export const PURCHASES_UNAVAILABLE_MSG =
  'Purchases are not available in this version of the app.';
