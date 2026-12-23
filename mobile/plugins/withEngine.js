const fs = require("fs");
const path = require("path");
const {
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withGradleProperties,
  withMainActivity,
  withMainApplication,
  AndroidConfig,
} = require("expo/config-plugins");

// Applies what the engine needs to the Android project that `expo prebuild`
// generates and that is not committed: the Kotlin sources and resources, the
// package registration, the manifest entries, uncompressed packaging for the
// engine binary, and the signing keys.

const PACKAGE = "arrowloop.halleluja.design";

/**
 * The engine's filename. Android 10 and later only execute files from the
 * native library directory, which only takes files named like a library.
 */
const ENGINE = "libarrowloop.so";

/** Copies the native sources, resources and engine binary into the generated project. */
function withNativeSources(config) {
  return withDangerousMod(config, [
    "android",
    (cfg) => {
      const root = cfg.modRequest.platformProjectRoot;
      const from = path.join(cfg.modRequest.projectRoot, "native");

      const java = path.join(root, "app", "src", "main", "java", ...PACKAGE.split("."));
      fs.mkdirSync(java, { recursive: true });
      const src = path.join(from, "java", ...PACKAGE.split("."));
      for (const file of fs.readdirSync(src)) {
        fs.copyFileSync(path.join(src, file), path.join(java, file));
      }

      // The notification icon and strings EngineService uses.
      const res = path.join(root, "app", "src", "main", "res");
      copyTree(path.join(from, "res"), res);

      // F-Droid scans the tree after prebuild and rejects any binary it finds,
      // so its recipe compiles the engine afterwards and puts it into android/
      // itself.
      if (process.env.ARROWLOOP_ENGINE_AFTER_PREBUILD) {
        return cfg;
      }

      // The engine binary is gitignored and comes from `go build` or a CI
      // artefact. Gradle packages an empty jniLibs without complaint, so a
      // missing engine has to fail here.
      const engines = path.join(from, "jniLibs");
      const abis = fs.existsSync(engines)
        ? fs
            .readdirSync(engines, { withFileTypes: true })
            .filter((e) => e.isDirectory() && fs.existsSync(path.join(engines, e.name, ENGINE)))
            .map((e) => e.name)
        : [];
      if (abis.length === 0) {
        throw new Error(
          `withEngine: no ${ENGINE} under mobile/native/jniLibs, so the APK would hang on its start screen without an engine. Build one into mobile/native/jniLibs/<abi>/${ENGINE}, or take the one from a Mobile CI run.`,
        );
      }
      // A stale binary loads fine and silently lacks the latest Go changes, so
      // it is compared against the newest .go file anywhere in the repository.
      const built = newestGo(path.join(root, "..", ".."));
      for (const abi of abis) {
        const source = path.join(engines, abi, ENGINE);
        if (built && fs.statSync(source).mtimeMs < built.at) {
          throw new Error(
            `withEngine: mobile/native/jniLibs/${abi}/${ENGINE} is older than ${built.file}. ` +
              `The APK would run an engine from before that change. Rebuild it with\n` +
              `  CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -trimpath -ldflags="-s -w" -o mobile/native/jniLibs/${abi}/${ENGINE} ./cmd/arrowloop\n` +
              `(GOARCH=arm GOARM=7 for armeabi-v7a, GOARCH=amd64 for x86_64), or take the one from a Mobile CI run.`,
          );
        }
        const target = path.join(root, "app", "src", "main", "jniLibs", abi);
        fs.mkdirSync(target, { recursive: true });
        fs.copyFileSync(source, path.join(target, ENGINE));
      }
      return cfg;
    },
  ]);
}

/**
 * Returns the most recently changed .go file under root, skipping trees a build
 * never reads. An unreadable tree yields null rather than failing the build.
 */
