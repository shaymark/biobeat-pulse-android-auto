plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.shaymark.aawebview"
    compileSdk = 35
    buildToolsVersion = "36.0.0"

    defaultConfig {
        applicationId = "com.shaymark.aawebview"
        minSdk = 26
        targetSdk = 35
        versionCode = 65
        versionName = "2.54"
        // The single website this app shows. Change here and rebuild.
        buildConfigField("String", "START_URL", "\"https://car-hub-il.vercel.app\"")
        // 2.54 test builds: -PbundledHub serves the hub pages bundled in the APK even when online, so undeployed
        // web changes can be tested. Off by default: release builds load the production site as before.
        buildConfigField("boolean", "BUNDLED_HUB", (project.findProperty("bundledHub") != null).toString())
    }

    buildFeatures { buildConfig = true }

    buildTypes {
        release {
            isMinifyEnabled = false
            isShrinkResources = false
            // Sideload only: sign with the standard debug key.
            signingConfig = signingConfigs.getByName("debug")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.car.app:app:1.4.0")
    // Android Auto (projected) host support, as used by working sideloaded nav apps
    implementation("androidx.car.app:app-projected:1.4.0")
    implementation("androidx.core:core-ktx:1.13.1")
    // Camera-video fallback (HEVC/HDR -> H.264) transcode
    implementation("androidx.media3:media3-transformer:1.5.1")
    implementation("androidx.media3:media3-effect:1.5.1")
    implementation("androidx.media3:media3-common:1.5.1")
    // Native player for camera videos (hardware HEVC/HDR decode)
    implementation("androidx.media3:media3-exoplayer:1.5.1")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
