package arrowloop.halleluja.design

import java.io.IOException
import java.net.HttpURLConnection

/**
 * The checks of files one wake-up makes. The engine checks a job for as long as
 * the request for it stays open, and goes on where it was at the next one.
 */
internal class DueChecks {

    @Volatile
    private var stopped = false

    @Volatile
    private var open: HttpURLConnection? = null

    /**
     * Makes one check after another until none is due. The engine names no job
     * during a run, which ends the check it comes upon, so this rests until the
     * run is over.
     */
    fun work(due: () -> Boolean, busy: () -> Boolean, make: () -> Unit, rest: () -> Unit) {
        while (!stopped) {
            when {
                due() -> make()
                busy() -> rest()
                else -> return
            }
        }
    }

    /**
     * Asks for a check over call and returns the engine's answer once it is
     * over, or null when it was stopped. The request has no body: Go watches
     * for a closed connection only once the body has been read, and the engine
     * does not read this one.
     */
    fun post(call: HttpURLConnection): String? {
        call.requestMethod = "POST"
        call.setRequestProperty("Content-Type", "application/json")
        call.connectTimeout = 5000
        call.readTimeout = 0
        try {
            // Before stop can see the call, since closing one that has not
            // connected yet does nothing.
            call.connect()
            open = call
            if (stopped) return null
            return call.inputStream.bufferedReader().readText()
        } catch (e: IOException) {
            if (stopped) return null
            throw e
        } finally {
            open = null
            call.disconnect()
        }
    }

    /** Stops the check under way. The request is closed on a thread of its own, since this is called on the main one. */
    fun stop() {
        stopped = true
        open?.let { call -> Thread { call.disconnect() }.start() }
    }
}