function newestGo(root) {
  const skip = new Set(["node_modules", "android", "vendor", ".git", "dist", "build"]);
  let best = null;
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") || skip.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name.endsWith(".go")) {
        const at = fs.statSync(full).mtimeMs;
        if (!best || at > best.at) best = { at, file: path.relative(root, full) };
      }
    }
  };
  walk(root);
  return best;
}

function copyTree(from, to) {
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory()) {
      fs.mkdirSync(target, { recursive: true });
      copyTree(source, target);
    } else {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(source, target);
    }
  }
}

/** Registers EnginePackage, without which the module is undefined at runtime. */
function withPackageRegistered(config) {
  return withMainApplication(config, (cfg) => {
    const marker = "add(EnginePackage())";
    if (cfg.modResults.contents.includes(marker)) return cfg;
    // Packages that cannot be autolinked go in the template's
    // `PackageList(this).packages.apply { }` lambda.
    cfg.modResults.contents = cfg.modResults.contents.replace(
      /(PackageList\(this\)\.packages\.apply\s*\{)/,
      `$1\n          ${marker}`,
    );
    if (!cfg.modResults.contents.includes(marker)) {
      throw new Error(
        "withEngine: could not find the package list in MainApplication; the Expo template changed shape, and without it NativeModules.ArrowLoopEngine is undefined at runtime",
      );
    }
    return cfg;
  });
}

/** Gives the app the HTTP client from EngineHttp, before anything builds one. */
function withEngineHttp(config) {
  return withMainApplication(config, (cfg) => {
    const marker = "setOkHttpClientFactory(EngineHttp)";
    if (cfg.modResults.contents.includes(marker)) return cfg;
    cfg.modResults.contents = cfg.modResults.contents.replace(
      /(override fun onCreate\(\)\s*\{\s*super\.onCreate\(\))/,
      `$1\n    com.facebook.react.modules.network.OkHttpClientProvider.${marker}`,
    );
    if (!cfg.modResults.contents.includes(marker)) {
      throw new Error(
        "withEngine: could not find onCreate in MainApplication; the Expo template changed shape, and without the client the app runs five requests to the engine at a time",
      );
    }
    return cfg;
  });
}

/**
 * Lets a tablet turn with the device and keeps a phone upright. The manifest
 * cannot say this, since its orientation applies to every screen size.
 */
function addRotation(contents) {
  const marker = "followRotationOnTablets(";
  if (contents.includes(marker)) return contents;
  const out = contents
    .replace(/(\nimport android\.os\.Bundle\n)/, "$1import android.content.res.Configuration\n")
    .replace(/(\n(\s*)super\.onCreate\(null\))/, "\n$2followRotationOnTablets(resources.configuration)$1")
    .replace(
      /(class MainActivity : ReactActivity\(\) \{\n)/,
      `$1  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    followRotationOnTablets(newConfig)
  }

`,
    );
  if ((out.match(/followRotationOnTablets\(/g) ?? []).length !== 2 || !out.includes("res.Configuration")) {
    throw new Error(
      "withEngine: could not find onCreate in MainActivity; the Expo template changed shape, and without it a tablet stays upright and a phone turns",
    );
  }
  return out;
}

function withRotation(config) {
  return withMainActivity(config, (cfg) => {
    cfg.modResults.contents = addRotation(cfg.modResults.contents);
    return cfg;
  });
}

/**
 * Adds the services, the boot receiver and Shizuku's provider, file access
 * for Android 10 and earlier, and allows cleartext to loopback only.
 */
function withEngineManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);

    app.service = app.service ?? [];
    if (!app.service.some((s) => s.$["android:name"] === ".EngineService")) {
      app.service.push({
        $: {
          "android:name": ".EngineService",
          "android:exported": "false",
          // dataSync is capped at six hours a day since Android 14.
          "android:foregroundServiceType": "dataSync",
        },
      });
    }

    // Without BIND_JOB_SERVICE, JobScheduler.schedule fails silently and the
    // phone never syncs on its own.
    if (!app.service.some((s) => s.$["android:name"] === ".SyncJobService")) {
      app.service.push({
        $: {
          "android:name": ".SyncJobService",
          "android:exported": "false",
          "android:permission": "android.permission.BIND_JOB_SERVICE",
        },
      });
    }

    app.receiver = app.receiver ?? [];
    if (!app.receiver.some((r) => r.$["android:name"] === ".BootReceiver")) {
      app.receiver.push({
        $: { "android:name": ".BootReceiver", "android:exported": "true", "android:enabled": "true" },
        "intent-filter": [{ action: [{ $: { "android:name": "android.intent.action.BOOT_COMPLETED" } }] }],
      });
    }

    addStartJob(app);
    addRemote(app);
    addUnlock(app);
    addOptionalHardware(cfg.modResults.manifest);
    AndroidConfig.Manifest.ensureToolsAvailable(cfg.modResults);
    addLegacyStorage(cfg.modResults.manifest);

    // Shizuku hands the app its binder through this provider. The permission
    // is one the shell holds and apps do not, so only Shizuku can call it.
    app.provider = app.provider ?? [];
    if (!app.provider.some((p) => p.$["android:name"] === "rikka.shizuku.ShizukuProvider")) {
      app.provider.push({
        $: {
          "android:name": "rikka.shizuku.ShizukuProvider",
          "android:authorities": "${applicationId}.shizuku",
          "android:multiprocess": "false",
          "android:enabled": "true",
          "android:exported": "true",
          "android:permission": "android.permission.INTERACT_ACROSS_USERS_FULL",
        },
      });
    }

    addShizukuQueries(cfg.modResults.manifest);

    // expo-build-properties sets usesCleartextTraffic, which would allow plain
    // HTTP to any server; the network security config narrows it to loopback.
    app.$["android:networkSecurityConfig"] = "@xml/network_security_config";
    return cfg;
  });
}

