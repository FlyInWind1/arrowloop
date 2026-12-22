package arrowloop.halleluja.design

/** What KeepAwake holds: a partial wake lock, or a stand-in in tests. */
internal interface Lock {
    val isHeld: Boolean
    fun acquire(timeoutMs: Long)
    fun release()
}

/** Whose work keeps the processor running: a wake-up's or an automation app's run, or what the screens started. */
internal enum class Holder { RUN, SCREENS }

/**
 * Keeps the processor running while EngineService has work under way. A
 * foreground service keeps the app alive but lets the phone sleep once the
 * screen is off, and the engine's timeouts only count the time it is awake, so
 * a server given a minute to answer could keep a run going until morning.
 */
internal class KeepAwake(private val lock: Lock) {

    private val holders = mutableSetOf<Holder>()

    /** Holds the lock for one of the two, once however often it is asked. */
    fun hold(holder: Holder) {
        holders.add(holder)
        if (!lock.isHeld) lock.acquire(MOST_MS)
    }

    /**
     * Lets the phone sleep again once the other holder is through too, unless
     * Android already let go at the cap.
     */
    fun drop(holder: Holder) {
        holders.remove(holder)
        if (holders.isEmpty() && lock.isHeld) lock.release()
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
