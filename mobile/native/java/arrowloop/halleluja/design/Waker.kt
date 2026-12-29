package arrowloop.halleluja.design

import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.PersistableBundle
import android.provider.MediaStore
import android.util.Log
import java.io.File
import java.io.IOException

/**
 * Registers the Android jobs that wake the app, so no foreground service and
 * no permanent notification are needed. The timer fires every fifteen
 * minutes and the engine decides from its own cron expressions which jobs are
 * due. The content trigger fires when the media store changes, such as when
 * the camera takes a photo, and runs the watching jobs whose folder holds
 * what changed as well. The check of files has a job of its own, for a phone
 * that charges on an unmetered network.
 */
object Waker {

    private const val TAG = "ArrowLoop"

    /** Fixed ids, so re-arming replaces the jobs rather than adding more. */
    const val TIMER = 1
    const val WATCH = 2
    const val CHECK = 3

    /** The first of a range of ids, one per job an automation app asked to start. */
    private const val START = 0x1000

    /** The id each job's deferred start is scheduled under, by job. */
    private const val START_IDS = "startIds"

    /** The extra naming the job to start, by id or StartJob.ALL. */
    const val START_JOB = "job"

    /** Android's minimum period; a shorter one is rounded up to this. */
    private const val EVERY_MS = 15L * 60L * 1000L

    /** How often a charging phone asks whether a check is due, which takes a start of the engine. */
    private const val CHECK_EVERY_MS = 60L * 60L * 1000L

    /**
     * The pause before a check Android stopped goes on. It grows by itself with
     * each stop, and doubling, the default, would leave hours between the parts
     * of a long check.
     */
    private const val CHECK_PAUSE_MS = 30L * 1000L

    /**
     * Lets a burst of changes settle before running, since a camera writes a
     * photo and its thumbnail as two notifications.
     */
    private const val SETTLE_MS = 30L * 1000L
    private const val SETTLE_MAX_MS = 5L * 60L * 1000L

    fun arm(context: Context) {
        val scheduler = context.getSystemService(JobScheduler::class.java) ?: return
        val service = ComponentName(context, SyncJobService::class.java)

        scheduler.schedule(
            JobInfo.Builder(TIMER, service)
                .setPeriodic(EVERY_MS)
                // No charging or network constraints: the engine enforces the
                // person's own conditions, and a second check here could
                // disagree with it and keep the schedule from ever firing.
                .setPersisted(true)
                .build(),
        )
        watch(context)
        check(context)
        Log.i(TAG, "waking armed: every ${EVERY_MS / 60000} minutes, and when the camera writes")
    }

    /**
     * Schedules the content trigger. It fires once, so SyncJobService calls
     * this again each time it does.
     */
    fun watch(context: Context) {
        val scheduler = context.getSystemService(JobScheduler::class.java) ?: return
        val service = ComponentName(context, SyncJobService::class.java)
        scheduler.schedule(
            JobInfo.Builder(WATCH, service)
                .addTriggerContentUri(
                    JobInfo.TriggerContentUri(
                        MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                        JobInfo.TriggerContentUri.FLAG_NOTIFY_FOR_DESCENDANTS,
                    ),
                )
                .addTriggerContentUri(
                    JobInfo.TriggerContentUri(
                        MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
                        JobInfo.TriggerContentUri.FLAG_NOTIFY_FOR_DESCENDANTS,
                    ),
                )
                .setTriggerContentUpdateDelay(SETTLE_MS)
                .setTriggerContentMaxDelay(SETTLE_MAX_MS)
                // Changes seen while the last wake-up ran carry over to this
                // trigger and fire it at once, past the settle delay, so a
                // burst of photos would wake the phone for each few of them.
                .setMinimumLatency(SETTLE_MS)
                // Android cannot persist a content-triggered job, so
                // BootReceiver arms it again after a reboot.
                .build(),
        )
    }