/**
 * Adds the Locale plug-in that Tasker, MacroDroid and their kind list as an
 * action: StartJobActivity picks the job, StartJobReceiver starts it. A host
 * ignores a plug-in unless both are exported, and holds no permission the
 * receiver could ask for, so StartJob.kt checks every bundle instead.
 */
function addStartJob(app) {
  app.activity = app.activity ?? [];
  if (!app.activity.some((a) => a.$["android:name"] === ".StartJobActivity")) {
    app.activity.push({
      $: {
        "android:name": ".StartJobActivity",
        "android:exported": "true",
        // The name and icon the host shows in its list of plug-ins.
        "android:label": "@string/app_name",
        "android:icon": "@mipmap/ic_launcher",
        "android:theme": "@android:style/Theme.DeviceDefault.NoActionBar",
        "android:excludeFromRecents": "true",
      },
      "intent-filter": [{ action: [{ $: { "android:name": "com.twofortyfouram.locale.intent.action.EDIT_SETTING" } }] }],
    });
  }
  app.receiver = app.receiver ?? [];
  if (!app.receiver.some((r) => r.$["android:name"] === ".StartJobReceiver")) {
    app.receiver.push({
      $: { "android:name": ".StartJobReceiver", "android:exported": "true", "android:enabled": "true" },
      "intent-filter": [{ action: [{ $: { "android:name": "com.twofortyfouram.locale.intent.action.FIRE_SETTING" } }] }],
    });
  }
  return app;
}

/**
 * Adds the window on another paired instance. Only the app opens it, and it
 * keeps its web view through a turn of the screen, so the page stays where it
 * was.
 */
function addRemote(app) {
  app.activity = app.activity ?? [];
  if (!app.activity.some((a) => a.$["android:name"] === ".RemoteActivity")) {
    app.activity.push({
      $: {
        "android:name": ".RemoteActivity",
        "android:exported": "false",
        "android:theme": "@android:style/Theme.DeviceDefault.NoActionBar",
        "android:configChanges": "orientation|screenSize|screenLayout|smallestScreenSize|keyboard|keyboardHidden|uiMode",
        "android:windowSoftInputMode": "adjustResize",
      },
    });
  }
  return app;
}

