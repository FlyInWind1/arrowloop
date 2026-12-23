const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { dirname, join } = require('node:path');
const test = require('node:test');

const { missingNativeBuilds } = require('./nativeBuilds.js');
const { addNativeBuildCheck } = require('./withNativeBuildCheck.js');

const mobile = join(__dirname, '..');

function tree(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'native-builds-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), typeof content === 'string' ? content : JSON.stringify(content));
  }
  return root;
}

test('a dependency whose android folder has no Gradle file is named', (t) => {
  const root = tree(t, {
    'package.json': { dependencies: { 'react-native-svg': '1', '@scope/native': '1', plain: '1' } },
    'node_modules/react-native-svg/package.json': { name: 'react-native-svg' },
    'node_modules/react-native-svg/android/src/main/AndroidManifest.xml': '',
    'node_modules/@scope/native/package.json': { name: '@scope/native' },
    'node_modules/@scope/native/android/build.gradle.kts': '',
    'node_modules/plain/package.json': { name: 'plain' },
  });
  assert.deepEqual(missingNativeBuilds(root), [
    'react-native-svg has an android folder but no build.gradle, so its native code would be left out of the app.',
  ]);
});

test('an Expo module counts wherever it lies, in every Android project it has', (t) => {
  const root = tree(t, {
    'package.json': {},
    'node_modules/deep/package.json': { name: 'deep' },
    'node_modules/deep/node_modules/inner/package.json': { name: 'inner' },
    'node_modules/deep/node_modules/inner/expo-module.config.json': { platforms: ['android'] },
    'node_modules/deep/node_modules/inner/android/notes.txt': '',
    'node_modules/split/package.json': { name: 'split' },
    'node_modules/split/expo-module.config.json': { platforms: ['android'], android: { projects: [{ path: 'extra' }] } },
    'node_modules/split/android/build.gradle': '',
    'node_modules/split/extra/notes.txt': '',
  });
  assert.deepEqual(
    missingNativeBuilds(root).map((line) => line.split(' has')[0]),
    ['inner', 'split'],
  );
});

test('a package with no Android project of its own is left alone', (t) => {
  const root = tree(t, {
    'package.json': {},
    'node_modules/ios-only/expo-module.config.json': { platforms: ['ios'] },
    'node_modules/ios-only/android/README.md': '',
    'node_modules/js-only/android/notes.txt': '',
  });
  assert.deepEqual(missingNativeBuilds(root), []);
});

test('the installed modules all have their Gradle files', () => {
  assert.deepEqual(missingNativeBuilds(mobile), []);
});

test('the app runs the check, and Gradle looks before it links anything', () => {
  const { plugins } = require('../app.json').expo;
  assert.ok(plugins.includes('./plugins/withNativeBuildCheck.js'));
  const template = execFileSync('tar', ['xzOf', 'node_modules/expo/template.tgz', 'package/android/settings.gradle'], {
    cwd: mobile,
    encoding: 'utf8',
  });
  const settings = addNativeBuildCheck(template, '../plugins/nativeBuilds.js');
  const look = settings.indexOf('nativeBuilds.js');
  assert.ok(look > 0);
  assert.ok(look < settings.indexOf('autolinkLibrariesFromCommand'));
  assert.ok(look < settings.indexOf('useExpoModules()'));
  assert.equal(addNativeBuildCheck(settings, '../plugins/nativeBuilds.js'), settings);
});