    /** Schedules the check of files unless it is already, since scheduling it again would stop one under way. */
    fun check(context: Context) {
        val scheduler = context.getSystemService(JobScheduler::class.java) ?: return
        if (scheduler.getPendingJob(CHECK) != null) return
        scheduler.schedule(
            JobInfo.Builder(CHECK, ComponentName(context, SyncJobService::class.java))
                .setPeriodic(CHECK_EVERY_MS)
                .setRequiresCharging(true)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED)
                .setBackoffCriteria(CHECK_PAUSE_MS, JobInfo.BACKOFF_POLICY_LINEAR)
                .setPersisted(true)
                .build(),
        )
    }

    /**
     * What a content trigger's wake-up knows of the change: where each row
     * Android listed lies. Without a list, which Android leaves out when there
     * were too many changes, every watching job runs. A deleted row is gone
     * from the store before it can be asked, so the engine looks for such a
     * change in the folders themselves.
     */
    fun change(context: Context, uris: Array<Uri>?): MediaChange {
        if (uris.isNullOrEmpty()) return MediaChange()
        val primary = Environment.getExternalStorageDirectory().absolutePath
        val columns = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            arrayOf(DATA, MediaStore.MediaColumns.VOLUME_NAME, MediaStore.MediaColumns.RELATIVE_PATH, DISPLAY_NAME)
        } else {
            arrayOf(DATA, DISPLAY_NAME)
        }
        val paths = mutableListOf<String>()
        var unresolved = false
        for (uri in uris) {
            // A change to a whole collection names no row.
            val path = if (uri.lastPathSegment?.toLongOrNull() == null) null else try {
                context.contentResolver.query(uri, columns, null, null, null)?.use { row ->
                    if (!row.moveToFirst()) null
                    else mediaPath(
                        row.text(DATA),
                        row.text(MediaStore.MediaColumns.VOLUME_NAME),
                        row.text(MediaStore.MediaColumns.RELATIVE_PATH),
                        row.text(DISPLAY_NAME),
                        primary,
                    )
                }
            } catch (e: RuntimeException) {
                Log.w(TAG, "could not look up $uri: ${e.message}")
                null
            }
            if (path == null) unresolved = true else paths += path
        }
        return MediaChange(paths, unresolved)
    }

    @Suppress("DEPRECATION")
    private const val DATA = MediaStore.MediaColumns.DATA
    private const val DISPLAY_NAME = MediaStore.MediaColumns.DISPLAY_NAME

    private fun Cursor.text(column: String): String? =
        getColumnIndex(column).takeIf { it >= 0 }?.let { if (isNull(it)) null else getString(it) }

    /**
     * Schedules a start an automation app asked for when Android refused the
     * foreground service. Expedited from Android 12 on, so it goes as soon as
     * Android allows, and one id per job, so asking twice starts it once.
     */
    @Synchronized
    fun startJob(context: Context, job: String) {
        val scheduler = context.getSystemService(JobScheduler::class.java) ?: return
        val service = ComponentName(context, SyncJobService::class.java)
        val extras = PersistableBundle().apply { putString(START_JOB, job) }
        val ids = context.getSharedPreferences(START_IDS, Context.MODE_PRIVATE)
        val known = ids.all.mapNotNull { (asked, id) -> (id as? Int)?.let { asked to it } }.toMap()
        val id = startId(known, job)
        if (job !in known) ids.edit().putInt(job, id).apply()
        fun builder() = JobInfo.Builder(id, service).setExtras(extras)
        // Android refuses an expedited job once the app's quota for them is
        // spent, and some versions one without any condition. The plain job
        // then needs a deadline, which an expedited one may not have.
        val fast = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && try {
            scheduler.schedule(builder().setExpedited(true).build()) == JobScheduler.RESULT_SUCCESS
        } catch (_: IllegalArgumentException) {
            false
        }
        if (fast) return
        try {
            scheduler.schedule(builder().setOverrideDeadline(0).build())
        } catch (e: RuntimeException) {
            // Android limits how many jobs an app may schedule; the start is lost.
            Log.w(TAG, "could not schedule the start of $job: ${e.message}")
        }
    }

    /**
     * Arms the wake-ups while the configuration has a job, and disarms them
     * once it has none: every wake-up starts the engine in the foreground,
     * which without a job is battery spent on nothing. A timer already armed
     * is left as it is, since scheduling it again starts its period over; the
     * content trigger does not survive a reboot.
     */
    fun follow(context: Context) {
        val scheduler = context.getSystemService(JobScheduler::class.java) ?: return
        val jobs = try {
            hasJobs(File(Engine.home(context), "arrowloop.json").readText())
        } catch (_: IOException) {
            false
        }
        if (!jobs) return disarm(context)
        if (scheduler.getPendingJob(TIMER) == null) return arm(context)
        if (scheduler.getPendingJob(WATCH) == null) watch(context)
        check(context)
    }

    /**
     * The id job's deferred start goes under: the one it had before, else the
     * next free one. Scheduling under an id in use replaces that job, so no
     * two jobs may share one.
     */
    internal fun startId(known: Map<String, Int>, job: String): Int =
        known[job] ?: ((known.values.maxOrNull() ?: (START - 1)) + 1)

    fun disarm(context: Context) {
        val scheduler = context.getSystemService(JobScheduler::class.java) ?: return
        scheduler.cancel(TIMER)
        scheduler.cancel(WATCH)
        scheduler.cancel(CHECK)
        Log.i(TAG, "waking disarmed")
    }
}

/**
 * Reports whether the engine's configuration holds a job: a jobs list that
 * starts with an object. A text search rather than a parse, since a broadcast
 * receiver has only seconds to run; a group lists its jobs by id, as strings.
 */
internal fun hasJobs(config: String): Boolean = Regex(""""jobs"\s*:\s*\[\s*\{""").containsMatchIn(config)
