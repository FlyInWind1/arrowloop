package arrowloop.halleluja.design

/** What KeepAwake holds: a partial wake lock, or a stand-in in tests. */
internal interface Lock {
    val isHeld: Boolean
    fun acquire(timeoutMs: Long)
    fun release()
}

/**
 * Keeps the processor running while a run of EngineService is under way. A
 * foreground service keeps the app alive but lets the phone sleep once the
 * screen is off, and the engine's timeouts only count the time it is awake, so
 * a server given a minute to answer could keep a run going until morning.
 */
internal class KeepAwake(private val lock: Lock) {

    /** Holds the lock, once however often it is asked. */
    fun hold() {
        if (!lock.isHeld) lock.acquire(MOST_MS)
    }

    /** Lets the phone sleep again, unless Android already let go at the cap. */
    fun drop() {
        if (lock.isHeld) lock.release()
    }

    companion object {
        /**
         * Android 15 gives a dataSync service six hours a day and ends the
         * run after that (see EngineService.onTimeout), so no run of the
         * service outlasts it. A lock that is never dropped still ends there.
         */
        const val MOST_MS = 6L * 60L * 60L * 1000L
    }
}