/**
 * Adds the window that has another app unlock a shared folder, which draws
 * nothing of its own. Opened from its notification it starts a task of its
 * own, so the unlock does not bring the app's screens along.
 */
function addUnlock(app) {
  app.activity = app.activity ?? [];
  if (!app.activity.some((a) => a.$["android:name"] === ".UnlockActivity")) {
    app.activity.push({
      $: {
        "android:name": ".UnlockActivity",
        "android:exported": "false",
        "android:theme": "@android:style/Theme.Translucent.NoTitleBar",
        "android:taskAffinity": "",
        "android:excludeFromRecents": "true",
        "android:configChanges": "orientation|screenSize|screenLayout|smallestScreenSize|keyboard|keyboardHidden|uiMode",
      },
    });
  }
  return app;
}

/**
 * The location and Wi-Fi permissions make Play require the hardware behind
 * them and hide the app from devices without it. The location only serves to
 * read the Wi-Fi's name, and the app syncs over mobile data as well.
 */
const OPTIONAL_HARDWARE = [
  "android.hardware.location",
  "android.hardware.location.gps",
  "android.hardware.location.network",
  "android.hardware.wifi",
];

function addOptionalHardware(manifest) {
  manifest["uses-feature"] = manifest["uses-feature"] ?? [];
  for (const name of OPTIONAL_HARDWARE) {
    const declared = manifest["uses-feature"].find((f) => f.$["android:name"] === name);
    if (declared) {
      declared.$["android:required"] = "false";
    } else {
      manifest["uses-feature"].push({ $: { "android:name": name, "android:required": "false" } });
    }
  }
  return manifest;
}

/** The package names of Shizuku and its forks, as in ShizukuEditions.kt. */
const SHIZUKU_PACKAGES = ["moe.shizuku.privileged.api", "com.hamondev.shevery", "af.shizuku.plus.api"];

/**
 * Names the Shizuku apps, since Android 11 and later hide every other app and
 * the app has to tell one that is stopped from one that is missing.
 */
function addShizukuQueries(manifest) {
  manifest.queries = manifest.queries ?? [{}];
  const queries = manifest.queries[0];
  queries.package = queries.package ?? [];
  for (const name of SHIZUKU_PACKAGES) {
    if (!queries.package.some((p) => p.$["android:name"] === name)) queries.package.push({ $: { "android:name": name } });
  }
  return manifest;
}

const STORAGE_PERMISSIONS = ["android.permission.READ_EXTERNAL_STORAGE", "android.permission.WRITE_EXTERNAL_STORAGE"];

/**
 * Lets Android 10 and earlier grant file access, which there is the storage
 * permission. Android 10 also has to give the app the legacy view of the
 * storage, and still does for an app that targets a later Android. Expo's
 * template and expo-file-system declare the permission up to Android 12, where
 * this app has all-files access instead, so tools:replace ends it at 10.
 */
function addLegacyStorage(manifest) {
  manifest["uses-permission"] = manifest["uses-permission"] ?? [];
  for (const name of STORAGE_PERMISSIONS) {
    let declared = manifest["uses-permission"].find((p) => p.$["android:name"] === name);
    if (!declared) {
      declared = { $: { "android:name": name } };
      manifest["uses-permission"].push(declared);
    }
    declared.$["android:maxSdkVersion"] = "29";
    declared.$["tools:replace"] = "android:maxSdkVersion";
  }
  manifest.application[0].$["android:requestLegacyExternalStorage"] = "true";
  return manifest;
}

