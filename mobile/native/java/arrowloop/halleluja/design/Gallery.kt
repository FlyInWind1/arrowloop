package arrowloop.halleluja.design

import android.content.Context
import android.media.MediaScannerConnection
import android.net.LocalServerSocket
import android.net.LocalSocket
import android.os.Process
import android.util.Log
import org.json.JSONArray
import org.json.JSONException
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit

/**
 * Has Android scan the files the engine wrote, moved or removed, so gallery
 * apps show them right away. A file written by path stays pending in the media
 * store until it is scanned, and only its writer sees it before then. The
 * engine names the files on a socket (see internal/mediastore).
 */
object Gallery {

    private const val TAG = "ArrowLoop"
    private const val BATCH = 50

    /** How long one batch may take. A scan Android never answers would hold up all after it. */
    private const val BATCH_SECONDS = 60L

    /** How long a wake-up stays up for the scan after its run. */
    private const val PATIENCE_SECONDS = 120L

    @Volatile
    private var server: LocalServerSocket? = null

    @Volatile
    private var last: Future<*>? = null

    private val scans: ExecutorService =
        Executors.newSingleThreadExecutor { Thread(it, "gallery").apply { isDaemon = true } }

    /** The variable that tells the engine where to name the files. */
    @Synchronized
    fun environment(context: Context): Map<String, String> {
        val name = "${context.packageName}.media"
        if (server == null) {
            server = try {
                listen(context.applicationContext, name)
            } catch (e: IOException) {
                Log.w(TAG, "gallery: cannot listen on $name: ${e.message}")
                return emptyMap()
            }
        }
        return mapOf("ARROWLOOP_MEDIA_SOCKET" to "@$name")
    }

    private fun listen(context: Context, name: String): LocalServerSocket {
        val socket = LocalServerSocket(name)
        Thread {
            while (true) {
                val conn = try {
                    socket.accept()
                } catch (e: IOException) {
                    Log.w(TAG, "gallery: ${e.message}")
                    break
                }
                try {
                    conn.use { take(context, it) }
                } catch (e: IOException) {
                    Log.w(TAG, "gallery: a message broke off: ${e.message}")
                } catch (e: JSONException) {
                    Log.w(TAG, "gallery: a message broke off: ${e.message}")
                }
            }
        }.apply { isDaemon = true }.start()
        return socket
    }

    /** Queues the files of one message. Closing the connection tells the engine they arrived. */
    private fun take(context: Context, conn: LocalSocket) {
        // Every app on the phone can reach the abstract namespace.
        if (conn.peerCredentials.uid != Process.myUid()) return
        conn.soTimeout = 5000
        val message = JSONArray(conn.inputStream.bufferedReader().readLine() ?: return)
        val paths = (0 until message.length()).map(message::getString)
        for (batch in paths.chunked(BATCH)) last = scans.submit { scan(context, batch) }
    }

    private fun scan(context: Context, paths: List<String>) {
        val left = CountDownLatch(paths.size)
        MediaScannerConnection.scanFile(context, paths.toTypedArray(), null) { _, _ -> left.countDown() }
        if (!left.await(BATCH_SECONDS, TimeUnit.SECONDS)) {
            Log.w(TAG, "gallery: ${left.count} of ${paths.size} files were not scanned in time")
        }
    }

    /** Waits for the scans still queued, since Android may stop the app once its run is over. */
    fun settle() {
        try {
            last?.get(PATIENCE_SECONDS, TimeUnit.SECONDS)
        } catch (e: Exception) {
            Log.w(TAG, "gallery: the scan did not finish: ${e.javaClass.simpleName}")
        }
    }
}
