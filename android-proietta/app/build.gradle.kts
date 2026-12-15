plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "it.fiveahub.proietta"
    compileSdk = 35

    defaultConfig {
        applicationId = "it.fiveahub.proietta"
        minSdk = 23
        targetSdk = 34
        versionCode = 5
        versionName = "1.4"
    }

    // Firma fissa (facoltativa) per l'APK distribuito da 5ahub.it: con i Secrets PROIETTA_KEYSTORE_B64,
    // PROIETTA_KEYSTORE_PASSWORD e PROIETTA_KEY_ALIAS ogni nuova versione si installa sopra la precedente.
    // Senza, si usa la chiave di debug del runner (cambia a ogni build: per aggiornare va disinstallata l'app).
    val ksFile = System.getenv("PROIETTA_KEYSTORE_FILE")?.let { file(it) }?.takeIf { it.exists() }
    if (ksFile != null) {
        signingConfigs {
            getByName("debug") {
                storeFile = ksFile
                storePassword = System.getenv("PROIETTA_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("PROIETTA_KEY_ALIAS") ?: "proietta"
                keyPassword = System.getenv("PROIETTA_KEYSTORE_PASSWORD")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("io.github.webrtc-sdk:android:150.7871.10")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
}