function withNetworkConfig(config) {
  return withDangerousMod(config, [
    "android",
    (cfg) => {
      const dir = path.join(cfg.modRequest.platformProjectRoot, "app", "src", "main", "res", "xml");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, "network_security_config.xml"),
        `<?xml version="1.0" encoding="utf-8"?>
<!-- Generated by plugins/withEngine.js; android/ is regenerated, so do not edit.
     Plain HTTP is allowed only to the engine on loopback. The authorities
     installed in Android's settings are trusted as the engine trusts them,
     for a self-hosted server with a certificate of its own. -->
<network-security-config>
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">127.0.0.1</domain>
        <domain includeSubdomains="false">localhost</domain>
    </domain-config>
    <base-config cleartextTrafficPermitted="false">
        <trust-anchors>
            <certificates src="system" />
            <certificates src="user" />
        </trust-anchors>
    </base-config>
</network-security-config>
`,
        "utf8",
      );
      return cfg;
    },
  ]);
}

/**
 * Keeps the dependency metadata block out of the APK. F-Droid ships the APK
 * we sign and refuses one that carries the block, which only Google can
 * read; the bundle for Play keeps it.
 */
function leaveOutDependencyInfo(gradle) {
  const marker = "// arrowloop: no dependency metadata in the APK";
  if (gradle.includes(marker)) return gradle;
  return `${gradle}
${marker}
android {
    dependenciesInfo {
        includeInApk = false
    }
}
`;
}

/**
 * Adds build-time checks, ABI splits and the signing keys to the app's
 * build.gradle. The debug key is the repository's mobile/debug.keystore, so
 * every build carries the same key and installs over the previous one.
 */
