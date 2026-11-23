# Android Auto WebView (sideload only)

Shows one website, the BioBeat Car Hub (https://biobeat-car-hub.vercel.app, source in shaymark/biobeat-car-hub), fullscreen on Android Auto and on the phone.
To change the URL, edit `START_URL` in `app/build.gradle.kts` and rebuild.

## How it works
- `WebCarAppService` is a Car App Library service in the NAVIGATION category (the only category that gets a drawable surface).
- `WebScreen` returns a `NavigationTemplate`. It has Home (back to the hub) and Reload buttons, because the template requires an action strip, and a PAN map button, because the host only forwards drag gestures when PAN is present.
- `CarWebRenderer` (SurfaceCallback): car Surface -> private `VirtualDisplay` -> `Presentation` -> `WebView`.
  `onClick`/`onScroll`/`onFling`/`onScale` are turned into synthetic MotionEvents, fling and zoom.
- `PhoneActivity`: phone launcher, same URL, immersive fullscreen.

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
4. Android Auto settings > Customize launcher > make sure "BioBeat Pulse" is checked.
5. Reconnect to the car.
