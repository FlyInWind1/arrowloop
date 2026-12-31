package arrowloop.halleluja.design

import android.app.Activity
import android.app.KeyguardManager
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentCallbacks
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.icu.text.MeasureFormat
import android.icu.util.Measure
import android.icu.util.MeasureUnit
import android.net.Uri
import android.os.Build
import android.os.CancellationSignal
import android.os.PersistableBundle
import android.os.PowerManager
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.provider.Settings
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.util.Base64
import androidx.annotation.RequiresApi
import androidx.core.view.WindowInsetsControllerCompat
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.Locale
import java.util.concurrent.ExecutionException
import java.util.concurrent.FutureTask

/**
 * The native side of src/engine.ts: only what JavaScript cannot do, such as
 * running the engine binary and opening Android's settings pages. Anything
 * the engine can answer over HTTP goes through src/api.ts instead, so this
 * never becomes a second API.
 */
class EngineModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context), ActivityEventListener, LifecycleEventListener {

    // A new wallpaper brings a new palette as a configuration change, which can
    // arrive while the app is in front.
    private val paletteWatch = object : ComponentCallbacks {
        override fun onConfigurationChanged(newConfig: Configuration) {
            if (context.hasActiveReactInstance()) context.emitDeviceEvent(ACCENT_EVENT, accentTones())
        }

        override fun onLowMemory() {}
    }

    init {
        // confirmDeviceLock gets its answer through onActivityResult.
        context.addActivityEventListener(this)
        context.addLifecycleEventListener(this)
        context.registerComponentCallbacks(paletteWatch)
    }

    override fun getName() = "ArrowLoopEngine"

    /**
     * A run started from the screens has to outlive them, and Android lets
     * the service take it over only while the app is still in front.
     */
    override fun onHostPause() {
        Thread {
            EngineService.leave(context)
            // The screens are where jobs are added and removed.
            Waker.follow(context)
        }.start()
    }

    override fun onHostResume() {
        EngineService.back(context)
        // A certificate authority is installed in Android's settings, so coming
        // back from there is when the engine has to learn about it.
        Thread { if (Authorities.changed(context)) Engine.restart(context) }.start()
    }

    override fun onHostDestroy() {}

    /**
     * Starts the engine for the screens as a plain child process, which a
     * visible app may run without a foreground service or its notification.
     * It dies with the app; scheduled runs go through Waker and EngineService.
     * The wake-ups are armed here, once the app has been opened, if there is
     * a job for them to run.
     */
    @ReactMethod
    fun start(promise: Promise) {
        try {
            // Set first, or a wake-up finishing in the meantime could stop the
            // engine this start has just found running.
            Engine.screens = true
            Engine.start(context)
            Device.watch(context)
            Waker.follow(context)
            Thread { Exits.keep(context) }.start()
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("start", e.message, e)
        }
    }

    /** Stops the engine and any run the service is holding. */
    @ReactMethod
    fun stop(promise: Promise) {
        try {
            Engine.screens = false
            Device.forget(context)
            Engine.stop()
            context.startService(
                Intent(context, EngineService::class.java).setAction(EngineService.ACTION_STOP),
            )
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("stop", e.message, e)
        }
    }

    /** Returns the whole engine log; the screen decides which lines to show. */
    @ReactMethod
    fun log(promise: Promise) {
        promise.resolve(
            try {
                File(Engine.home(context), "engine.log").takeIf { it.exists() }?.readText() ?: ""
            } catch (e: Exception) {
                "the log could not be read: ${e.javaClass.simpleName} ${e.message}"
            },
        )
    }

    /**
     * The ends of the engine's log and of the one from its start before, for
     * the system log card. A long run's log is too long to hand over whole.
     */
    @ReactMethod
    fun logs(promise: Promise) {
        Thread {
            val home = Engine.home(context)
            fun tail(name: String) = try {
                logTail(File(home, name), LOG_TAIL)
            } catch (e: Exception) {
                "the log could not be read: ${e.javaClass.simpleName} ${e.message}"
            }
            promise.resolve(
                Arguments.createMap().apply {
                    putString("current", tail("engine.log"))
                    putString("previous", tail("engine.previous.log"))
                },
            )
        }.start()
    }

    /** Why Android ended the app the last few times, newest first, and none before Android 11. */
    @ReactMethod
    fun exits(promise: Promise) {
        Thread { promise.resolve(Exits.toJs(Exits.keep(context))) }.start()
    }

