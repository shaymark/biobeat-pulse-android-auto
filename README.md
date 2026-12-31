# Android Auto WebView (sideload only)

Shows one website, Car Hub (https://car-hub-il.vercel.app; older installs still use https://biobeat-car-hub.vercel.app). Hub source: shaymark/car-hub. Fullscreen on Android Auto and on the phone.
To change the URL, edit `START_URL` in `app/build.gradle.kts` and rebuild.

## הורדה / Download
- **APK (קישור ישיר / direct download):** https://car-hub-il.vercel.app/download/CarHub.apk
- **דף הורדה והתקנה / install page:** https://car-hub-il.vercel.app/download
- **אתר Car Hub / live site:** https://car-hub-il.vercel.app
- **קוד האתר / hub source:** https://github.com/shaymark/car-hub

## How it works
- `WebCarAppService` is a Car App Library service in the NAVIGATION category (the only category that gets a drawable surface).
- `WebScreen` returns a `NavigationTemplate`. It has Home (back to the hub) and Reload buttons, because the template requires an action strip, and a PAN map button, because the host only forwards drag gestures when PAN is present.
- `CarWebRenderer` (SurfaceCallback): car Surface -> private `VirtualDisplay` -> `Presentation` -> `WebView`.
  `onClick`/`onScroll`/`onFling`/`onScale` are turned into synthetic MotionEvents, fling and zoom.
- `PhoneActivity`: phone launcher, same URL, immersive fullscreen.

## Points of interest (v2.2)
- `Geo` (CarServices.kt): phone GPS via LocationManager (fused provider on Android 12+), plus the car's own GPS
  through Car App Library `CarSensors` when the host offers it. A `location` foreground service keeps
  updates at full rate while only the car screen is used.
- Fixes are pushed only into the hub's own pages: `window.__aaLoc({lat,lon,acc,speed,heading,src,time})`,
  `window.__carLocation`, and a `carlocation` event (re-sent every 2.5 s so a fresh page gets a position).
- `window.AACar.speak(text,id)` / `stop()`: native Hebrew TextToSpeech (Android WebView has no speechSynthesis),
  played as navigation guidance so it uses the car speakers and ducks music; events come back via `__aaTtsEvent(id, ev)`.
- Location permission is asked on the phone (open the app once); in the car a toast asks for it if missing.

## File picker (v2.4)
- The phone WebView now implements `WebChromeClient.onShowFileChooser`, so `<input type=file>`
  (for example, a custom sushi tablecloth image) opens the system picker. v2.3 and earlier ignored it.
- The car screen still cannot pick a file (no file UI). Choose the image in the Car Hub app
  on the phone; that image lives in the app WebView's storage, which is what the car uses.
  A copy picked in Chrome stays in Chrome and will not appear in the car.

## Food map (v2.5)
- Pinch in the car now calls `window.AAInput.zoom(factor, focusX, focusY)` on pages that expose AAInput
  (the hub's /foodmap page), instead of zooming the whole WebView. Drags already arrive as `AAInput.steer(dx, dy)`.
- `window.AACar.navigate(lat, lon, name)`: hands a destination to the navigation app. In the car it uses
  `CarContext.startCarApp(ACTION_NAVIGATE, geo:...)` (Waze / Google Maps on the car screen); on the phone a `geo:` intent.

## Money saved tile (v2.6)
- The hub's new /money page («כמה חסכת») turns GPS speed into a live ₪ counter. The page lives on the website; the app
  pushes the speed it needs.
- Location pushes now also carry `speedAcc` (m/s) when Android reports it, and the 2.5 s keep-alive re-send of the last
  fix is marked `stale: true`, so the page doesn't treat an old fix as a fresh speed reading (for example, in a tunnel).
- The location notification text mentions the money counter.

## Karaoke / now playing (v2.7)
- `NowPlaying.MediaListener` is a `NotificationListenerService`. It does nothing with notifications; it is only
  there because `MediaSessionManager.getActiveSessions` (what Spotify / any player is playing) requires an
  enabled notification listener. The user enables it once: Settings > Notifications > Notification access
  (Device & app notifications) > Car Hub.
- The playing session (preferred: state PLAYING) is pushed to the page as `window.__aaNowPlaying(f)` plus a
  `nowplaying` window event, on metadata/state changes (incl. seeks) and every 1 s while playing:
  `{perm, active, pkg, title, artist, album, durationMs, positionMs, speed, state, sampleRt, nowRt}`.
  `sampleRt`/`nowRt` are `SystemClock.elapsedRealtime()`, so position at push = `positionMs + (nowRt - sampleRt) * speed`.
- `AACar.nowPlayingAccess()`, `AACar.openNowPlayingAccess()`, `AACar.nowPlaying()` (pull, JSON string),
  `AACar.mediaControl("toggle"|"play"|"pause"|"next"|"prev")`.

## Build
```
export JAVA_HOME=/home/box/sdk/jdk17 ANDROID_HOME=/home/box/sdk/android
./gradlew assembleRelease
# -> app/build/outputs/apk/release/app-release.apk (signed with the debug key, minify off)
```

## Install
1. Install the APK on the phone (allow installing from this source).
2. Android Auto settings (Settings > Connected devices > Android Auto): tap "Version" 10 times > OK to enable developer mode.
3. Three-dot menu > Developer settings > enable "Unknown sources".
4. Android Auto settings > Customize launcher > make sure "Car Hub" is checked.
5. Reconnect to the car.

## Why it may not appear in Android Auto (and the fix)
Android Auto's app validator treats every Car App Library app as a "template" app. The developer
"Unknown sources" switch does not cover template apps, so a plainly sideloaded copy is rejected
(`CAR.VALIDATOR: Package DENIED`) and never shows in the car or in Customize launcher.
No manifest change fixes this. What works on stock phones (reports from Oct-Nov 2026) is installing
the APK so Android records Google Play as the installer:
- KingInstaller (github.com/fcaronte/KingInstaller), "Google installer" method, no root, no PC; or
- KingInstaller Shizuku method, or AAEnabler (github.com/malebuffy/AAEnabler).
Then keep AA developer "Unknown sources" on, force-stop Android Auto, reconnect.
Do not update the app with the normal installer afterwards; that wipes the Play install record.

## Song recognition mic (v2.9)
- The hub's /recognize/ tile («מה מתנגן?») records ~10 s from the phone microphone and sends it to the hub's `/api/recognize` (AudD).
- Bridge (`MicClip.kt`): `AACar.micAccess()` -> `{"mic","asked","ver","sdk"}`; `AACar.requestMicAccess()` (brings up the phone screen + Android's
  RECORD_AUDIO dialog; after a permanent refusal opens the app's settings page); `AACar.recordClip(seconds)` (3..20) records mono 16 kHz PCM16
  with `AudioRecord` (UNPROCESSED source when supported, else MIC) and pushes `window.__aaMicClip(r)` + a `micclip` event,
  `r = {ok, wav(base64 WAV), sampleRate, seconds, peak}` or `{ok:false, error:'permission'|'busy'|'silent'|'cancelled'|'fail'}`;
  `window.__aaMicLevel({level})` + `miclevel` event about every 90 ms for the listening animation; `AACar.cancelClip()`.
- With the app only on the car screen, the microphone foreground service (`MediaSupport.CaptureService`) is started for the clip and stopped after it.
- The WebView's own `getUserMedia` also works for the hub (already granted via `onPermissionRequest` when RECORD_AUDIO is held).

## Camera videos + navigation (v2.11)
- Samsung camera videos (HEVC/H.265, often 10-bit HDR10+, 4K/8K, 60 fps) do not always play in the WebView's `<video>`
  (the platform decodes them for the thumbnail, but Chromium's decoder path is narrower). Fallback in `VideoXcode`:
  Media3 Transformer converts that one video to an SDR H.264 MP4 (short side <= 720, AAC) in the app cache
  (`cacheDir/xcode`, newest 4 kept) and `MediaLibrary` serves it at `.../m/<token>/x/v/<id>` with the same Range support.
- Bridge (trusted hub pages only): `videoInfo(id)` (codec, size, HDR flag, `platformDecoder`), `prepareVideo(id)`,
  `prepareStatus(id)` -> `{state:none|running|done|error,pct,src,error}`, `cancelPrepare()`. The /media/ page starts it only
  after a decode error, audio-without-picture, or when `platformDecoder` is false; the choice is remembered per video.
- The hub /media/ page also got a back button on the player, a collapsed mini-bar mode (video keeps playing as audio),
  and history entries so the phone's Back key goes player -> folder -> all folders -> leaves the tile.

## v2.12 (versionCode 23) — סרטוני מצלמה (HEVC/HDR) + אבחון
- זיהוי מראש: לפני ניגון נקרא `AACar.videoInfo(id)`; סרטון HEVC / HDR / 10-bit / מעל 1080p הולך ישר לנתיב אמין.
- נתיב ראשי לסרטונים "קשים": **ExoPlayer מקורי** (`NativeVideo.kt`) עם מפענח החומרה של הטלפון, מצויר ב-TextureView מעל מסגרת הנגן בדף (`nvOpen/nvCmd/nvRect/nvState`).
- נתיב גיבוי: המרה ב-Media3 Transformer ל-H.264 ‏480p, שרשרת HDR: tone-map GL → tone-map MediaCodec → force-SDR, בדיקת הקובץ (חייב רצועת H.264), התקדמות אמיתית, קוד שגיאה מדויק.
- ללא לולאות טעינה: watchdog (נייטיב 9 ש׳, דף 6 ש׳, 0×0 = כישלון מיידי) → מעבר לנתיב הבא; native → xcode → web.
- אבחון: כפתור «ℹ️ אבחון» בנגן (codec, רזולוציה, HDR, bitDepth, נתיב, מצב, המרה, גרסה, 30 שורות לוג), נפתח אוטומטית בכישלון. לוג נייטיב: `cacheDir/media-diag.log`, `AACar.diagLines(n)`.

## v2.13 (versionCode 24) — שמע בנגן הטבעי, מסך מלא, ממשק נקי
- תיקון: סרטוני מצלמה (HEVC) בנגן ה-ExoPlayer התנגנו בלי שמע. הסיבות שטופלו: (1) מדיניות ה-handoff של v2.10 חשבה ש-Chromium לקח את פוקוס השמע (כי יש `<video>` בדף) ועזבה אותו, ואז בחלק ממכשירי סמסונג התמונה נשארה בלי קול; עכשיו במצב native שומרים/מחזירים את הפוקוס. (2) tunneling ו-audio offload כובו (ידועים כגורמים לתמונה בלי שמע בסמסונג). (3) רצועת השמע נשמרת פעילה, הווליום 1, ופענוח/שגיאות שמע נרשמים באבחון.
- PhoneMedia: `nativeHold`, `focusJson()` (held/handedOff/ducked/native).
- NativeVideo: העברת נגיעות מה-TextureView ל-WebView (כדי שמסך מלא ולחיצות בדף יעבדו), סיבוב לפי `nvRect` למסך מלא.
- האבחון והחזרה הגדולה הוסרו מהממשק (לחיצה ארוכה על הכותרת / נפתח בכישלון). כפתור קטן «⬇ לרשימה», מסך מלא ⛶ / הקשה כפולה, Back יוצא קודם ממסך מלא. נעילת המהירות בנסיעה נשמרת.

## v2.14 – «🪞 שיקוף מסך» (screen mirroring, view only)
- Hub tile `/mirror/`. `MediaProjection` → `VirtualDisplay` (AUTO_MIRROR) renders straight into the `SurfaceTexture` of a `TextureView` overlaid on the tile's frame inside the car Presentation (same overlay technique as `NativeVideo`; GPU only, no ImageReader/JPEG/HTTP). Frames are produced only when the phone screen changes (up to the phone refresh rate). Capture size: long side ≤ 1280 px, letterboxed (`MirrorMath`, unit-tested).
- Consent: `ScreenMirror$ProjectionActivity` (translucent, own task) shows Android's dialog on the phone each session (S24: whole screen or one app); a notification «שיקוף מסך לרכב» is posted too in case Android blocks the background start. Then `ScreenMirror$MirrorService` starts in the foreground with type `mediaProjection` (`FOREGROUND_SERVICE_MEDIA_PROJECTION`, required on Android 14+) **before** `getMediaProjection`; the callback is registered before `createVirtualDisplay` (once per token; rotation → `resize()`, single-app content size → `onCapturedContentResize`).
- Pause (speed lock, overlay hidden, page hidden): `VirtualDisplay.setSurface(null)` → no rendering. Stop: page `smStop`, notification «עצור שיקוף», system stop-sharing / revocation (`onStop`), WebView detach, or no page heartbeat (`smState`) for 12 s. Everything is released.
- Bridge: `smStart()`, `smStop()`, `smPause(bool)`, `smRect(x,y,w,h,clipTop,clipBottom,dpr,visible)`, `smState()` → `{st: idle|asking|starting|live|paused|stopped|denied|error, why, w, h, paused, shown, hidden, inCar, frames, ver, sdk}`.
- Limits: protected (FLAG_SECURE) apps show black; the phone screen must stay on/unlocked; no touch control from the car; no audio.

## 2.15 – offline mode
The WebView still loads `https://biobeat-car-hub.vercel.app` (same origin: localStorage, cookies, AACar bridges, trust checks are unchanged), but every static request of that host goes through `HubCache` (`shouldInterceptRequest`):

* **online** – served from the app's disk cache while it matches the server's `/offline-manifest.json` (sha1 per file), otherwise from the network (and stored). The manifest is re-checked on navigations (≤ once a minute), at start and when the network returns; after a version change every file in it is downloaded in the background, so after one online launch all pages/tiles/games are cached.
* **offline** – disk cache, then the full copy bundled in the APK (`app/src/main/assets/hub`, so even a first launch without internet works).
* `/api/*` is never intercepted (it needs internet; YouTube, weather, song recognition show Hebrew "אין חיבור לאינטרנט" messages and recover by themselves). Other sites get a Hebrew offline page with auto-retry.
* The cache is wiped when the app's versionCode changes (the new bundled copy is the baseline).
* Pure logic (`HubRules`, `HubCore`) is JVM-unit-tested (`HubCoreTest`); `HubCache` is the thin Android wrapper. `AACar.offlineState()` returns cache status (diagnostics).

Refreshing the bundled copy before a release: `tools/sync-hub.sh /path/to/biobeat-car-hub` (runs the hub's `tools/gen-offline-manifest.py`, then copies the files it lists).

## 2.16 – Car Hub rebrand
The visible app name is **Car Hub** (launcher, Android Auto, notifications, notification-listener label, hub header). The City Pulse tile was removed from the home menu. New adaptive icon (steering wheel + 2×2 tiles) in `res/mipmap-*` and `drawable/ic_launcher_{foreground,background,monochrome}`; notification small icon is `ic_stat_carhub`. Package name and signing cert are unchanged, so this installs over the previous app. The hub URL stays `https://biobeat-car-hub.vercel.app`.

## 2.17 – bundled hub matches live site
The APK backup copy of the hub (`app/src/main/assets/hub`) is synced to the live site after the police siren tile and floating buttons were removed (`offline-manifest.json` v=`9ee5f6db52398757`, 61 files). Package name and signing cert are unchanged, so this installs over 2.16. No native behaviour change.

## 2.18 – new hub address
The app now loads `https://car-hub-il.vercel.app`. The previous address `https://biobeat-car-hub.vercel.app` stays live and is still a trusted origin (bridges, cache intercept, geolocation, media). Because cookies and localStorage are per origin, YouTube sign-in and saved settings reset once after this update. Package name and signing cert are unchanged.

## 2.28 – «🔄 אופקי / אנכי» (removed in 2.29)
2.27/2.28 had a mirror button that tried to turn the phone (system settings, then an invisible overlay window, then a car-side 90° picture rotation). It was unreliable, so **2.29 removes it completely** – see below.

## 2.29 – better Hebrew read-aloud (free, no new engine)
* **Engine** (`Speech`): `TextToSpeech(app, listener, "com.google.android.tts")` when Google's speech services are installed (`<queries><package …/>` in the manifest); if its init fails or it has no Hebrew data, it falls back to the phone's default engine. `voicesJson()` reports the engine really in use (`engine`, `google`, `googleInstalled`).
* **Voice**: no saved choice → `TtsVoicePlan.best` = highest `Voice.quality` among installed he/iw voices, offline (local) before network-only, tie → name. The saved choice from «🔊 קול הקראה» still wins (`TtsVoicePlan.choose`). `hq` = an installed offline Hebrew voice with quality ≥ 400.
* **Text** (`HebrewSpeech.normalize`, JVM-tested, applied in `Speech.speak` for every caller): integers to 999,999,999 as Hebrew words (feminine by default, masculine before masculine units), decimals, times (14:30 → «ארבע עשרה וחצי»), %, ₪, ק"מ, קמ"ש, ס"מ, ק"ג, מטר, דקות…, ranges, dates, leading-zero/long numbers digit by digit, and a few abbreviations (רח', שד', ד"ר, מס', ת"א, וכו', ע"י). Niqqud/taamim stripping in `common/speech.js` is unchanged.
* **Bridge**: `ttsOpenSettings()` (`com.android.settings.TTS_SETTINGS`, falls back to accessibility/general settings) and `ttsInstallData()` (`TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA` limited to the Google package, falls back to the TTS settings); both trusted-origin only. The settings page shows the engine and a hint with buttons when the engine is not Google's or no good offline Hebrew voice is installed.

### 2.29 – mirror: orientation button removed
* Removed: the «🔄 אופקי / אנכי» buttons (`#landBtn`, `#landFab`) and their page code, the `smLandscape` / `smRotationSettings` bridge calls, `RotationLock`, `RotationPlan`, `MirrorRotation`, the car-side 90° picture rotation with its inverse touch mapping, the `land*` fields of `smState`, the permission prompts and the **`SYSTEM_ALERT_WINDOW`** + **`WRITE_SETTINGS`** permissions (rotation was their only use). The app no longer writes `ACCELEROMETER_ROTATION` / `USER_ROTATION` anywhere (nor restores them).
* Kept: when the user turns the phone by hand the mirror follows – `DisplayListener` / `onCapturedContentResize` → `VirtualDisplay.resize`, texture re-layout, touches mapped with the new size (`MirrorHandRotationTest`, `MirrorControlMathTest`).
* If an older build (2.27/2.28) was killed while «אופקי» was on, the phone may stay rotation-locked: turn auto-rotate back on in the quick settings (no automatic restore any more).

## 2.33 – «🅿️ תזכורת חנייה»
New tile `/parking/` and native `Parking` (pure logic in `ParkingCore`, JVM-tested in `ParkingCoreTest`; log tag `Parking`).
* **Manual:** «חניתי» saves the current GPS fix, time, floor (0, ‎-1…‎-4, ‎+1 or «אחר»: number stepper / free text), a note and an optional camera photo (`<input capture>` → `ACTION_IMAGE_CAPTURE` into a FileProvider, no CAMERA permission). The tile shows floor, lot, note, time ago, photo, «נווט» (Google Maps walking on the phone, the navigation app on the car screen) and «נמצא / מחק». «שמור את המקום הזה כחניון שלי» + list of saved lots (rename / delete).
* **Automatic:** `androidx.car.app.connection.CarConnection` (observed from `Parking.init`, started by `WebCarAppService.onCreate`, the WebView bridge and `PhoneActivity`) plus the car screen lifecycle as a fallback feed `carStarted` / `carEnded` (de-duplicated; a reconnect within 8 s is ignored). While connected, fixes from the Geo pipeline (car GPS / phone GPS) and the distance-timer service go into a 10-minute buffer; at disconnect `ParkingCore.bestFix` takes the latest fix with accuracy ≤ 35 m in the last 5 minutes (else the most accurate one; else Geo.last / last known ≤ 10 min). Then a high-priority notification «באיזו קומה חנית?» with two floor buttons (the lot's last floor first) and «אחר…» (opens `/parking/?pick=1`). After a floor button at a place that is not a saved lot, a 2-minute confirmation offers «שמור כחניון שלי».
* **Settings** (`/settings/`, card «תזכורת חנייה»): כבוי / לשאול בכל חניה / **רק בחניונים שלי** (default: ask only within 80 m of a saved lot, otherwise nothing). The manual tile works in every mode.
* When Android Auto connects again the saved spot and its notification are cleared. No persistent notification and no geofence.
* Storage: SharedPreferences `parking` + `filesDir/parking/spot.jpg`, on the device only. State is pushed to every WebView as `window.__aaPk(state)`.
* Limitation: the automatic save needs the app process alive at disconnect (normally true when Car Hub was open on the car screen during the drive); without recent fixes it falls back to the last known location.


## 2.50 – optional anonymous usage statistics (Mixpanel)
Mixpanel project "Car Hub" (EU, `https://api-eu.mixpanel.com`) is configured in `AnalyticsCore` and bundled from the hub's `common/analytics-config.js`. Opt-in only: nothing is sent to Mixpanel before the user agrees; on the car screen the notice appears only while parked. Can be turned off in Settings.

## 2.51 – voice search + screen-mirror diagnostics
Voice search (Android SpeechRecognizer, he-IL then en-US) via AACar.voiceStatus/voiceStart/voiceStop/voiceCancel; events through window.__aaVoice / 'aavoice'. Mirror: consent/service hardening, whole-screen consent on Android 14+, half-resolution retry, step-specific errors, AACar.smDiag().
