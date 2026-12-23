const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const app = require("../app.json");
const {
  addLegacyStorage,
  addOptionalHardware,
  addRemote,
  addRotation,
  addShizukuQueries,
  addStartJob,
  addUnlock,
  leaveOutDependencyInfo,
  pinDevServer,
} = require("./withEngine.js");

// The part of Expo's MainActivity template the plugin edits.
const TEMPLATE = `package arrowloop.halleluja.design

import android.os.Build
import android.os.Bundle

import com.facebook.react.ReactActivity

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    setTheme(R.style.AppTheme);
    super.onCreate(null)
  }

  override fun getMainComponentName(): String = "main"
}
`;

test("the manifest lets the app read the wifi's name", () => {
  // WifiManager refuses getConnectionInfo without ACCESS_WIFI_STATE, location or not.
  for (const permission of ["ACCESS_WIFI_STATE", "ACCESS_FINE_LOCATION"]) {
    assert.ok(app.expo.android.permissions.includes(`android.permission.${permission}`), permission);
  }
});

test("the manifest lets a run keep the phone awake", () => {
  // EngineService holds a partial wake lock while a run is under way, which Android refuses without it.
  assert.ok(app.expo.android.permissions.includes("android.permission.WAKE_LOCK"));
});

test("the manifest leaves the orientation to the activity", () => {
  assert.equal(app.expo.orientation, "default");
});

test("the activity decides the orientation before its first frame", () => {
  const out = addRotation(TEMPLATE);
  const decided = out.indexOf("followRotationOnTablets(resources.configuration)");
  assert.ok(decided > 0);
  assert.ok(decided < out.indexOf("super.onCreate(null)"));
});

