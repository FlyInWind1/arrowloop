package arrowloop.halleluja.design

/** One run or preview under way, as GET /api/working lists it. */
internal data class Work(
    val job: String,
    val preview: Boolean = false,
    /** A run waiting for another one to finish. */
    val queued: Boolean = false,
    /** "list" or "compare" while the sides are read, empty once the plan exists. */
    val stage: String = "",
    val side: String = "",
    val done: Int = 0,
    val total: Int = 0,
    /** The total is the last run's count, which this one may pass. */
    val guess: Boolean = false,
    /** The bytes a second a run moves. */
    val speed: Long = 0,
    /** The engine's own share of a run's plan, with the bytes across in files in transfer. */
    val share: Double = 0.0,
)

/**
 * How much is done, from 0 to 1, or null without a total or past a guessed
 * one. The screens work it out the same way, in web/src/lib/progressShare.ts.
 */
internal fun share(done: Int, total: Int, guess: Boolean): Double? =
    if (total <= 0 || (guess && done > total)) null else minOf(if (guess) 0.99 else 1.0, done.toDouble() / total)

/** The engine's share where it sends one, which it does for a run and not for a reading. */
internal fun share(work: Work): Double? =
    if (work.share > 0) work.share else share(work.done, work.total, work.guess)

/** What the notification is about: the first job that is not waiting for its turn. */
internal fun shown(work: List<Work>): Work? = work.firstOrNull { !it.queued } ?: work.firstOrNull()

/**
 * Files a second, over the last fifteen seconds and afresh for each key, the
 * way Pace.tsx measures them on the screens. Null until a second of counts has
 * gone by with something done.
 */
internal class Pace {
    private val samples = ArrayDeque<Pair<Long, Int>>()
    private var key = ""

    fun add(at: Long, key: String, done: Int): Double? {
        if (key != this.key) {
            this.key = key
            samples.clear()
        }
        samples.addLast(at to done)
        while (at - samples.first().first > WINDOW_MS) samples.removeFirst()
        val (from, before) = samples.first()
        val span = (at - from) / 1000.0
        val moved = done - before
        return if (span >= 1 && moved > 0) moved / span else null
    }

    private companion object {
        const val WINDOW_MS = 15_000L
    }
}