    /** Reports whether the process this app started is still running. */
    @ReactMethod
    fun alive(promise: Promise) = promise.resolve(Engine.alive())

    /**
     * Reports whether the engine answers over HTTP. Unlike `alive` this is
     * true for an engine another caller started. The probe opens a socket, so
     * it runs off the main thread.
     */
    @ReactMethod
    fun answering(promise: Promise) {
        Thread { promise.resolve(Engine.answers(context)) }.start()
    }

    /** Where the engine listens and the token it wants, or null while it does not listen; see Engine.door. */
    @ReactMethod
    fun door(promise: Promise) {
        Thread {
            promise.resolve(
                Engine.door(context)?.let { door ->
                    Arguments.createMap().apply {
                        putString("origin", door.origin)
                        putString("token", door.token)
                    }
                },
            )
        }.start()
    }

    /**
     * Reports how Android/data and the Root target stand, under the names
     * src/engine.ts uses, and starts their servers first if they are switched
     * on and not up yet.
     */
    @ReactMethod
    fun appData(promise: Promise) = slowly(promise) { AppData.settle(context) }

    @ReactMethod
    fun setAppData(on: Boolean, promise: Promise) = slowly(promise) { AppData.setEnabled(context, on) }

    /** Switches the Root target, the whole file system read through su, on or off. */
    @ReactMethod
    fun setRootTarget(on: Boolean, promise: Promise) = slowly(promise) { AppData.setRootTarget(context, on) }

    @ReactMethod
    fun setAppDataWay(way: String, promise: Promise) =
        slowly(promise) { AppData.setWay(context, AppData.Way.values().first { it.js == way }) }

    @ReactMethod
    fun setAppDataSu(su: String, promise: Promise) = slowly(promise) { AppData.setSu(context, su) }

    /** Resolves once the root manager has had its answer, or after its prompt timed out. */
    @ReactMethod
    fun requestRoot(promise: Promise) = slowly(promise) { AppData.requestRoot(context) }

    /** Resolves once the person has answered Shizuku's dialog, or at once where its app opens instead. */
    @ReactMethod
    fun askShizuku(promise: Promise) = AppData.askShizuku(context) { promise.resolve(toJs(it)) }

    /** Opens the app of one Shizuku edition, where the person starts it. */
    @ReactMethod
    fun openShizuku(edition: String) = ShizukuEditions.open(context, ShizukuEdition.entries.first { it.js == edition })

    /** Runs work on a thread of its own, since su and Shizuku can take seconds. */
    private fun slowly(promise: Promise, work: () -> AppData.Report) {
        Thread {
            try {
                promise.resolve(toJs(work()))
            } catch (e: Exception) {
                promise.reject("appData", e.message, e)
            }
        }.start()
    }

    private fun toJs(report: AppData.Report) = Arguments.createMap().apply {
        putString("state", report.state.js)
        putString("way", report.way.js)
        putBoolean("root", report.root)
        putBoolean("shizuku", report.shizuku)
        putString("su", report.su)
        putString("rootTarget", report.rootTarget.js)
        putString("rootAnswer", report.rootAnswer)
        putString("shizukuState", report.shizukuState)
        putMap("shizukuApps", toJs(report.shizukuApps))
    }

    private fun toJs(apps: ShizukuApps) = Arguments.createMap().apply {
        putArray("editions", Arguments.fromList(apps.editions.map { it.js }))
        putString("current", apps.current?.js)
        putBoolean("unknown", apps.unknown)
        putMap("shared", apps.shared?.let { app ->
            Arguments.createMap().apply {
                putString("edition", app.edition?.js)
                putString("label", app.label)
            }
        })
    }

    /** The folders other apps share with ArrowLoop, as src/engine.ts reads them. */
    @ReactMethod
    fun sharedFolders(promise: Promise) {
        Thread { promise.resolve(foldersToJs()) }.start()
    }

    /**
     * Opens Android's folder picker and resolves with the folders once one
     * was picked and the engine started over, or at once on Back.
     */
    @ReactMethod
    fun addSharedFolder(promise: Promise) {
        val activity = context.currentActivity
        if (activity == null) {
            promise.reject("folder", "there is no screen to ask in front of")
            return
        }
        picking?.reject("folder", "another folder was already being picked")
        picking = promise
        val started = Docs.pickIntents().any { intent ->
            try {
                activity.startActivityForResult(intent, PICK_REQUEST)
                true
            } catch (e: ActivityNotFoundException) {
                false
            }
        }
        if (!started) {
            picking = null
            promise.reject("folder", "this phone has no folder picker")
        }
    }

