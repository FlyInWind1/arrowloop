package arrowloop.halleluja.design

/**
 * Who works with the engine EngineService started. A run and a check of files
 * can overlap, and whoever is through last stops it.
 */
internal class EngineUse {

    private val users = HashSet<Any>()

    /** Whether the service started the engine, rather than the screens or an earlier process. */
    private var ours = false

    @Synchronized
    fun begin(user: Any) {
        users += user
    }

    @Synchronized
    fun started() {
        ours = true
    }

    /** Takes user off, and reports whether the engine is to stop. */
    @Synchronized
    fun end(user: Any): Boolean {
        users -= user
        return users.isEmpty() && cut()
    }

    /** Reports whether the engine is to stop, whoever still works with it: that is what ends a run. */
    @Synchronized
    fun cut(): Boolean {
        users.clear()
        return ours.also { ours = false }
    }
}
