package arrowloop.halleluja.design

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.os.Build
import android.provider.Settings
import android.util.Log
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Collections
import java.util.TimeZone
import java.util.concurrent.TimeUnit
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * Starts, probes and stops the engine process, the same binary the container
 * and the desktop build run.
 */
object Engine {

    private const val TAG = "ArrowLoop"

    private const val SIGTERM = 15

    /**
     * Loopback only, so the engine is not reachable from the network the phone
     * is on. Every other app on the phone can still reach loopback, which is
     * what the token is for.
     */
    val ADDRESS = "127.0.0.1:${BuildConfig.ENGINE_PORT}"
    val ORIGIN = "http://$ADDRESS"

    /** The headers the engine checks; see internal/web/guard.go. */
    private const val TOKEN_HEADER = "X-ArrowLoop-Token"
    private const val CHALLENGE_HEADER = "X-ArrowLoop-Challenge"
    private const val PROOF_HEADER = "X-ArrowLoop-Proof"

    @Volatile
    private var process: Process? = null

    /**
     * Engines this process sent SIGTERM. One still starting up has no handler
     * for it yet and dies of it, which is no failure when the app asked.
     */
    private val asked: MutableSet<Process> = Collections.synchronizedSet(HashSet())

    /** Counts the stops, so a restart that waited through one does not bring the engine back. */
    private var stops = 0

    @Volatile
    private var token: String? = null