function withEngineGradle(config) {
  return withAppBuildGradle(config, (cfg) => {
    let gradle = cfg.modResults.contents;

    // The native sources are copied again whenever Gradle configures, so a
    // build without a fresh prebuild cannot compile a stale copy. Copying at
    // configuration time rather than in a task avoids the undeclared-output
    // errors Gradle 9 raises for tasks writing into src/main/res. The block is
    // replaced on every pass so existing trees pick up changes to it.
    const SYNC = "// arrowloop: the native sources cannot go stale";
    const SYNC_END = "// arrowloop: end of the native-sources block";
    {
      const from = gradle.indexOf(SYNC);
      const to = gradle.indexOf(SYNC_END);
      if (from !== -1 && to !== -1) {
        gradle = gradle.slice(0, from) + gradle.slice(to + SYNC_END.length);
      } else if (from !== -1) {
        // A block without an end marker runs to the end of the file.
        gradle = gradle.slice(0, from);
      }
      gradle += `
${SYNC}
// React Native's CMake step fails on JDKs past 21 over restricted-method
// warnings, and only minutes into the build, so the JVM Gradle runs on is
// checked while configuring. F-Droid's build server runs on 21.
if (JavaVersion.current() > JavaVersion.VERSION_21) {
    throw new GradleException(
        'mobile/ builds with a JDK 17 to 21, but Gradle runs on Java ' + JavaVersion.current() +
        ' from ' + System.getProperty('java.home') + '. React Native\\'s CMake step fails on newer JDKs. ' +
        'Point JAVA_HOME at a JDK 21 and run the build again.')
}

copy {
    from rootProject.file('../native/java')
    into file('src/main/java')
}
copy {
    from rootProject.file('../native/res')
    into file('src/main/res')
}
copy {
    from rootProject.file('../native/jniLibs')
    into file('src/main/jniLibs')
}
copy {
    from rootProject.file('../native/test')
    into file('src/test/java')
}

android {
    buildTypes {
        release {
            proguardFile rootProject.file('../native/proguard-rules.pro')
        }
    }
}

// Shizuku starts the Android/data server as the adb shell user; see AppData.kt.
dependencies {
    implementation 'dev.rikka.shizuku:api:13.1.5'
    implementation 'dev.rikka.shizuku:provider:13.1.5'
    testImplementation 'junit:junit:4.13.2'
}

// Fails on an engine older than the Go sources. The prebuild step checks the
// same, but a plain \`./gradlew assembleRelease\` skips prebuild.
tasks.matching { it.name ==~ /^(merge|package).*[Nn]ativeLibs\$/ || it.name ==~ /^package(Debug|Release)\$/ }.configureEach {
    doFirst {
        def repo = rootProject.file('../..')
        def newest = null
        repo.traverse(
            type: groovy.io.FileType.FILES,
            preDir: { d -> d.name in ['node_modules', 'android', 'vendor', 'dist', 'build'] || d.name.startsWith('.') ? groovy.io.FileVisitResult.SKIP_SUBTREE : groovy.io.FileVisitResult.CONTINUE }
        ) { f ->
            if (f.name.endsWith('.go') && (newest == null || f.lastModified() > newest.lastModified())) {
                newest = f
            }
        }
        if (newest != null) {
            // The source tree, since the copy in src/main/jniLibs carries the
            // time it was copied.
            fileTree(rootProject.file('../native/jniLibs')).matching { include '**/libarrowloop.so' }.each { so ->
                if (so.lastModified() < newest.lastModified()) {
                    throw new GradleException(
                        so.absolutePath + ' is older than ' + newest.absolutePath + '. ' +
                        'The APK would run an engine from before that change. Rebuild it with\\n' +
                        '  CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -trimpath -ldflags="-s -w" -o mobile/native/jniLibs/arm64-v8a/libarrowloop.so ./cmd/arrowloop\\n' +
                        '(GOARCH=arm GOARM=7 into armeabi-v7a, GOARCH=amd64 into x86_64), or take the one from a Mobile CI run.')
                }
            }
        }
    }
}

// Fails when there is no engine to package: the binary is gitignored, and
// Gradle packages an empty jniLibs without complaint.
tasks.matching { it.name ==~ /^(merge|package).*[Nn]ativeLibs\$/ || it.name ==~ /^package(Debug|Release)\$/ }.configureEach {
    doFirst {
        def dir = file('src/main/jniLibs')
        def found = dir.exists() ? fileTree(dir).matching { include '**/libarrowloop.so' }.files : []
        if (found.isEmpty()) {
            throw new GradleException(
                'no libarrowloop.so under mobile/native/jniLibs, so this build would produce an APK with no engine in it. ' +
                'Build one into mobile/native/jniLibs/<abi>/libarrowloop.so, or take the one from a Mobile CI run.')
        }
    }
}

// The bundle imports from ../../web/src (see metro.config.js), which the
// bundling task's up-to-date check would otherwise ignore.
tasks.matching { it.name ==~ /^createBundle.*JsAndAssets\$/ }.configureEach {
    inputs.dir(rootProject.file('../../web/src'))
        .withPathSensitivity(PathSensitivity.RELATIVE)
        .withPropertyName('arrowloopSharedSources')
}
${SYNC_END}
`;
    }

    // The engine port and the side-by-side switch from app.config.js. Kotlin
    // reads them from BuildConfig; the JavaScript side reads the same config
    // through expo-constants, which embeds it while Gradle runs, so Gradle
    // checks the variable still says what prebuild saw. Anchored on
    // applicationId, since the ABI block below adds a second defaultConfig.
    const SIDE = "// arrowloop: engine port and side-by-side build";
    const SIDE_END = "// arrowloop: end of the side-by-side block";
    {
      const from = gradle.indexOf(SIDE);
      const to = gradle.indexOf(SIDE_END);
      if (from !== -1 && to !== -1) {
        gradle = gradle.slice(0, gradle.lastIndexOf("\n", from)) + gradle.slice(to + SIDE_END.length);
      }
      const { sideBySide, enginePort } = cfg.extra ?? {};
      if (typeof sideBySide !== "boolean" || !Number.isInteger(enginePort)) {
        throw new Error("withEngine: app.config.js did not set extra.sideBySide and extra.enginePort");
      }
      const before = gradle;
      gradle = gradle.replace(
        /(\n(\s*)applicationId\s+['"][^'"\n]+['"])/,
        `$1
$2${SIDE}
$2buildConfigField "int", "ENGINE_PORT", "${enginePort}"
$2buildConfigField "boolean", "SIDE_BY_SIDE", "${sideBySide}"${sideBySide ? `\n$2applicationIdSuffix ".test"` : ""}
$2if ((System.getenv('ARROWLOOP_SIDE_BY_SIDE') == '1') != ${sideBySide}) {
$2    throw new GradleException('ARROWLOOP_SIDE_BY_SIDE differs from the expo prebuild that generated this project, which would leave the app and its engine on different ports. Set it as it was then, or run prebuild again.')
$2}
$2${SIDE_END}`,
      );
      if (gradle === before) {
        throw new Error("withEngine: could not find applicationId in the app's build.gradle");
      }
    }

    // One APK per architecture, inserted before `defaultConfig {`, which every
    // version of the template has.
    const SPLITS = "// arrowloop: one APK per architecture";
    if (!gradle.includes(SPLITS)) {
      gradle = gradle.replace(
        /(\n\s*defaultConfig\s*\{)/,
        `
    splits {
        abi {
            ${SPLITS}
            // A bundle is split by Play, and ABI splits and an ABI filter
            // cannot be set together.
            enable !project.hasProperty('arrowloopBundleAbis')
            reset()
            // arm64 for phones, 32-bit ARM for older ones, x86_64 for
            // emulators and Chromebooks. The engine is 79 MB per architecture,
            // so a universal APK is left out.
            include "arm64-v8a", "armeabi-v7a", "x86_64"
            universalApk false
        }
    }
    // The Play bundle takes only the architectures with an engine: React
    // Native's prebuilt libraries would otherwise bring 32-bit x86 along,
    // and Play would hand those devices an app that cannot sync.
    if (project.hasProperty('arrowloopBundleAbis')) {
        defaultConfig {
            ndk {
                abiFilters.addAll(project.property('arrowloopBundleAbis').tokenize(','))
            }
        }
    }
$1`,
      );
      if (!gradle.includes(SPLITS)) {
        throw new Error("withEngine: could not find defaultConfig to put the ABI splits before");
      }
    }

    // The repository's debug key rather than the Expo template's.
    const KEY = "arrowloop/mobile/debug.keystore";
    if (!gradle.includes(KEY)) {
      const before = gradle;
      gradle = gradle.replace(
        /storeFile file\('debug\.keystore'\)/,
        // Relative to android/app, which prebuild puts under mobile/.
        "storeFile file('../../debug.keystore') // " + KEY,
      );
      if (gradle === before) {
        throw new Error("withEngine: could not find the debug signing config to repoint");
      }
    }

    // Published APKs are signed with a release key from the environment, since
    // anybody could sign an update with the public debug key:
    //
    //   ARROWLOOP_ANDROID_KEYSTORE        path to the keystore
    //   ARROWLOOP_ANDROID_STORE_PASSWORD  its password
    //   ARROWLOOP_ANDROID_KEY_ALIAS       the key inside it
    //   ARROWLOOP_ANDROID_KEY_PASSWORD    that key's password
    //
    // Unset, a release build signs with the debug key so a local build needs
    // no secrets; mobile.yml refuses a signed build without them.
    const RELEASE_KEY = "// arrowloop: release signing from the environment";
    if (!gradle.includes(RELEASE_KEY)) {
      const before = gradle;
      gradle = gradle.replace(
        /(\n\s*signingConfigs\s*\{)/,
        `$1
        release {
            ${RELEASE_KEY}
            // Groovy truth, since the workflow passes an empty string when
            // not signing.
            def ks = System.getenv('ARROWLOOP_ANDROID_KEYSTORE')
            if (ks) {
                storeFile file(ks)
                storePassword System.getenv('ARROWLOOP_ANDROID_STORE_PASSWORD')
                keyAlias System.getenv('ARROWLOOP_ANDROID_KEY_ALIAS')
                keyPassword System.getenv('ARROWLOOP_ANDROID_KEY_PASSWORD')
                // v3 supports key rotation; with minSdk 26 nothing reads v1.
                enableV2Signing true
                enableV3Signing true
            }
        }`,
      );
      const releaseType = /(\n\s*release\s*\{\s*\n(?:\s*\/\/[^\n]*\n)*\s*)signingConfig signingConfigs\.debug/;
      gradle = gradle.replace(
        releaseType,
        "$1signingConfig System.getenv('ARROWLOOP_ANDROID_KEYSTORE') ? signingConfigs.release : signingConfigs.debug",
      );
      if (gradle === before || !gradle.includes(RELEASE_KEY) || !gradle.includes("? signingConfigs.release : signingConfigs.debug")) {
        // Both edits or neither.
        throw new Error("withEngine: could not find signingConfigs and the release buildType's debug signing; the Expo template changed");
      }
    }

    cfg.modResults.contents = leaveOutDependencyInfo(gradle);
    return cfg;
  });
}

/**
 * Packs the engine uncompressed, so it is extracted as a real file that can be
 * executed. The template reads this from a Gradle property.
 */
function withLegacyPackaging(config) {
  return withGradleProperties(config, (cfg) => {
    const key = "expo.useLegacyPackaging";
    cfg.modResults = cfg.modResults.filter((item) => !("key" in item && item.key === key));
    cfg.modResults.push({
      type: "comment",
      value:
        " Set by plugins/withEngine.js. The engine ships as libarrowloop.so in the native library directory, the only place Android 10 and later execute files from, and it can only be executed there uncompressed.",
    });
    cfg.modResults.push({ type: "property", key, value: "true" });
    return cfg;
  });
}

/**
 * Raises Gradle's metaspace above the template's 512 MB, which R8 runs out of
 * while it shrinks the release build.
 */
function withGradleMemory(config) {
  return withGradleProperties(config, (cfg) => {
    const key = "org.gradle.jvmargs";
    cfg.modResults = cfg.modResults.filter((item) => !("key" in item && item.key === key));
    cfg.modResults.push({ type: "property", key, value: "-Xmx3072m -XX:MaxMetaspaceSize=1024m" });
    return cfg;
  });
}

/**
 * React Native writes the build machine's address into the APK as the dev
 * server's, which only a debug build reads. A fixed one keeps F-Droid's
 * rebuild of the release identical to ours.
 */
function pinDevServer(properties) {
  const key = "reactNativeDevServerIp";
  const out = properties.filter((item) => !("key" in item && item.key === key));
  out.push({ type: "property", key, value: "127.0.0.1" });
  return out;
}

function withPinnedDevServer(config) {
  return withGradleProperties(config, (cfg) => {
    cfg.modResults = pinDevServer(cfg.modResults);
    return cfg;
  });
}

/**
 * Puts back android/app/.gitkeep, the one committed file under android/:
 * F-Droid checks that the build directory exists before it runs prebuild.
 */
function withKeptAppDir(config) {
  return withDangerousMod(config, [
    "android",
    (cfg) => {
      fs.writeFileSync(path.join(cfg.modRequest.platformProjectRoot, "app", ".gitkeep"), "");
      return cfg;
    },
  ]);
}

module.exports = function withEngine(config) {
  config = withKeptAppDir(config);
  config = withNativeSources(config);
  config = withPackageRegistered(config);
  config = withEngineHttp(config);
  config = withRotation(config);
  config = withEngineManifest(config);
  config = withNetworkConfig(config);
  config = withEngineGradle(config);
  config = withLegacyPackaging(config);
  config = withGradleMemory(config);
  config = withPinnedDevServer(config);
  return config;
};

module.exports.addRotation = addRotation;
module.exports.addStartJob = addStartJob;
module.exports.addRemote = addRemote;
module.exports.addUnlock = addUnlock;
module.exports.addOptionalHardware = addOptionalHardware;
module.exports.addLegacyStorage = addLegacyStorage;
module.exports.addShizukuQueries = addShizukuQueries;
module.exports.leaveOutDependencyInfo = leaveOutDependencyInfo;
module.exports.pinDevServer = pinDevServer;