test("the activity decides again when the screen changes size", () => {
  const out = addRotation(TEMPLATE);
  assert.match(out, /import android\.content\.res\.Configuration/);
  assert.match(
    out,
    /override fun onConfigurationChanged\(newConfig: Configuration\) \{\s*super\.onConfigurationChanged\(newConfig\)\s*followRotationOnTablets\(newConfig\)/,
  );
});

test("a second prebuild over the same file changes nothing", () => {
  const once = addRotation(TEMPLATE);
  assert.equal(addRotation(once), once);
});

test("a template of another shape fails the build", () => {
  assert.throws(() => addRotation("class MainActivity : ReactActivity() {}"), /MainActivity/);
});

const EDIT = "com.twofortyfouram.locale.intent.action.EDIT_SETTING";
const FIRE = "com.twofortyfouram.locale.intent.action.FIRE_SETTING";

function actionsOf(entry) {
  return entry["intent-filter"].flatMap((f) => f.action.map((a) => a.$["android:name"]));
}

test("automation apps find the picker and the receiver", () => {
  const app = {};
  addStartJob(app);
  const picker = app.activity.find((a) => a.$["android:name"] === ".StartJobActivity");
  const receiver = app.receiver.find((r) => r.$["android:name"] === ".StartJobReceiver");
  // The plug-in API ignores a plug-in whose two parts are not both exported.
  assert.equal(picker.$["android:exported"], "true");
  assert.equal(receiver.$["android:exported"], "true");
  assert.deepEqual(actionsOf(picker), [EDIT]);
  assert.deepEqual(actionsOf(receiver), [FIRE]);
  assert.ok(picker.$["android:label"]);
  assert.ok(picker.$["android:icon"]);
});

test("the receiver asks for no permission the automation apps would lack", () => {
  const app = {};
  addStartJob(app);
  const receiver = app.receiver.find((r) => r.$["android:name"] === ".StartJobReceiver");
  assert.equal(receiver.$["android:permission"], undefined);
});

test("only the app itself opens the window on another instance", () => {
  const app = {};
  addRemote(app);
  addRemote(app);
  assert.equal(app.activity.length, 1);
  const window = app.activity[0];
  assert.equal(window.$["android:name"], ".RemoteActivity");
  assert.equal(window.$["android:exported"], "false");
  assert.equal(window["intent-filter"], undefined);
  // A turn of the screen keeps the web view, as its ticket is spent.
  assert.match(window.$["android:configChanges"], /orientation/);
  assert.match(window.$["android:configChanges"], /screenSize/);
});

test("the unlock window opens from the app and its notification alone, over whatever is on screen", () => {
  const app = {};
  addUnlock(app);
  addUnlock(app);
  assert.equal(app.activity.length, 1);
  const unlock = app.activity[0];
  assert.equal(unlock.$["android:name"], ".UnlockActivity");
  assert.equal(unlock.$["android:exported"], "false");
  assert.equal(unlock["intent-filter"], undefined);
  assert.match(unlock.$["android:theme"], /Translucent/);
  // From the notification it starts a task of its own rather than bring the app's screens up.
  assert.equal(unlock.$["android:taskAffinity"], "");
});

test("a second prebuild adds the plug-in once", () => {
  const app = { activity: [{ $: { "android:name": ".MainActivity" } }] };
  addStartJob(app);
  addStartJob(app);
  assert.equal(app.activity.length, 2);
  assert.equal(app.receiver.length, 1);
});

function requiredOf(manifest) {
  return Object.fromEntries(manifest["uses-feature"].map((f) => [f.$["android:name"], f.$["android:required"]]));
}

test("devices without GPS or Wi-Fi can still install the app", () => {
  const required = requiredOf(addOptionalHardware({}));
  for (const name of ["android.hardware.location", "android.hardware.location.gps", "android.hardware.wifi"]) {
    assert.equal(required[name], "false", name);
  }
});

test("a feature something else declared as required becomes optional", () => {
  const manifest = { "uses-feature": [{ $: { "android:name": "android.hardware.wifi", "android:required": "true" } }] };
  addOptionalHardware(manifest);
  addOptionalHardware(manifest);
  assert.equal(manifest["uses-feature"].filter((f) => f.$["android:name"] === "android.hardware.wifi").length, 1);
  assert.equal(requiredOf(manifest)["android.hardware.wifi"], "false");
});

const STORAGE = ["android.permission.READ_EXTERNAL_STORAGE", "android.permission.WRITE_EXTERNAL_STORAGE"];

function storageOf(manifest) {
  return manifest["uses-permission"].filter((p) => STORAGE.includes(p.$["android:name"]));
}

test("Android 10 and earlier get the storage permission and the legacy view", () => {
  const manifest = addLegacyStorage({ application: [{ $: {} }] });
  assert.deepEqual(
    storageOf(manifest).map((p) => p.$["android:name"]),
    STORAGE,
  );
  for (const p of storageOf(manifest)) {
    assert.equal(p.$["android:maxSdkVersion"], "29", p.$["android:name"]);
  }
  assert.equal(manifest.application[0].$["android:requestLegacyExternalStorage"], "true");
});

test("the storage permission a library declares up to Android 12 ends at Android 10", () => {
  const manifest = {
    application: [{ $: {} }],
    "uses-permission": STORAGE.map((name) => ({
      $: { "android:name": name, "android:maxSdkVersion": "32", "tools:replace": "android:maxSdkVersion" },
    })),
  };
  addLegacyStorage(manifest);
  addLegacyStorage(manifest);
  assert.equal(storageOf(manifest).length, 2);
  for (const p of storageOf(manifest)) {
    assert.equal(p.$["android:maxSdkVersion"], "29");
    assert.equal(p.$["tools:replace"], "android:maxSdkVersion");
  }
});

test("every Shizuku edition is visible to the app, once however often prebuild runs", () => {
  const kotlin = fs.readFileSync(path.join(__dirname, "../native/java/arrowloop/halleluja/design/ShizukuEditions.kt"), "utf8");
  const shared = kotlin.match(/SHARED_NAME = "([\w.]+)"/)[1];
  const known = [...kotlin.matchAll(/^ {4}[A-Z_]+\("\w+", (?:SHARED_NAME|"([\w.]+)")/gm)].map((m) => m[1] ?? shared);
  const manifest = addShizukuQueries(addShizukuQueries({}));
  const seen = manifest.queries[0].package.map((p) => p.$["android:name"]);
  assert.equal(known.length, 5);
  assert.deepEqual([...seen].sort(), [...new Set(known)].sort());
});

test("the release build keeps the call that tells which Shizuku runs", () => {
  const rules = fs.readFileSync(path.join(__dirname, "../native/proguard-rules.pro"), "utf8");
  assert.match(rules, /class rikka\.shizuku\.Shizuku \{[^}]* newProcess\(/);
  assert.match(fs.readFileSync(path.join(__dirname, "withEngine.js"), "utf8"), /release \{\s+proguardFile rootProject\.file\('\.\.\/native\/proguard-rules\.pro'\)/);
});

test("no blocked permission takes the storage permission away again", () => {
  for (const name of STORAGE) {
    assert.ok(!app.expo.android.blockedPermissions.includes(name), name);
  }
});

test("the APK leaves out the dependency block F-Droid refuses", () => {
  const out = leaveOutDependencyInfo("android {\n}\n");
  assert.match(out, /dependenciesInfo\s*\{\s*includeInApk = false\s*\}/);
  assert.equal(leaveOutDependencyInfo(out), out);
});

test("the build writes the same dev server address on every machine", () => {
  const before = [{ type: "property", key: "reactNativeDevServerIp", value: "10.1.0.127" }];
  const out = pinDevServer(before);
  assert.deepEqual(
    out.filter((item) => item.key === "reactNativeDevServerIp"),
    [{ type: "property", key: "reactNativeDevServerIp", value: "127.0.0.1" }],
  );
  assert.deepEqual(pinDevServer(out), out);
});
