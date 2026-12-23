package arrowloop.halleluja.design

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.os.Build
import android.os.IBinder
import android.util.Log
import rikka.shizuku.Shizuku
import java.security.MessageDigest

private const val SHARED_NAME = "moe.shizuku.privileged.api"

/**
 * Shizuku and the forks that speak its protocol. [certificate] is the SHA-256
 * of the key that signs the releases src/shizukuChoice.ts links to.
 */
enum class ShizukuEdition(val js: String, val packageName: String, val certificate: String) {
    NEXT("next", SHARED_NAME, "06360bb800d1a117c3a22c91a58e638bcd37281cb4d644fcfac5d7238c654293"),
    SKY_BOY("skyBoy", SHARED_NAME, "19c20369132f7798b8938bf712c8bad0a57fbaad01ddc81c4e049717c3a3381e"),
    SHEVERY("shevery", "com.hamondev.shevery", "f1673c7e4ecdbaecc134dae9ffd7f8ce0815d58deb4d590d8770f7ed8cd61670"),
    PLUS("plus", "af.shizuku.plus.api", "317c5ecad91285fc0f3cfd2c91775825d57541a6db253e94b15413264d055b80"),
    ORIGINAL("original", SHARED_NAME, "268b5590e868fb08bae7e0ac413564cd1ff88f5ccff74af9dbd0dc918e30db30"),
}

private val PACKAGES = ShizukuEdition.entries.map { it.packageName }.distinct()

/**
 * An app installed under one of the package names. [certificate] is null for
 * a key no edition uses. One that does not [opens] is only a helper that a
 * fork keeps under Shizuku's name.
 */
data class ShizukuApp(val packageName: String, val label: String, val certificate: String?, val opens: Boolean) {
    val edition: ShizukuEdition?
        get() {
            if (!opens) return null
            // Without a known key only a package name that belongs to one
            // edition alone can tell.
            return ShizukuEdition.entries.firstOrNull { it.certificate == certificate }
                ?: ShizukuEdition.entries.singleOrNull { it.packageName == packageName }
        }
}

/**
 * What is installed of Shizuku. [current] is the edition that runs, or the
 * only one there is, [unknown] says that a fork the app cannot name is among
 * them, and [shared] holds the package name most editions use.
 */
class ShizukuApps(
    val editions: Set<ShizukuEdition>,
    val current: ShizukuEdition?,
    val unknown: Boolean,
    val shared: ShizukuApp?,
) {
    companion object {
        /** Sums up the [found] apps. [running] names the package that runs, and is only asked where several could. */
        fun of(found: List<ShizukuApp>, running: () -> String?): ShizukuApps {
            val managers = found.filter { it.opens }
            val current = managers.singleOrNull() ?: managers.takeIf { it.size > 1 }?.let { several ->
                val name = running()
                several.firstOrNull { it.packageName == name }
            }
            return ShizukuApps(
                editions = managers.mapNotNull { it.edition }.toSet(),
                current = current?.edition,
                unknown = managers.any { it.edition == null },
                shared = found.firstOrNull { it.packageName == SHARED_NAME },
            )
        }
    }
}

/** The package an installed APK belongs to, read from its [path]. */
internal fun shizukuPackageAt(path: String): String? = PACKAGES.firstOrNull { "/$it-" in path }

/** Finds and opens the Shizuku apps on this phone. */
object ShizukuEditions {

    private const val TAG = "ArrowLoop"

    /** The server last asked which package it runs from, and its answer. */
    private var asked: IBinder? = null
    private var runsFrom: String? = null

    fun installed(context: Context): Boolean = PACKAGES.any { launcher(context, it) != null }

    /** What is installed; [ready] says that Shizuku runs and takes commands from the app. */
    fun apps(context: Context, ready: Boolean): ShizukuApps =
        ShizukuApps.of(found(context)) { if (ready) runningPackage() else null }

    /** Opens the app of [edition], or without one whichever is installed. */
    fun open(context: Context, edition: ShizukuEdition? = null) {
        val app = if (edition == null) {
            PACKAGES.firstNotNullOfOrNull { launcher(context, it) }
        } else {
            found(context).firstOrNull { it.edition == edition }?.let { launcher(context, it.packageName) }
        }
        app?.let { context.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }

    private fun launcher(context: Context, name: String): Intent? = context.packageManager.getLaunchIntentForPackage(name)

    private fun found(context: Context): List<ShizukuApp> = PACKAGES.mapNotNull { name ->
        val packages = context.packageManager
        try {
            val label = packages.getApplicationInfo(name, 0).loadLabel(packages).toString()
            val keys = signers(packages, name).map(::sha256)
            val known = ShizukuEdition.entries.map { it.certificate }.firstOrNull { it in keys }
            ShizukuApp(name, label, known, launcher(context, name) != null)
        } catch (_: PackageManager.NameNotFoundException) {
            null
        }
    }

    private fun signers(packages: PackageManager, name: String): List<Signature> {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            @Suppress("DEPRECATION")
            return packages.getPackageInfo(name, PackageManager.GET_SIGNATURES).signatures.orEmpty().toList()
        }
        val signing = packages.getPackageInfo(name, PackageManager.GET_SIGNING_CERTIFICATES).signingInfo ?: return emptyList()
        val signers = if (signing.hasMultipleSigners()) signing.apkContentsSigners else signing.signingCertificateHistory
        return signers.orEmpty().toList()
    }

    private fun sha256(signature: Signature): String =
        MessageDigest.getInstance("SHA-256").digest(signature.toByteArray()).joinToString("") { "%02x".format(it) }

    /**
     * Shizuku's interface does not say whose server answers. Its commands
     * inherit the server's environment though, where the starter put the path
     * of the app it came from.
     */
    @Synchronized
    private fun runningPackage(): String? {
        val server = Shizuku.getBinder()
        if (server !== asked) {
            runsFrom = shizukuPackageAt(classPath())
            asked = server
        }
        return runsFrom
    }

    /**
     * Shizuku's library keeps its process start private and offers a service
     * inside Shizuku's process instead, which one short command does not need.
     * proguard-rules.pro keeps the method for the release build.
     */
    private fun classPath(): String = try {
        val start = Shizuku::class.java.getDeclaredMethod(
            "newProcess", Array<String>::class.java, Array<String>::class.java, String::class.java,
        )
        start.isAccessible = true
        val process = start.invoke(null, arrayOf("/system/bin/printenv", "CLASSPATH"), null, null) as Process
        try {
            process.inputStream.bufferedReader().readText()
        } finally {
            process.destroy()
        }
    } catch (e: Exception) {
        Log.w(TAG, "could not ask Shizuku which app it runs from: ${e.message}")
        ""
    }
}