    @ReactMethod
    fun removeSharedFolder(uri: String, promise: Promise) {
        Thread {
            Docs.remove(context, Uri.parse(uri))
            promise.resolve(foldersToJs())
        }.start()
    }

    /**
     * Opens the window of the app that keeps a shared folder locked, over the
     * screens, which come back once it closes. Resolves as it opens.
     */
    @ReactMethod
    fun unlock(folder: String, promise: Promise) {
        val activity = context.currentActivity
        if (activity == null) {
            promise.reject("unlock", "there is no screen to open the window over")
            return
        }
        activity.startActivity(Unlock.intent(activity, folder))
        promise.resolve(null)
    }

    private fun foldersToJs() = Arguments.createArray().apply {
        for (folder in Docs.folders(context)) {
            pushMap(
                Arguments.createMap().apply {
                    putString("name", folder.name)
                    putString("uri", folder.uri.toString())
                    putString("app", folder.app)
                },
            )
        }
    }

    @ReactMethod
    fun storageGranted(promise: Promise) = promise.resolve(Storage.check(context))

    @ReactMethod
    fun storagePossible(promise: Promise) = promise.resolve(Storage.possible(context))

    /**
     * Returns the run conditions together with the live readings, so a screen
     * can say which condition is holding runs.
     */
    @ReactMethod
    fun devicePolicy(promise: Promise) {
        val map = Arguments.createMap()
        map.putBoolean("onlyCharging", Device.onlyCharging(context))
        map.putBoolean("onlyWifi", Device.onlyWifi(context))
        map.putInt("minBattery", Device.minBattery(context))
        map.putBoolean("notRoaming", Device.notRoaming(context))
        map.putBoolean("notMetered", Device.notMetered(context))
        map.putBoolean("charging", Device.charging(context))
        map.putBoolean("onWifi", Device.onWifi(context))
        map.putInt("battery", Device.batteryLevel(context))
        map.putBoolean("roaming", Device.roaming(context))
        map.putBoolean("metered", Device.metered(context))
        map.putString("holding", Device.reason(context))
        promise.resolve(map)
    }

    /**
     * Returns the wifi the phone is on and how far Android lets ArrowLoop see
     * it, for the list of wifi networks a VPN lets its jobs go direct on. The
     * screen asks again after a permission changed, so the engine hears of it
     * as well.
     */
    @ReactMethod
    fun wifi(promise: Promise) {
        val map = Arguments.createMap()
        map.putString("name", Device.wifi(context)?.name ?: "")
        map.putString("access", Device.wifiAccess(context))
        map.putBoolean("locationOn", Device.locationOn(context))
        Device.wifiChanged(context)
        promise.resolve(map)
    }

