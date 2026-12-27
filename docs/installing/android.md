# Android app

The app runs ArrowLoop on the phone itself, so the phone's photos and folders can take part in a job. It needs Android 8 or newer.

## Install it {#install}

| Source | Updates |
|---|---|
| [Google Play](https://play.google.com/store/apps/details?id=arrowloop.halleluja.design) | Through Google Play |
| [F-Droid](https://f-droid.org/packages/arrowloop.halleluja.design/) | Through F-Droid |
| [APK](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-android-arm64.apk) | Install the new APK over the old one |

Older 32-bit phones take the [armv7 APK](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-android-armv7.apk). Chromebooks with Intel or AMD take the [x86_64 APK](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-android-x86_64.apk).

## Permissions {#permissions}

You find these switches under **Settings > General**, on the card **This phone**. The gear at the top opens the settings.

| Permission | What it is for |
|---|---|
| **File access** | Jobs with folders on the phone. Without it the folders look empty and nothing is synced. |
| **Notifications** | Tells you how a run went. |
| **Background activity** | Lets jobs start on time while the screen is off. |
| **Phone background rules** | Only on some makers' phones, such as Xiaomi or Samsung. Allow ArrowLoop there too. |

Android asks for location only if you tie a job to [certain wifis](../jobs/schedule.md#network).

![The settings of the phone app. General holds File access, Notifications and Background activity.](../assets/screenshots/phone-settings.webp)

## Sync the phone with a computer {#computer}

If ArrowLoop runs on the computer too, [pair the two](../devices/pairing.md). Otherwise the computer becomes a target:

1. Let the computer accept connections. On Windows, share a folder. On a Mac, switch on **Remote Login** under **System Settings > General > Sharing**. On Linux, install `openssh-server`.
2. On the phone, open **Settings > Targets** and tap **Server**.
3. Pick **SMB** for a Windows share, or **SFTP** for a Mac or Linux.
4. Enter the computer's address, such as `192.168.1.20`, and the user name and password you sign in with there. Tap **Save**.
5. On **Jobs**, tap **Add a job**. Pick a phone folder such as `DCIM` on one side and the computer on the other.

What else the app can do is in [On the phone](../devices/phone.md).