    private fun randomHex(bytes: Int): String =
        ByteArray(bytes).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }

    private fun tokenFile(context: Context) = File(context.filesDir, "engine.token")

    /**
     * The secret the engine wants on every request, so that no other app can
     * drive it. It is kept in the app's private files, because an engine left
     * running by an earlier process of this app still holds the one it was
     * started with.
     */
    @Synchronized
    fun token(context: Context): String {
        token?.let { return it }
        val kept = try {
            tokenFile(context).readText().trim()
        } catch (_: Exception) {
            ""
        }
        return kept.ifEmpty { renewToken(context) }
    }

    /** Draws a new token, so one that leaked dies with the engine it was drawn for. */
    @Synchronized
    private fun renewToken(context: Context): String {
        val value = randomHex(32)
        tokenFile(context).writeText(value)
        token = value
        return value
    }

    /** Opens a connection to the engine that carries the token. */
    fun connect(context: Context, path: String): HttpURLConnection =
        (URL("$ORIGIN$path").openConnection() as HttpURLConnection).apply {
            setRequestProperty(TOKEN_HEADER, token(context))
        }

    @Volatile
    private var following: ConnectivityManager.NetworkCallback? = null

    /** The active network's nameservers, which the engine reads on every lookup. */
    private fun nameserverFile(context: Context) = File(home(context), "nameservers")

    /**
     * Keeps the nameserver file on the network the phone is on. An
     * engine started on Wi-Fi would otherwise keep asking the router at home
     * after the phone has left it, and every lookup would time out.
     */
    @Synchronized
    private fun followNameservers(caller: Context) {
        if (following != null) return
        val context = caller.applicationContext
        try {
            val manager = context.getSystemService(ConnectivityManager::class.java) ?: return
            // The callback reports the current network too, but only after the
            // engine may already have made its first lookup.
            writeNameservers(context, manager.activeNetwork?.let { manager.getLinkProperties(it) })
            val callback = object : ConnectivityManager.NetworkCallback() {
                override fun onLinkPropertiesChanged(network: Network, links: LinkProperties) =
                    writeNameservers(context, links)
            }
            manager.registerDefaultNetworkCallback(callback)
            following = callback
        } catch (e: Exception) {
            Log.w(TAG, "could not follow the network's nameservers: ${e.javaClass.simpleName}")
        }
    }

    /**
     * Writes the nameservers, if Android names any. With none the last list
     * stays, rather than a guessed public resolver.
     */
    private fun writeNameservers(context: Context, links: LinkProperties?) {
        val list = links?.dnsServers?.mapNotNull { it.hostAddress }?.filter { it.isNotBlank() }
        if (list.isNullOrEmpty()) return
        try {
            val file = nameserverFile(context)
            val next = File(file.parentFile, "${file.name}.new")
            next.writeText(list.joinToString(","))
            // Renamed into place, so the engine never reads half a list.
            if (!next.renameTo(file)) Log.w(TAG, "could not replace the nameserver file")
        } catch (e: Exception) {
            Log.w(TAG, "could not write the nameservers: ${e.javaClass.simpleName}")
        }
    }

    /**
     * The engine binary. Android 10 and later refuse to execute files from an
     * app's data directory, so it ships in the native library directory, which
     * only accepts files named `lib*.so`.
     */
    fun binary(context: Context): File =
        File(context.applicationInfo.nativeLibraryDir, "libarrowloop.so")

    /** The engine's folder for its configuration, state and log. */
    fun home(context: Context): File =
        File(context.filesDir, "engine").apply { mkdirs() }

    private fun config(context: Context): File = File(home(context), "arrowloop.json")

    /**
     * The name the phone goes by in Android's settings, else its maker and
     * model. The engine would otherwise go by its hostname, which on Android is
     * always "localhost".
     */
    private fun deviceName(context: Context): String {
        val given = Settings.Global.getString(context.contentResolver, Settings.Global.DEVICE_NAME)
        if (!given.isNullOrBlank()) return given.trim()
        val maker = Build.MANUFACTURER.trim().replaceFirstChar { it.titlecase() }
        val model = Build.MODEL.trim()
        return if (model.startsWith(maker, ignoreCase = true)) model else "$maker $model"
    }

    /** Writes a configuration with no jobs if there is none yet. */
    fun ensureConfig(context: Context) {
        val file = config(context)
        if (file.exists() && file.length() > 0) return
        file.writeText("""{"jobs":[]}""")
        Log.i(TAG, "wrote a starting configuration at ${file.absolutePath}")
    }

    /**
     * Reports whether the started process is still running, which tells a
     * crash from a slow start when the log is empty.
     */
    fun alive(): Boolean = process?.isAlive == true

    /**
     * Reports whether our engine answers over HTTP, rather than merely being
     * spawned. Another app could have taken the port first, so the answer has
     * to prove it knows the token, and the probe does not send the token to
     * whoever is listening.
     */
    fun answers(context: Context, timeoutMs: Int = 1500): Boolean = try {
        val challenge = randomHex(16)
        val connection = URL("$ORIGIN/api/capabilities").openConnection() as HttpURLConnection
        connection.connectTimeout = timeoutMs
        connection.readTimeout = timeoutMs
        connection.requestMethod = "GET"
        connection.setRequestProperty(CHALLENGE_HEADER, challenge)
        connection.responseCode
        val proof = connection.getHeaderField(PROOF_HEADER)
        connection.disconnect()
        proof != null && MessageDigest.isEqual(proof.toByteArray(), proofOf(token(context), challenge).toByteArray())
    } catch (_: Exception) {
        false
    }

    /** Waits up to thirty seconds for our engine to answer, and reports whether it did. */
    fun awaitAnswer(context: Context): Boolean {
        repeat(60) {
            if (answers(context, 1000)) return true
            Thread.sleep(500)
        }
        return false
    }

    private fun proofOf(token: String, challenge: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(token.toByteArray(), "HmacSHA256"))
        return mac.doFinal(challenge.toByteArray()).joinToString("") { "%02x".format(it) }
    }

    /**
     * Writes a line to the engine log as well as logcat, since the trouble
     * screen shows the engine log and nobody holding the phone can read logcat.
     */
    private fun note(context: Context, line: String) {
        try {
            File(home(context), "engine.log").appendText(line + "\n")
        } catch (_: Exception) {
            // The files directory is unwritable; logcat still gets the line.
        }
        Log.i(TAG, line)
    }

    /**
     * Starts the engine unless it is already running, and reports whether this
     * call started it. The screens and the wake-up service both start it, and
     * only the caller that started it may stop it.
     */
    fun start(context: Context): Boolean {
        awaitStopped()
        return launch(context)
    }

    /**
     * Waits for the engines sent SIGTERM. One stopped a moment ago answers
     * until its runs have wound down, and would be taken for one that goes on
     * running. Waited for outside the lock, so stop stays quick on the main
     * thread.
     */
    private fun awaitStopped() = synchronized(asked) { asked.toList() }.forEach(::awaitExit)

    @Synchronized
    private fun launch(context: Context): Boolean {
        // Before the checks below, since an engine an earlier process of this
        // app left running reads the same files.
        followNameservers(context)
        Storage.check(context)
        // The process handle is checked first: the two callers arrive
        // milliseconds apart, and a freshly spawned engine has not bound its
        // port yet, so the HTTP probe alone would start a second engine. The
        // probe still catches an engine left running by an earlier process of
        // this app.
        process?.let {
            if (it.isAlive) {
                Log.i(TAG, "engine already started by this app, not starting a second")
                return false
            }
        }
        if (answers(context)) {
            Log.i(TAG, "engine already answering on $ADDRESS")
            return false
        }
        // The log of the start before stays, since an engine Android killed
        // along with the app wrote its last lines there.
        try {
            val last = File(home(context), "engine.log")
            if (last.length() > 0) last.renameTo(File(home(context), "engine.previous.log"))
            last.writeText("")
        } catch (_: Exception) {
        }
        val binary = binary(context)
        if (!binary.exists()) {
            note(context, "no engine at ${binary.absolutePath}; this build shipped without one")
            return false
        }
        // The installer puts the binary in a folder named after its ABI, which
        // tells an emulator run from a phone run in the log.
        val builtFor = binary.parentFile?.name ?: "?"
        note(
            context,
            "starting ${binary.name} built for ${builtFor}, ${binary.length()} bytes, " +
                "executable=${binary.canExecute()}, device=${Build.SUPPORTED_ABIS.joinToString(",")}",
        )
        ensureConfig(context)

        val log = File(home(context), "engine.log")
        val builder = ProcessBuilder(engineCommand(binary.absolutePath, config(context).absolutePath, screens))
        builder.directory(home(context))
        builder.environment()["ARROWLOOP_ADDR"] = ADDRESS
        builder.environment()["ARROWLOOP_APP_TOKEN"] = renewToken(context)
        builder.environment().putAll(AppKey.environment(context) { note(context, it) })
        // rclone needs a HOME inside this app. It is the folder above the engine's
        // own, because a configuration folder that is also HOME is not kept from
        // the jobs as a whole.
        builder.environment()["HOME"] = context.filesDir.absolutePath
        builder.environment()["TMPDIR"] = context.cacheDir.absolutePath
        // Go cannot find either on Android: there is no /usr/share/zoneinfo, so
        // without TZ the engine runs in UTC, and no /etc/resolv.conf, so every
        // lookup goes to a resolver on localhost that does not exist. See
        // cmd/arrowloop/android.go.
        builder.environment()["TZ"] = TimeZone.getDefault().id
        builder.environment()["ARROWLOOP_DNS_FILE"] = nameserverFile(context).absolutePath
        builder.environment()["ARROWLOOP_FILE_ACCESS"] = Storage.accessFile(context).absolutePath
        builder.environment()["ARROWLOOP_VOLUMES_FILE"] = Storage.volumesFile(context).absolutePath
        builder.environment()["ARROWLOOP_DEVICE_NAME"] = deviceName(context)
        // The engine cannot ask Android itself, see internal/hostos/hostos_linux.go.
        builder.environment()["HOST_OS"] = "Android ${Build.VERSION.RELEASE}"
        // The phone reports runs through Android's notifications alone, so the
        // engine skips the message channels and Healthchecks checks its
        // configuration may hold. See internal/daemon/notify.go.
        builder.environment()["ARROWLOOP_NO_CHANNELS"] = "1"
        // Without these the engine takes the Android target away again.
        builder.environment().putAll(AppData.environment(context))
        builder.environment().putAll(Docs.environment(context))
        builder.environment().putAll(Gallery.environment(context))
        val authorities = Authorities.environment(context)
        if (authorities.isNotEmpty()) {
            note(context, "trusting the certificate authorities installed in Android's settings")
        }
        builder.environment().putAll(authorities)
        builder.redirectErrorStream(true)
        builder.redirectOutput(ProcessBuilder.Redirect.appendTo(log))

        process = try {
            builder.start()
        } catch (e: Exception) {
            note(context, "the engine would not start: ${e.javaClass.simpleName}: ${e.message}")
            null
        }

        // Logs the exit code, since an engine killed by a signal writes nothing
        // itself.
        val started = process ?: return false
        Thread {
            val code = try {
                started.waitFor()
            } catch (_: InterruptedException) {
                return@Thread
            }
            val stopped = asked.remove(started) && code == 128 + SIGTERM
            if (code != 0 && !stopped) {
                // Above 128 the code names the signal: 139 is SIGSEGV, 159 is
                // SIGSYS, which Android's seccomp filter sends.
                val why = if (code > 128) " (killed by signal ${code - 128})" else ""
                note(context, "the engine exited with code $code$why")
            }
        }.apply { isDaemon = true }.start()
        return true
    }

    /**
     * Sends SIGTERM, on which the engine finishes the row it is writing and
     * closes its databases.
     */
    @Synchronized
    fun stop() {
        process?.let {
            asked.add(it)
            it.destroy()
        }
        process = null
        stops++
        AppData.stop()
    }

    /**
     * Starts the engine over, so it reads its environment again. Only an
     * engine this process started can be; any other picks the change up when
     * it next starts.
     */
    fun restart(context: Context) {
        val since = synchronized(this) {
            val old = process ?: return
            asked.add(old)
            old.destroy()
            process = null
            stops
        }
        awaitStopped()
        synchronized(this) { if (stops == since) launch(context) }
    }

    /**
     * Set while the screens use the engine, so a wake-up that started it
     * leaves it running for them when its run is over.
     */
    @Volatile
    var screens = false
}

/**
 * The engine's command line. A wake-up asks for the due jobs as soon as the
 * engine answers and stops it when they are done, so the engine leaves the
 * runs at start to the screens: one it started for itself would be cut off.
 */
internal fun engineCommand(binary: String, config: String, forScreens: Boolean): List<String> {
    val command = listOf(binary, "web", "-config", config)
    return if (forScreens) command else command + "-no-start-runs"
}

/**
 * Waits for an engine sent SIGTERM to exit, and kills one that takes longer
 * than its runs get to wind down (shutdownGrace in internal/cli/cmd_web.go).
 */
internal fun awaitExit(engine: Process) {
    if (!engine.waitFor(10, TimeUnit.SECONDS)) {
        engine.destroyForcibly()
        engine.waitFor()
    }
}
