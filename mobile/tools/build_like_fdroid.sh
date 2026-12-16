#!/bin/sh
# Prepares mobile/ the way F-Droid's recipe does before it builds, so the APK
# we publish and F-Droid's rebuild of it match byte for byte and F-Droid can
# ship ours with our signature. Its build server has only JDK 21, so every
# module targets 21, and it builds the Expo modules from source rather than
# taking their prebuilt AARs. Run from mobile/ after npm ci, before prebuild.
set -eu

sed -i -e '1a "expo":{"autolinking":{"android":{"buildFromSource":[".*"]}}},' package.json

find node_modules -type f \( -name "*.gradle" -o -name "*.gradle.kts" -o -name "*.kt" \) -exec sed -i \
  -e 's/JavaVersion.VERSION_17/JavaVersion.VERSION_21/g' \
  -e 's/jvmToolchain(17)/jvmToolchain(21)/g' \
  -e 's/JvmTarget.fromTarget("17")/JvmTarget.fromTarget("21")/g' \
  -e 's/JvmTarget.JVM_17/JvmTarget.JVM_21/g' \
  -e "s/jvmTarget = '17'/jvmTarget = '21'/g" {} +
