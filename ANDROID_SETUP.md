# Android App Setup — AI Photo Studio

Your React web app has been wrapped into a real Android app using **Capacitor**. The app already supports everything you asked for:

1. **Source image upload** (photo of a person)
2. **Reference image upload** (second image, e.g. clothing)
3. **Command / prompt box** (natural-language edit instruction)
4. **AI editing** (sends both images + prompt to the backend AI model)
5. **Result display** (side-by-side or slider compare with original)
6. **Download** the final image

## Prerequisites

- **Node.js 18+** (you have v22.14.0 ✓)
- **Backend running** (`server/`) with AI configured — see below
- **Android Studio + Android SDK** to compile the APK (NOT yet installed on this machine — see Step 6)

Your phone and computer must be on the **same Wi-Fi network**.

---

## Step 1 — Configure & run the backend

Edit `server/.env`. You have two options:

### Option A: Cloudflare Workers AI (online, real FLUX.2 model)
```env
PORT=8787
CLOUDFLARE_ACCOUNT_ID=your_account_id
CLOUDFLARE_API_TOKEN=your_api_token
MAX_UPLOAD_BYTES=10485760
```

### Option B: Local / offline (runs on your machine, no Cloudflare)
```env
PORT=8787
AI_PROVIDER=local
LOCAL_AI_URL=http://127.0.0.1:8188/edit
```
Then run the local AI server: `cd local-ai && python local_edit_server.py`

Start the backend:
```bash
cd server
npm install
npm run dev   # runs on http://localhost:8787
```

---

## Step 2 — Find your computer's LAN IP

The Android phone cannot reach `localhost` (that means the phone itself). You need your computer's local IP.

On Windows, run in Command Prompt or PowerShell:
```
ipconfig
```
Look for **IPv4 Address** under your Wi-Fi adapter, e.g. `192.168.1.50`.

---

## Step 3 — Point the frontend at your computer

Edit `client/.env` and set `VITE_API_BASE` to your computer's LAN IP:

```env
VITE_API_BASE=http://192.168.1.50:8787/api
```
(Replace `192.168.1.50` with your actual IP.)

> Do **not** use `http://localhost:8787/api` on Android — it won't work.

---

## Step 4 — Build the web app & sync to Android

```bash
cd client
npm install          # already done if you built before
npm run build        # creates dist/
npx cap copy android # copies web assets into the Android project
```

Every time you change the frontend, re-run `npm run build && npx cap copy android`.

---

## Step 5 — Open in Android Studio

You need **Android Studio** with the Android SDK installed.

```bash
cd client
npx cap open android
```

This opens the `android/` folder in Android Studio. Then:

1. Wait for Gradle sync to finish.
2. Connect your Android phone via USB with **USB debugging** enabled, or create an emulator.
3. **Build → Build Bundle(s) / APK(s) → Build APK(s)**
4. The APK appears at `android/app/build/outputs/apk/debug/app-debug.apk`
5. Install it: drag the APK onto your phone, or run:
   ```
   adb install android/app/build/outputs/apk/debug/app-debug.apk
   ```

---

## Step 6 — Install Android Studio (not yet on this machine)

`ANDROID_HOME` is not set and Android Studio isn't installed here, so you can't compile the APK on this machine yet. To do so:

1. Download Android Studio: https://developer.android.com/studio
2. Install it, then open **SDK Manager** and install:
   - Android SDK Platform (API 34 or 35 recommended)
   - Android SDK Build-Tools
   - Android SDK Command-line Tools
3. Set `ANDROID_HOME` (e.g. `%LOCALAPPDATA%\Android\Sdk`) and add `%ANDROID_HOME%\platform-tools` and `emulator` to your PATH.
4. Install Java 17+ (Android Studio bundles its own JDK; your current Java 8 is old but the bundled one will be used).

---

## How the app works on the phone

- **Gallery / camera:** Tap an upload area → Android opens the file picker. Choose a photo from your gallery. (The `<input type="file">` works natively in the Android WebView.)
- **Reference image:** Toggle "Use second/reference image" on, then upload the reference (e.g. clothing photo).
- **Command:** Type your instruction in the "Describe your edit" box, e.g. *"Replace the background with a beach at sunset"* or *"Put the outfit from the reference image on the person."*
- **Generate:** Tap **Generate edit**. The app sends source image + reference image + prompt to your backend AI.
- **Result:** The edited image displays with side-by-side/slider compare against the original. Tap **Download** to save to your phone's Downloads folder.

---

## Files changed/added for Android

| File | Purpose |
|------|---------|
| `client/src/api.ts` | Configurable API base URL (`VITE_API_BASE`) |
| `client/.env` / `.env.example` | `VITE_API_BASE` config |
| `client/src/App.tsx` | All `fetch()` calls now use `apiUrl()` |
| `client/capacitor.config.json` | Capacitor app config (appId, cleartext traffic, camera plugin) |
| `client/android/` | Generated native Android project |
| `client/android/app/src/main/AndroidManifest.xml` | Added CAMERA, READ_MEDIA_IMAGES, READ_EXTERNAL_STORAGE, cleartext traffic |

---

## Quick test without Android Studio (PWA)

If you just want to try the app on your phone without compiling an APK:

1. Run the backend (`server`) and frontend (`client`, `npm run dev`).
2. Set `VITE_API_BASE` to your computer's LAN IP in `client/.env`, restart Vite.
3. Open Chrome on your Android phone and navigate to `http://<your-ip>:5173`.
4. Tap Chrome menu → **"Add to Home screen"** — it installs like an app.
