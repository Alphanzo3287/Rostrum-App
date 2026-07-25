# The Rostrum — Mobile (Capacitor) Guide

Native iOS + Android shells around the existing React/Vite app. One backend,
one account system: the apps talk to the same Supabase / Netlify Functions /
LiveKit / Stripe backend as https://rostrums.site.

**Bundle ID (both stores, permanent):** `site.rostrums.app`
**v1 store policy:** no digital-goods purchases in-app. Pro, tips and
pay-per-view are bought on the website; the shared account makes them work
in the app immediately. Creator payouts (Stripe Connect) are unaffected.
**Push notifications:** deferred to v1.1.

---

## Running the app locally (founder's machine)

Prereqs: Node 20+, Xcode 15+ with an iOS Simulator (Mac only), Android
Studio with an emulator, CocoaPods (`sudo gem install cocoapods`).

```bash
git pull
cd rostrum-app
npm install
npm run build          # bakes .env values into dist/
npx cap sync           # copies dist/ + plugin config into ios/ and android/

npx cap open ios       # opens Xcode → pick a simulator → Run
npx cap open android   # opens Android Studio → pick an emulator → Run
```

First iOS open only: Xcode will run `pod install` (or run
`cd ios/App && pod install` yourself if the build complains about Pods).
In Xcode → target **App** → *Signing & Capabilities*, pick your Apple
Developer team so automatic signing works.

Camera/mic (LiveKit rooms) do not work in the iOS **Simulator** — test
debate rooms on a **real device** on both platforms. This is the highest-
risk piece; test it before anything else.

## How the pieces fit

- `capacitor.config.ts` — app ID/name, `dist` as webDir, dark background,
  status-bar defaults.
- `src/lib/native.ts` — all native awareness. Detects the shell via the
  injected `window.Capacitor` global (deliberately NOT an `@capacitor/*`
  import, so web builds never depend on the mobile packages). Exposes:
  - `fnUrl(name)` — Netlify function URL: relative on web, absolute
    against `https://rostrums.site` on native. Every backend call in
    `src/lib/` goes through this.
  - `shareOrigin` — origin for share/invite links and the password-reset
    redirect (always the website, never the WebView origin).
  - `canPurchaseInApp` — false on native; checkout entry points throw a
    friendly error. UI-level hiding of purchase buttons is still TODO.
- `src/server/cors.ts` + wrapped functions — the WebView origin
  (`capacitor://localhost` iOS, `https://localhost` Android) is
  cross-origin to rostrums.site, so all client-called functions now answer
  CORS preflights for exactly those origins. **The mobile apps cannot reach
  the backend until this functions change is deployed to rostrums.site.**
- `src/lib/nativeDeepLinks.tsx` — routes rostrums.site links opened via
  App Links / Universal Links to the right screen in-app.

## Deploy prerequisites the website must ship (founder)

1. **CORS (required before device testing):** deploy the updated
   `netlify/functions/` + `src/server/` to rostrums.site.
2. **Android App Links:** serve
   `https://rostrums.site/.well-known/assetlinks.json` containing the
   app's package name (`site.rostrums.app`) and the SHA-256 of the signing
   cert (get it from Play Console → App integrity after first upload).
3. **iOS Universal Links:** serve
   `https://rostrums.site/.well-known/apple-app-site-association`
   (no extension, JSON, `applinks` section listing
   `<TEAMID>.site.rostrums.app` and the paths: `/debate/*`, `/broadcast/*`,
   `/replay/*`, `/u/*`, `/tournament/*`, `/community/*`, `/pro`,
   `/earnings`). Both files can live in `public/.well-known/` in this repo
   once the values are known.

⚠️ Because the web app is deployed by replacing `src/` + `netlify/` via
github.dev, make sure that copy INCLUDES the changes from this branch after
it merges — deploying an older `src/` would undo the native-awareness fixes
(the web app itself would keep working; the mobile apps would break).

## Known gaps / next steps

1. **LiveKit on real devices** — camera/mic publish + background audio
   (iOS `UIBackgroundModes: audio` is declared; verify the audio session
   behaves during a broadcast).
2. **Purchase UI on native** — buttons still render; they fail with a
   friendly error. Hide/replace them before store submission (Apple
   rejects paywalls that point at external purchases outside the US).
3. **Password reset on native** — currently completes on the website
   (works, shared account). In-app completion needs the recovery deep link
   parsed into a Supabase session.
4. **Icons + splash** — founder has `rostrum-app-icons.zip`; drop per its
   README, then `npx cap sync`.
5. **Store metadata, TestFlight / Play Internal Testing.**
6. Session persistence in the WebView looked fine in theory (localStorage
   persists in Capacitor); verify a relaunch keeps you signed in on device,
   else switch Supabase auth storage to Capacitor Preferences.