    /**
     * Draws the system's navigation buttons for a light or a dark screen. Left
     * alone they follow the phone's own theme, not the one picked in the app.
     */
    @ReactMethod
    fun lightNavigationBar(light: Boolean) {
        val window = context.currentActivity?.window ?: return
        context.runOnUiQueueThread {
            WindowInsetsControllerCompat(window, window.decorView).isAppearanceLightNavigationBars = light
            // Before Android 10 React Native paints the bar once at the start, by the phone's theme.
            @Suppress("DEPRECATION")
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) window.navigationBarColor = Color.TRANSPARENT
        }
    }

    /** Opens another instance's window at the path the engine handed out. */
    @ReactMethod
    fun openRemote(path: String, title: String, close: String, promise: Promise) {
        val activity = context.currentActivity
        if (activity == null) {
            promise.reject("remote", "there is no screen to open the window over")
            return
        }
        val door = Engine.door(context)
        if (door == null) {
            promise.reject("remote", "the engine does not listen")
            return
        }
        activity.startActivity(
            Intent(activity, RemoteActivity::class.java)
                .putExtra(RemoteActivity.EXTRA_ORIGIN, door.origin)
                .putExtra(RemoteActivity.EXTRA_PATH, path)
                .putExtra(RemoteActivity.EXTRA_TITLE, title)
                .putExtra(RemoteActivity.EXTRA_CLOSE, close),
        )
        promise.resolve(null)
    }

    /** Opens Android's location settings, where the location is switched on. */
    @ReactMethod
    fun openLocationSettings(promise: Promise) {
        try {
            context.startActivity(
                Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
            promise.resolve(null)
        } catch (_: ActivityNotFoundException) {
            promise.reject("location", "this phone has no location settings page")
        }
    }

    /**
     * Takes a map rather than positional booleans, so swapped arguments cannot
     * compile. Keys the map leaves out keep their stored value.
     */
    @ReactMethod
    fun setDevicePolicy(policy: ReadableMap, promise: Promise) {
        Device.setPolicy(context, policy.toHashMap())
        promise.resolve(null)
    }

    /**
     * Reports whether the app is exempt from battery optimisation. Without it
     * Doze delays a night-time job until the phone next wakes.
     */
    /**
     * The package of the store that installed the app, such as
     * com.android.vending, or "" for an APK installed by hand.
     */
    @ReactMethod
    fun installer(promise: Promise) {
        val pm = context.packageManager
        val name = try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                pm.getInstallSourceInfo(context.packageName).installingPackageName
            } else {
                @Suppress("DEPRECATION")
                pm.getInstallerPackageName(context.packageName)
            }
        } catch (e: PackageManager.NameNotFoundException) {
            null
        }
        promise.resolve(name ?: "")
    }

    @ReactMethod
    fun batteryExempt(promise: Promise) {
        val manager = context.getSystemService(PowerManager::class.java)
        promise.resolve(manager?.isIgnoringBatteryOptimizations(context.packageName) ?: true)
    }

    /**
     * Opens the settings page that grants file access; there is no dialog for
     * it. FLAG_ACTIVITY_NEW_TASK is required when starting from a module.
     */
    @ReactMethod
    fun openStorageSettings(promise: Promise) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            promise.reject("storage", "this Android version has no such page")
            return
        }
        for (intent in listOf(Storage.manageIntent(context), Storage.manageIntentFallback())) {
            try {
                context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                promise.resolve(null)
                return
            } catch (_: ActivityNotFoundException) {
                // Some builds refuse the per-package page; try the app list.
            }
        }
        promise.reject("storage", "this phone has no page for that permission")
    }

    /**
     * Opens the app's settings page, where a refused permission can be granted
     * after the one-shot request dialog stops showing.
     */
    @ReactMethod
    fun openAppSettings(promise: Promise) {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
            .setData(Uri.fromParts("package", context.packageName, null))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(intent)
            promise.resolve(null)
        } catch (_: ActivityNotFoundException) {
            promise.reject("settings", "this phone has no app settings page")
        }
    }

    /**
     * Opens Android's notification settings for the app, which own sound,
     * vibration and the per-channel switches.
     */
    @ReactMethod
    fun openNotificationSettings(promise: Promise) {
        val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(intent)
            promise.resolve(null)
            return
        } catch (_: ActivityNotFoundException) {
            // Some OEM builds route this through the app details page instead.
        }
        openAppSettings(promise)
    }

    /**
     * Asks for the battery exemption in Android's own one-tap prompt, or opens
     * the optimisation list once the app is exempt, where it can be taken back.
     * Some manufacturers add a background switch of their own that does not
     * grant the exemption; the prompt cannot be mistaken for it.
     */
    @ReactMethod
    fun openBatterySettings(promise: Promise) {
        val manager = context.getSystemService(PowerManager::class.java)
        val exempt = manager?.isIgnoringBatteryOptimizations(context.packageName) ?: true
        val prompt = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS)
            .setData(Uri.fromParts("package", context.packageName, null))
        val pages = listOfNotNull(
            prompt.takeUnless { exempt },
            Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
                .setData(Uri.fromParts("package", context.packageName, null)),
        )
        for (page in pages) {
            try {
                context.startActivity(page.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                promise.resolve(null)
                return
            } catch (_: ActivityNotFoundException) {
                // Try the next one.
            }
        }
        promise.reject("battery", "this phone has no battery settings page")
    }

    /** The day's name after that many, without the number itself. */
    @ReactMethod(isBlockingSynchronousMethod = true)
    fun dayWord(count: Double, lang: String): String =
        MeasureFormat.getInstance(Locale.forLanguageTag(lang), MeasureFormat.FormatWidth.WIDE)
            .format(Measure(count.toLong(), MeasureUnit.DAY))
            .replace(Regex("[\\p{Nd}\\p{Z}]"), "")

    @ReactMethod
    fun hasMakerRules(promise: Promise) {
        promise.resolve(MakerRules.pagesFor(Build.MANUFACTURER).isNotEmpty())
    }

    /** Opens the maker's background rules, or the app's own page where none of them is there. */
    @ReactMethod
    fun openMakerRules(promise: Promise) {
        for (page in MakerRules.pagesFor(Build.MANUFACTURER)) {
            val intent = Intent()
                .setComponent(ComponentName(page.app, page.activity))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            try {
                context.startActivity(intent)
                promise.resolve(null)
                return
            } catch (_: ActivityNotFoundException) {
                // This version keeps the page elsewhere.
            } catch (_: SecurityException) {
                // The maker closed this one to other apps.
            }
        }
        openAppSettings(promise)
    }

    /**
     * Opens Android's file picker and resolves with the chosen file's name and
     * text, or with null on Back. A file holding a zero byte, such as
     * FolderSync's zipped database, comes as base64 in data instead, since
     * reading it as text would mangle it. The file is read through the picker's grant,
     * so it can come from anywhere the picker reaches, a cloud app's included.
     */
    @ReactMethod
    fun pickBackup(promise: Promise) {
        val activity = context.currentActivity
        if (activity == null) {
            promise.reject("backup", "there is no screen to ask in front of")
            return
        }
        choosing?.reject("backup", "another file was already being picked")
        choosing = promise
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            // A FolderSync export or a luckyBackup profile is no JSON file.
            .setType("*/*")
        try {
            activity.startActivityForResult(intent, FILE_REQUEST)
        } catch (e: ActivityNotFoundException) {
            choosing = null
            promise.reject("backup", "this phone has no file picker")
        }
    }

    /**
     * Asks through Android's file picker where a settings backup goes, offering
     * the given name, and writes it there. Resolves with the file's name once
     * written, which Android changes where that one is taken, and with null on
     * Back. The picker reaches a cloud app's folders as well as the phone's.
     */
    @ReactMethod
    fun exportSettings(name: String, json: String, promise: Promise) =
        save(name, "application/json", promise) { json.toByteArray(Charsets.UTF_8) }

    /** Saves a text file as exportSettings does a backup. */
    @ReactMethod
    fun saveText(name: String, text: String, promise: Promise) =
        save(name, "text/plain", promise) { text.toByteArray(Charsets.UTF_8) }

    /**
     * Saves the engine's bug report as exportSettings does a backup. The
     * engine is asked at once, so its five seconds of profiling pass while the
     * person picks.
     */
    @ReactMethod
    fun saveDiagnostics(name: String, promise: Promise) {
        val zip = FutureTask<ByteArray> { Diagnostics.read(Engine.connect(context, Diagnostics.PATH)) }
        Thread(zip).start()
        save(name, "application/zip", promise) {
            try {
                zip.get()
            } catch (e: ExecutionException) {
                throw e.cause ?: e
            }
        }
    }

    private fun save(name: String, type: String, promise: Promise, bytes: () -> ByteArray) {
        val activity = context.currentActivity
        if (activity == null) {
            promise.reject("save", "there is no screen to ask in front of")
            return
        }
        saving?.second?.reject("save", "another file was already being saved")
        saving = bytes to promise
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(type)
            .putExtra(Intent.EXTRA_TITLE, name)
        try {
            activity.startActivityForResult(intent, SAVE_REQUEST)
        } catch (e: ActivityNotFoundException) {
            saving = null
            promise.reject("save", "this phone has no file picker")
        }
    }

    private fun nameOf(uri: Uri): String {
        val name = context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { if (it.moveToFirst()) it.getString(0) else null }
        return name ?: uri.lastPathSegment ?: uri.toString()
    }

    /** Writes bytes to uri and returns the size the file has then, or -1 where its app does not say. */
    private fun write(uri: Uri, bytes: ByteArray): Long {
        val place = context.contentResolver.openAssetFileDescriptor(uri, "wt") ?: throw IOException("could not open $uri")
        return place.createOutputStream().use { out ->
            out.write(bytes)
            try {
                Os.fsync(out.fd)
            } catch (e: ErrnoException) {
                // A pipe to a cloud app has nothing to sync.
                if (e.errno != OsConstants.EINVAL) throw e
            }
            place.parcelFileDescriptor.statSize
        }
    }

    private fun readPicked(uri: Uri): WritableMap {
        val name = nameOf(uri)
        val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
            ?: throw IOException("could not open $name")
        return Arguments.createMap().apply {
            putString("name", name)
            if (bytes.contains(0.toByte())) {
                putString("text", "")
                putString("data", Base64.encodeToString(bytes, Base64.NO_WRAP))
            } else {
                putString("text", bytes.toString(Charsets.UTF_8))
            }
        }
    }

    /**
     * Reports whether the phone has a real lock. `isKeyguardSecure` would also
     * accept swipe to unlock, which protects nothing.
     */
    @ReactMethod
    fun hasDeviceLock(promise: Promise) {
        val keyguard = context.getSystemService(KeyguardManager::class.java)
        promise.resolve(keyguard?.isDeviceSecure ?: false)
    }

    /**
     * Asks for the phone's own lock, fingerprint included where enrolled, and
     * resolves whether it was given. Android 10 and earlier have no prompt that
     * takes both, so there the answer arrives in onActivityResult.
     */
    @ReactMethod
    fun confirmDeviceLock(title: String, detail: String, promise: Promise) {
        // The module's inherited currentActivity is gone as of React Native 0.80.
        val activity = context.currentActivity
        if (activity == null) {
            promise.reject("lock", "there is no screen to ask in front of")
            return
        }
        val keyguard = context.getSystemService(KeyguardManager::class.java)
        if (keyguard == null || !keyguard.isDeviceSecure) {
            promise.reject("lock", "this phone has no screen lock set up")
            return
        }
        // A second ask settles the first, which would otherwise never resolve.
        pending?.reject("lock", "another unlock was already being asked for")
        pending = promise
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            activity.runOnUiThread { showLockPrompt(activity, title, detail, promise) }
            return
        }
        @Suppress("DEPRECATION")
        val intent = keyguard.createConfirmDeviceCredentialIntent(title, detail)
        if (intent == null) {
            pending = null
            promise.reject("lock", "this phone will not ask for its own lock")
            return
        }
        try {
            activity.startActivityForResult(intent, UNLOCK_REQUEST)
        } catch (e: Exception) {
            pending = null
            promise.reject("lock", e.message ?: "could not ask for the lock")
        }
    }

    @RequiresApi(Build.VERSION_CODES.R)
    private fun showLockPrompt(activity: Activity, title: String, detail: String, promise: Promise) {
        fun settle(given: Boolean) {
            if (pending !== promise) return
            pending = null
            promise.resolve(given)
        }
        BiometricPrompt.Builder(activity)
            .setTitle(title)
            .setDescription(detail)
            .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL)
            .build()
            .authenticate(CancellationSignal(), activity.mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = settle(true)

                override fun onAuthenticationError(code: Int, message: CharSequence) = settle(false)

                override fun onAuthenticationFailed() = context.emitDeviceEvent(LOCK_REFUSED_EVENT)
            })
    }

    /** Whether the Android Keystore lost the engine's key and the notice about it is still unread. */
    @ReactMethod
    fun lostKey(promise: Promise) = promise.resolve(keyLost(Engine.home(context)))

    @ReactMethod
    fun readLostKey(promise: Promise) {
        keyLostRead(Engine.home(context))
        promise.resolve(null)
    }

    /**
     * Copies a string to the clipboard, since React Native's own Clipboard is
     * deprecated. The label, shown in the clipboard history, is the app's name.
     * A secret is marked as one, so Android and keyboards do not show it.
     */
    @ReactMethod
    fun copy(value: String, secret: Boolean, promise: Promise) {
        val clipboard = context.getSystemService(ClipboardManager::class.java)
        if (clipboard == null) {
            promise.reject("clipboard", "this phone has no clipboard service")
            return
        }
        try {
            val clip = ClipData.newPlainText("ArrowLoop", value)
            if (secret) {
                clip.description.extras = PersistableBundle().apply { putBoolean(EXTRA_IS_SENSITIVE, true) }
            }
            clipboard.setPrimaryClip(clip)
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("clipboard", e.message ?: "could not copy")
        }
    }

    /**
     * Material You's primary as Material 3 takes it for the light look and for
     * the dark one, as ARGB ints, or null below Android 12, which has no
     * palette to read.
     */
    private fun accentTones(): WritableMap? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return null
        return Arguments.createMap().apply {
            putInt("light", context.getColor(android.R.color.system_accent1_600))
            putInt("dark", context.getColor(android.R.color.system_accent1_200))
        }
    }

    @ReactMethod
    fun systemAccent(promise: Promise) = promise.resolve(accentTones())

    /**
     * Keeps the look the screens show for StartJobActivity, which draws it
     * without React Native. The appearance itself lives in AsyncStorage, out of
     * Kotlin's reach.
     */
    @ReactMethod
    fun setLook(json: String, promise: Promise) {
        try {
            JSONObject(json)
            context.getSharedPreferences(StartJobActivity.PREFS, Context.MODE_PRIVATE)
                .edit().putString(StartJobActivity.KEY, json).apply()
            promise.resolve(null)
        } catch (e: JSONException) {
            promise.reject("look", e.message ?: "not a JSON object")
        }
    }

    /** Whether StartJobActivity ever gave an automation app a job to start. */
    @ReactMethod
    fun startsAllowed(promise: Promise) = promise.resolve(StartJobReceiver.key(context, make = false).isNotEmpty())

    @ReactMethod
    fun revokeStarts(promise: Promise) {
        try {
            StartJobReceiver.revoke(context)
            promise.resolve(null)
        } catch (e: IOException) {
            promise.reject("start-job", e.message ?: "could not take the permissions back")
        }
    }

    // Non-null parameters, as React Native's interface declares them; nullable
    // ones would override nothing.
    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == FILE_REQUEST) {
            val waiting = choosing ?: return
            choosing = null
            val uri = data?.data
            if (resultCode != Activity.RESULT_OK || uri == null) {
                waiting.resolve(null)
                return
            }
            // A file from a cloud app can take a while to arrive.
            Thread {
                try {
                    waiting.resolve(readPicked(uri))
                } catch (e: Exception) {
                    waiting.reject("backup", e.message ?: "could not read the file")
                }
            }.start()
            return
        }
        if (requestCode == SAVE_REQUEST) {
            val (bytes, waiting) = saving ?: return
            saving = null
            val uri = data?.data
            if (resultCode != Activity.RESULT_OK || uri == null) {
                waiting.resolve(null)
                return
            }
            // The engine may still be building the zip, and a cloud app's folder can be slow.
            Thread {
                try {
                    writeWhole(
                        bytes,
                        write = { write(uri, it) },
                        remove = { DocumentsContract.deleteDocument(context.contentResolver, uri) },
                        empty = { write(uri, ByteArray(0)) },
                    )
                } catch (e: Exception) {
                    waiting.reject("save", e.message ?: "could not write the file")
                    return@Thread
                }
                val name = try {
                    nameOf(uri)
                } catch (_: Exception) {
                    // The file is written, so a name that cannot be read is no failure.
                    uri.lastPathSegment ?: uri.toString()
                }
                waiting.resolve(name)
            }.start()
            return
        }
        if (requestCode == PICK_REQUEST) {
            val waiting = picking ?: return
            picking = null
            // Starting the engine over waits for it, which the main thread must not.
            Thread {
                try {
                    if (resultCode == Activity.RESULT_OK && data != null) Docs.add(context, data)
                    waiting.resolve(foldersToJs())
                } catch (e: Exception) {
                    waiting.reject("folder", e.message ?: "could not keep the folder")
                }
            }.start()
            return
        }
        if (requestCode != UNLOCK_REQUEST) return
        val waiting = pending ?: return
        pending = null
        waiting.resolve(resultCode == Activity.RESULT_OK)
    }

    override fun onNewIntent(intent: Intent) {}

    companion object {
        /** The event src/systemAccent.ts listens to for a new palette. */
        const val ACCENT_EVENT = "systemAccentChanged"

        /** The event src/lockScreen.tsx listens to for a finger or a face the phone does not know. */
        private const val LOCK_REFUSED_EVENT = "lockRefused"

        /** ClipDescription.EXTRA_IS_SENSITIVE, which has a name only since Android 13. */
        private const val EXTRA_IS_SENSITIVE = "android.content.extra.IS_SENSITIVE"
        private const val UNLOCK_REQUEST = 8422
        private const val PICK_REQUEST = 8425
        private const val FILE_REQUEST = 8426
        private const val SAVE_REQUEST = 8427

        /** In bytes, per log. Both together stay well inside what Android's share sheet takes. */
        private const val LOG_TAIL = 24 * 1024
    }

    private var pending: Promise? = null

    private var picking: Promise? = null

    private var choosing: Promise? = null

    /** What goes into the place the picker gives, and who hears how it went. */
    private var saving: Pair<() -> ByteArray, Promise>? = null
}
