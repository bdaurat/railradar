plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Signature : toujours la même clé (signing/railradar.p12, publique, propre à cette app de loisir),
// pour que chaque nouvelle version s'installe par-dessus l'ancienne sans perdre les réglages.
// Une autre clé peut être fournie via RR_KEYSTORE / RR_KEYSTORE_PASSWORD.
val keystoreFile = (System.getenv("RR_KEYSTORE") ?: rootProject.file("signing/railradar.p12").path).let { file(it) }.takeIf { it.exists() }

android {
    namespace = "io.github.bdaurat.railradar"
    compileSdk = 35

    defaultConfig {
        applicationId = "io.github.bdaurat.railradar"
        minSdk = 26
        targetSdk = 34
        versionCode = 2
        versionName = "1.1"
    }

    signingConfigs {
        if (keystoreFile != null) create("release") {
            storeFile = keystoreFile
            storePassword = System.getenv("RR_KEYSTORE_PASSWORD") ?: "railradar-android"
            keyAlias = "railradar"
            keyPassword = System.getenv("RR_KEYSTORE_PASSWORD") ?: "railradar-android"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = if (keystoreFile != null) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.work:work-runtime:2.9.1")
}
