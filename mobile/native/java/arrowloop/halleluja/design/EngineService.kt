package arrowloop.halleluja.design

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Binder
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.text.format.DateUtils
import android.text.format.Formatter
import android.util.Log
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import androidx.core.app.NotificationCompat
import java.io.IOException
import java.io.OutputStreamWriter
import java.text.NumberFormat
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Runs the engine for one scheduled wake-up, or for a start an automation app
 * asked for (see StartJob), and stops when the run is over, so its required
 * foreground notification lasts only as long as the copying. While the app is
 * visible the engine runs as its plain child process (see EngineModule.start),
 * and the screens use this service only to keep a run or a preview they
 * started going after they are left. The service type is dataSync, which
 * Android 14 caps at six hours a day.
 */
class EngineService : Service() {

    /** Whether a run is under way. Only its wrap-up clears this. */
    private val running = AtomicBoolean(false)

    /** Whether Android stopped the job this run was going on in. */
    @Volatile
    private var cut = false

    /** Whether the person stopped the run, on the notification or in Settings. */
    @Volatile
    private var stopped = false

    /** Whether the service is up to keep a run the screens started on the network. */
    private val guarding = AtomicBoolean(false)

    /** Whether a thread keeps the notification of a wake-up's run in step with it. */
    private val ticking = AtomicBoolean(false)

    /** The checks of files the last wake-up for them makes. Used on the main thread only. */
    private var checks: DueChecks? = null

    /** What automation apps asked to start, by job id or StartJob.ALL, for the run to take on. */
    private val asked = ConcurrentLinkedQueue<String>()

    private val main = Handler(Looper.getMainLooper())

    /** Keeps the processor running while a run is under way, screen off or not. Used on the main thread only. */
    private val awake by lazy { KeepAwake(partialWakeLock(this)) }

    override fun onBind(intent: Intent?): IBinder = Run()

    override fun onCreate() {
        super.onCreate()
        channels(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopped = true
                asked.clear()
                guarding.set(false)
                cutEngine()
                finish()
                return START_NOT_STICKY
            }
            ACTION_RELEASE -> {
                unguard()
                return START_NOT_STICKY
            }
            ACTION_START -> intent?.getStringExtra(EXTRA_JOB)?.let(asked::add)
        }
        val forScreens = intent?.action == ACTION_GUARD
        val change = if (intent?.action == ACTION_CHANGED) {
            MediaChange(intent.getStringArrayListExtra(EXTRA_PATHS).orEmpty(), intent.getBooleanExtra(EXTRA_UNRESOLVED, false))
        } else {
            null
        }
        val wake = intent?.action == null || change != null

        // Before any work: a foreground service that does not call
        // startForeground within a few seconds is killed.
        try {
            startForeground(
                NOTIFICATION_ID,
                notification(stoppable = !forScreens && !guarding.get()),
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                else 0,
            )
        } catch (e: IllegalStateException) {
            // Android 15 refuses once the day's six hours of dataSync are used
            // up, until the app is opened again. The wake-up is skipped; the
            // next one after that runs whatever is due.
            Log.w(TAG, "woke and could not start: ${e.message}")
            // A start an automation app asked for goes the way of the wake-up.
            intent?.getStringExtra(EXTRA_JOB)?.let(asked::remove)
            stopSelf()
            return START_NOT_STICKY
        }

        if (forScreens) {
            guard()
            return START_NOT_STICKY
        }

        if (!begin(wake, change)) {
            Log.i(TAG, if (wake) "woke during a run, leaving it to finish" else "asked to start a job during a run, which takes it on")
        }

        // Waker brings the service back; restarting itself would only bring
        // back the notification.
        return START_NOT_STICKY
    }

    /**
     * Starts a run on its own thread and calls then when it is over. While a
     * run is under way it starts nothing and returns false: the jobs keep
     * firing while a long run copies, and a second run would only find every
     * job claimed and stop the service under the first.
     */
    private fun begin(wake: Boolean, change: MediaChange? = null, then: () -> Unit = {}): Boolean {
        if (!running.compareAndSet(false, true)) return false
        awake.hold(Holder.RUN)
        go(wake, change, then)
        tick()
        return true
    }

    /**
     * Keeps the notification in step with the run once a second, for as long
     * as one is under way. A guard does the same for the runs the screens
     * started, so this one rests while a guard is up.
     */
    private fun tick() {
        if (!ticking.compareAndSet(false, true)) return
        Thread {
            val pace = Pace()
            do {
                while (running.get()) {
                    if (!guarding.get()) working(this)?.let { show(it, pace) }
                    Thread.sleep(TICK_MS)
                }
                ticking.set(false)
                // A run that began while this loop ended started no thread of its own.
            } while (running.get() && ticking.compareAndSet(false, true))
        }.start()
    }

    /** Does the run under way on a thread of its own, starting the engine again if a stop took it. */
    private fun go(wake: Boolean, change: MediaChange?, then: () -> Unit) {
        cut = false
        stopped = false
        use.begin(this)

        // The run conditions matter most when no screen is open.
        Device.watch(this)
        // Engine.start probes the port, which Android refuses on the main
        // thread, and a failed probe would start a second engine.
        Thread {
            if (Engine.start(this)) use.started()
            val failed = !work(wake, change)
            Gallery.settle()
            // On the main thread, where the starts arrive: one asked for
            // after the run last looked is either taken on there, or finds
            // no run under way and begins its own.
            main.post { wrapUp(then, failed) }
        }.start()
    }

    /**
     * Stays in the foreground for as long as the engine is in a run or works
     * out a preview, and keeps the notification in step with it. Android 16
     * takes the network from an app a few seconds after it leaves the screen
     * unless it holds a foreground service, which would end a run started by
     * hand in the middle, and freezes the app once the screen is off, which
     * would hold a preview where it is.
     */
    private fun guard() {
        if (!guarding.compareAndSet(false, true)) return
        awake.hold(Holder.SCREENS)
        Log.i(TAG, "keeping the run from the screens in the foreground")
        Thread {
            val pace = Pace()
            while (guarding.get()) {
                val now = working(this)
                if (now.isNullOrEmpty()) break
                show(now, pace)
                Thread.sleep(TICK_MS)
            }
            Gallery.settle()
            main.post { unguard() }
        }.start()
    }

    /** Replaces the foreground notification with one about what is under way, if anything is. */
    private fun show(work: List<Work>, pace: Pace) {
        val first = shown(work) ?: return
        // Once work moves the side changes with every file, so it marks a
        // stage only while the sides are read.
        val stage = if (first.stage.isEmpty()) "" else "${first.stage} ${first.side}"
        val rate = pace.add(System.currentTimeMillis(), "${first.job} ${first.preview} $stage", first.done)
        try {
            getSystemService(NotificationManager::class.java)
                .notify(NOTIFICATION_ID, notification(stoppable = !guarding.get(), work = work, rate = rate))
        } catch (_: SecurityException) {
            // Notifications were refused; the work goes on without them.
        }
    }

    /** Ends the guard, and the service with it unless a wake-up's run is under way. */
    private fun unguard() {
        if (guarding.getAndSet(false)) Log.i(TAG, "done keeping the run in the foreground")
        awake.drop(Holder.SCREENS)
        if (running.get()) return
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    /**
     * Lets SyncJobService run a wake-up inside its job when Android will not
     * start this service in the foreground. Such a run has no notification and
     * ends when Android stops the job.
     */
    inner class Run : Binder() {
        /** Calls done when the run is over, or at once while another is under way. */
        fun start(change: MediaChange?, done: () -> Unit) {
            if (!begin(wake = true, change = change, then = done)) done()
        }

        /** Starts a job an automation app asked for, which a run under way takes on. */
        fun startJob(job: String, done: () -> Unit) {
            asked.add(job)
            if (!begin(wake = false, then = done)) done()
        }

        /** Ends the run because Android is stopping the job. */
        fun stop() {
            cut = true
            asked.clear()
            cutEngine()
        }

        /** Makes the checks of files that are due, and calls done when they are over. */
        fun check(done: () -> Unit) = this@EngineService.check(done)

        /** Ends the check under way because Android is stopping the job. A run goes on. */
        fun stopCheck() {
            val now = checks ?: return
            now.stop()
            leaveEngine(now)
        }
    }

    /**
     * Makes the checks of files that are due inside the job that bound the
     * service. They need no notification: the job keeps the phone awake and on
     * the network, and a check Android stops goes on in the next one.
     */
    private fun check(done: () -> Unit) {
        val now = DueChecks()
        checks = now
        use.begin(now)
        Device.watch(this)
        Thread {
            if (Engine.start(this)) use.started()
            try {
                waitForEngine()
                Device.awaitUnblocked(this)
                // A check waits for the run conditions as a run does, and an
                // engine just started has not heard of them.
                if (Device.reportNow(this)) {
                    now.work(
                        due = ::checkDue,
                        busy = { !working(this).isNullOrEmpty() },
                        make = { now.post(Engine.connect(this, CHECK_DUE))?.let { foundIn(JSONObject(it)).forEach(::tellFound) } },
                        rest = { Thread.sleep(GUARD_EVERY_MS) },
                    )
                }
            } catch (e: Exception) {
                // Nobody waits for a check, and the next wake-up tries again.
                Log.w(TAG, "could not check the files: ${e.javaClass.simpleName} ${e.message}")
            }
            main.post {
                leaveEngine(now)
                done()
            }
        }.start()
    }

    private fun checkDue(): Boolean {
        val call = Engine.connect(this, CHECK_DUE)
        call.connectTimeout = 5000
        call.readTimeout = 30000
        val due = JSONObject(call.inputStream.bufferedReader().readText())
        call.disconnect()
        return due.optString("job").isNotEmpty()
    }

    private fun foundIn(json: JSONObject): List<Found> {
        val found = json.optJSONArray("found")
        return (0 until (found?.length() ?: 0)).map {
            val one = found!!.getJSONObject(it)
            Found(one.optString("job"), one.optString("kind"), one.optBoolean("held"))
        }
    }

    /**
     * Asks the engine to run whatever its cron expressions say is due after a
     * wake-up, then starts what automation apps asked for. Both block until the
     * copying is done, hence the thread. Reports whether the run got through.
     */
    private fun work(wake: Boolean, change: MediaChange?): Boolean {
        try {
            waitForEngine()
            Device.awaitUnblocked(this)
            // An engine this wake-up started holds nothing yet, and every
            // report sent while it was starting found nobody listening. Only
            // what is due needs them: a start asked for is not held.
            if (!Device.reportNow(this) && wake) {
                throw Silent(R.string.notify_failed_conditions, "the engine did not take the run conditions")
            }
            if (wake) {
                val due = runDueNow(change)
                Log.i(TAG, "woke, ran ${due.ran} job(s), ${due.failed} failed")
                report(due)
            }
            startAsked()?.let {
                Log.i(TAG, "started on request, ran ${it.ran} job(s), ${it.failed} failed")
                report(it)
            }
            return true
        } catch (e: Exception) {
            Log.w(TAG, "woke and could not run: ${e.javaClass.simpleName} ${e.message}")
            // A reason this app authored is shown translated, anything else as
            // the raw message.
            tellFailed { if (e is Silent) getString(e.said, *e.args) else e.message ?: "" }
            return false
        }
    }

    /** Ends the run and calls then, unless starts were asked for meanwhile, which the run goes on with. */
    private fun wrapUp(then: () -> Unit, failed: Boolean) {
        if (carriesOn(asked.isNotEmpty(), failed, stopped)) {
            go(wake = false, change = null, then)
            return
        }
        asked.clear()
        finish()
        running.set(false)
        then()
    }

    /**
     * Posts the outcome on the matching channel. A run that changed nothing, or
     * one a run condition held back, posts nothing: the phone wakes every
     * fifteen minutes. A finding is posted once, by the first wake-up after the
     * engine made it.
     */
    private fun report(due: Due) {
        due.found.forEach(::tellFound)
        due.gone.forEach(::tellGone)
        if (due.failed > 0) {
            tellFailed { whyFailed(due) }
            return
        }
        if (!due.changed()) return
        tell(CHANNEL_DONE, DONE_ID, getString(R.string.notify_done), doneWhat(due))
    }

    /**
     * Posts that the run failed. The engine answers a run it was stopped in
     * the middle of like any other failure, so how it ended is decided here.
     */
    private fun tellFailed(why: () -> String) {
        val detail = when (failedNote(cut, stopped)) {
            FailedNote.NONE -> return
            FailedNote.CUT -> getString(R.string.notify_failed_cut)
            FailedNote.REASON -> why()
        }
        tell(CHANNEL_FAILED, FAILED_ID, getString(R.string.notify_failed), detail)
    }

    /**
     * The counts of a finished wake-up. What a job without a trash deleted is
     * gone for good, so it is never counted as binned.
     */
    private fun doneWhat(due: Due): String = when {
        due.deleted == 0 -> getString(R.string.notify_done_what, due.copied, due.moved, due.trashed, due.conflicts)
        due.trashed == 0 -> getString(R.string.notify_done_what_deleted, due.copied, due.moved, due.deleted, due.conflicts)
        else -> getString(R.string.notify_done_what_both, due.copied, due.moved, due.trashed, due.deleted, due.conflicts)
    }

    /**
     * Posts what the engine found about a job. Each job has its own
     * notification, so two held jobs do not hide each other.
     */
    private fun tellFound(found: Found) {
        val what = foundSaid(found.kind) ?: return
        val title = getString(if (found.held) R.string.notify_held else R.string.notify_note, found.job)
        val detail = if (found.held) getString(R.string.notify_held_why, getString(what)) else getString(what)
        tell(CHANNEL_ANOMALY, ANOMALY_ID + (found.job.hashCode() and 0xffff), title, detail)
    }

    /**
     * Posts that a job has not reached its server for longer than it may be
     * overdue. It stays up when the app opens, unlike a finding, since no
     * screen tells it.
     */
    private fun tellGone(gone: Gone) {
        val last = DateUtils.formatDateTime(this, gone.since, DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_SHOW_TIME)
        tell(
            CHANNEL_FAILED,
            GONE_ID + (gone.job.hashCode() and 0x7fff),
            getString(R.string.notify_gone, gone.job),
            getString(R.string.notify_gone_why, last),
        )
    }

    /** Posts a notification that replaces the previous one with the same id. */
    private fun tell(channel: String, id: Int, title: String, detail: String) {
        val open = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val note = NotificationCompat.Builder(this, channel)
            .setContentTitle(title)
            .setContentText(detail)
            .setStyle(NotificationCompat.BigTextStyle().bigText(detail))
            .setSmallIcon(R.drawable.ic_notification)
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
        try {
            getSystemService(NotificationManager::class.java).notify(id, note)
        } catch (_: SecurityException) {
            // Notifications were refused; the app's history still has the run.
        }
    }

    private fun waitForEngine() {
        if (Engine.awaitAnswer(this)) return
        throw Silent(R.string.notify_failed_no_engine, "the engine did not answer within thirty seconds")
    }

    /**
     * A failure this app authored, carrying a string resource so the
     * notification is in the phone's language. The English message is for the
     * log.
     */
    private class Silent(val said: Int, log: String, vararg val args: Any) : IllegalStateException(log)

    private fun runDueNow(change: MediaChange?): Due {
        val call = Engine.connect(this, "/api/run-due")
        call.requestMethod = "POST"
        call.setRequestProperty("Content-Type", "application/json")
        call.doOutput = true
        call.connectTimeout = 5000
        // No read timeout: the answer arrives when the copying has finished.
        call.readTimeout = 0
        OutputStreamWriter(call.outputStream).use { it.write(dueRequest(change)) }
        val body = call.inputStream.bufferedReader().readText()
        call.disconnect()

        val json = JSONObject(body)
        val gone = json.optJSONArray("gone")
        return Due(
            found = foundIn(json),
            gone = (0 until (gone?.length() ?: 0)).map {
                val one = gone!!.getJSONObject(it)
                Gone(one.optString("job"), lastSync(one.optString("since")))
            },
            ran = json.optInt("ran"),
            failed = json.optInt("failed"),
            copied = json.optInt("copied"),
            moved = json.optInt("moved"),
            trashed = json.optInt("trashed"),
            deleted = json.optInt("deleted"),
            conflicts = json.optInt("conflicts"),
            reason = json.optString("reason"),
            failedJob = json.optString("failedJob"),
            failure = json.optJSONObject("failure")?.optString("code") ?: "",
            params = json.optJSONObject("failure")?.optJSONObject("params")?.let { p ->
                p.keys().asSequence().associateWith { p.optString(it) }
            } ?: emptyMap(),
        )
    }

    /** A job as /api/jobs lists it, with its recent runs. */
    private class Seen(json: JSONObject) {
        val runs: List<JSONObject> = json.optJSONArray("recent").let { a ->
            (0 until (a?.length() ?: 0)).mapNotNull { a!!.optJSONObject(it) }
        }
        val job = StartJob.Listed(
            id = json.optString("id"),
            ready = json.optString("left").isNotEmpty() && json.optString("right").isNotEmpty(),
            paused = json.optBoolean("disabled"),
            running = json.optBoolean("running"),
            lockedOut = StartJob.lockedOut(
                runs.map {
                    StartJob.Recent(
                        it.optLong("ID"),
                        it.optBoolean("Running"),
                        it.optJSONObject("Failure")?.optString("code") ?: "",
                    )
                },
            ),
        )
        val name: String = json.optString("name")
        val busy = job.running || json.optBoolean("queued")
        val newest = runs.maxOfOrNull { it.optLong("ID") } ?: 0L
    }

    private fun seen(): List<Seen> {
        val call = Engine.connect(this, "/api/jobs")
        call.connectTimeout = 5000
        call.readTimeout = 30000
        val jobs = JSONArray(call.inputStream.bufferedReader().readText())
        call.disconnect()
        return (0 until jobs.length()).map { Seen(jobs.getJSONObject(it)) }
    }

    /**
     * Starts what automation apps asked for and waits until those runs are
     * over, taking on what is asked meanwhile. Each goes through the same call
     * as Run now on the screens, so the run conditions do not hold it back
     * and it lands in History like any other run. Returns null when nothing
     * was there to start.
     */
    private fun startAsked(): Due? = try {
        follow()
    } catch (e: IOException) {
        throw Silent(R.string.notify_start_unreachable, "the engine did not answer a start: ${e.message}")
    } catch (e: JSONException) {
        throw Silent(R.string.notify_start_unreachable, "the engine answered a start with no job list: ${e.message}")
    }

    private fun follow(): Due? {
        // By job, its newest run before the start, which tells this start's
        // runs from earlier ones.
        val before = HashMap<String, Long>()
        var refused = 0
        var jobs = seen()
        while (true) {
            while (true) {
                val job = asked.poll() ?: break
                val ids = StartJob.toStart(job, jobs.map { it.job })
                if (ids.isEmpty()) {
                    Log.w(
                        TAG,
                        when (job) {
                            StartJob.ALL -> "asked to start every job, and none is ready"
                            StartJob.UNLOCKED -> "asked to start the jobs a locked folder failed, and none is ready"
                            else -> "asked to start job $job, which is gone or not ready, ignoring it"
                        },
                    )
                }
                for (id in ids) {
                    if (id in before) continue
                    val code = StartJob.post(Engine.connect(this, "/api/jobs/$id/run"))
                    if (code !in 200..299) {
                        Log.w(TAG, "the engine would not start job $id: HTTP $code")
                        refused = code
                        continue
                    }
                    before[id] = jobs.first { it.job.id == id }.newest
                }
            }
            if (before.isEmpty()) break
            Thread.sleep(GUARD_EVERY_MS)
            jobs = seen()
            if (asked.isEmpty() && jobs.none { it.job.id in before && it.busy }) break
        }
        if (before.isEmpty() && refused == 0) return null
        val due = outcome(jobs, before)
        return if (refused == 0) due else due.copy(failed = due.failed + 1, refused = refused)
    }

    /** Sums the runs a start made into a wake-up's summary, so both are told of alike. */
    private fun outcome(jobs: List<Seen>, before: Map<String, Long>): Due {
        var due = Due()
        for (seen in jobs) {
            val since = before[seen.job.id] ?: continue
            for (run in seen.runs.filter { it.optLong("ID") > since && !it.optBoolean("Running") }) {
                val failure = run.optJSONObject("Failure")
                due = due.with(
                    Ran(
                        job = seen.name,
                        err = run.optString("Err"),
                        stopped = run.optBoolean("Stopped"),
                        failure = failure?.optString("code") ?: "",
                        params = failure?.optJSONObject("params")?.let { p ->
                            p.keys().asSequence().associateWith { p.optString(it) }
                        } ?: emptyMap(),
                        copied = run.optInt("Copied"),
                        moved = run.optInt("Moved"),
                        trashed = run.optInt("Trashed"),
                        noTrash = run.optBoolean("NoTrash"),
                        conflicts = run.optInt("Conflicts"),
                    ),
                )
            }
        }
        return due
    }

    /**
     * The first failure in the phone's language where the engine named its
     * kind, and its own English under a lead otherwise.
     */
    private fun whyFailed(due: Due): String {
        // A run's own failure says more than a start the engine turned down.
        if (due.refused != 0 && due.reason.isEmpty()) return getString(R.string.notify_start_refused, due.refused)
        val left = due.params["side"] == "left"
        val said = when (due.failure) {
            "notEnoughSpace" -> getString(
                if (left) R.string.failure_space_left else R.string.failure_space_right,
                size(due.params["free"]),
                size(due.params["needed"]),
            )
            "volumeMissing" -> getString(if (left) R.string.failure_volume_left else R.string.failure_volume_right)
            "unreachable" -> getString(R.string.failure_unreachable)
            "signInFailed" -> getString(R.string.failure_sign_in)
            "signInNotRenewed" -> getString(R.string.failure_sign_in_not_renewed)
            "permissionDenied" -> getString(R.string.failure_permission) + "\n" +
                getString(R.string.failure_engine_said, engineWords(due.reason, due.failedJob))
            "noFileAccess" -> getString(R.string.failure_no_file_access)
            "notFound" -> due.params["path"]?.let { getString(R.string.failure_not_found_path, it) }
                ?: getString(R.string.failure_not_found)
            "quotaExceeded" -> getString(R.string.failure_quota)
            "rateLimited" -> getString(R.string.failure_rate_limited)
            "stopped" -> getString(R.string.failure_stopped)
            "beforeFailed" -> getString(R.string.failure_before)
            "afterFailed" -> getString(R.string.failure_after)
            "folderLocked" -> getString(R.string.failure_folder_locked, due.params["folder"] ?: "")
            else -> return getString(R.string.failure_engine_said, due.reason)
        }
        return if (due.failedJob.isEmpty()) said else getString(R.string.failure_of_job, due.failedJob, said)
    }

    private fun size(bytes: String?): String = Formatter.formatShortFileSize(this, bytes?.toLongOrNull() ?: 0L)

    private fun finish() {
        awake.drop(Holder.RUN)
        leaveEngine(this)
        // A run from the screens still needs the service's place in the
        // foreground; its guard stops the service when that run is over.
        if (guarding.get()) return
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    /** Lets go of the engine, and stops it when nobody else works with it. */
    private fun leaveEngine(user: Any) {
        if (use.end(user)) stopEngine()
    }

    /** Stops the engine, and with it the run under way. */
    private fun cutEngine() {
        if (use.cut()) stopEngine()
    }

    /** Stops the engine unless the screens have taken it over, which would go blank. */
    private fun stopEngine() {
        if (Engine.screens) return
        Device.forget(this)
        Engine.stop()
    }

    /**
     * Called by Android 15 when the dataSync time runs out mid-run. The service
     * has to stop within seconds or the app is killed; stopping the engine ends
     * the blocking call in work(), which reports the run as failed.
     */
    override fun onTimeout(startId: Int, fgsType: Int) {
        Log.w(TAG, "Android ended the run: the day's time for background sync is used up")
        guarding.set(false)
        asked.clear()
        cutEngine()
        finish()
    }

    override fun onDestroy() {
        guarding.set(false)
        checks?.stop()
        Holder.entries.forEach(awake::drop)
        cutEngine()
        super.onDestroy()
    }

    /**
     * The notification the foreground service has to show, about the first of
     * the work under way, with how many more there are. rate is its files a
     * second. A guard gets no Stop action: stopping the service would not stop
     * a run the screens started, only take its network.
     */
    private fun notification(stoppable: Boolean, work: List<Work> = emptyList(), rate: Double? = null): Notification {
        val open = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val note = NotificationCompat.Builder(this, CHANNEL)
            .setContentTitle(getString(R.string.notify_running))
            .setContentText(getString(R.string.notify_running_why))
            .setSmallIcon(R.drawable.ic_notification)
            .setContentIntent(open)
            .setOngoing(true)
            .setSilent(true)
            .setOnlyAlertOnce(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        val first = shown(work)
        if (first != null) {
            val line = if (first.queued) getString(R.string.notify_queued) else progressLine(first, rate)
            note.setContentTitle(getString(if (first.preview) R.string.notify_preview else R.string.notify_syncing, first.job))
                .setContentText(line)
                .setStyle(NotificationCompat.BigTextStyle().bigText(line))
            if (!first.queued) {
                val done = share(first)
                if (done == null) note.setProgress(0, 0, true) else note.setProgress(PROGRESS_MAX, (done * PROGRESS_MAX).toInt(), false)
            }
            if (work.size > 1) note.setSubText(getString(R.string.notify_more, work.size - 1))
        }
        if (stoppable) {
            val stop = PendingIntent.getService(
                this, 1,
                Intent(this, EngineService::class.java).setAction(ACTION_STOP),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            note.addAction(0, getString(R.string.notify_stop), stop)
        }
        return note.build()
    }

    /**
     * How far the work has got, in the words of the progress lines on the
     * screens: the stage while the sides are read, the count, the share, the
     * bytes and the files a second.
     */
    private fun progressLine(work: Work, rate: Double?): String {
        val parts = mutableListOf<String>()
        when (work.stage) {
            "list" -> parts += getString(if (work.side == "right") R.string.notify_list_right else R.string.notify_list_left)
            "compare" -> parts += getString(R.string.notify_compare)
        }
        val count = NumberFormat.getIntegerInstance()
        val done = share(work.done, work.total, work.guess)
        when {
            done != null -> {
                parts += getString(if (work.guess) R.string.notify_about else R.string.notify_of, count.format(work.done), count.format(work.total))
                parts += NumberFormat.getPercentInstance().format(done)
            }
            work.stage.isNotEmpty() -> parts += getString(R.string.notify_found, count.format(work.done))
            else -> parts += getString(R.string.notify_starting)
        }
        if (work.speed > 0) parts += getString(R.string.notify_speed, Formatter.formatShortFileSize(this, work.speed))
        if (rate != null) {
            val files = NumberFormat.getNumberInstance().apply {
                minimumFractionDigits = 1
                maximumFractionDigits = 1
            }
            parts += getString(R.string.notify_rate, files.format(rate))
        }
        return parts.joinToString(" · ")
    }

    companion object {
        const val TAG = "ArrowLoop"
        const val CHANNEL = "engine"
        const val CHANNEL_DONE = "done"
        const val CHANNEL_FAILED = "failed"
        const val CHANNEL_ANOMALY = "anomaly"
        const val NOTIFICATION_ID = 1
        /** Fixed ids, so the latest run replaces the previous notification. */
        const val DONE_ID = 2
        const val FAILED_ID = 3
        /** The first of a range of ids below the findings', one per job whose server is gone. */
        const val GONE_ID = 0x8000
        /** The first of a range of ids, one per job with a finding. */
        const val ANOMALY_ID = 0x10000
        const val ACTION_STOP = "arrowloop.halleluja.design.STOP"
        private const val ACTION_START = "arrowloop.halleluja.design.START"
        private const val ACTION_CHANGED = "arrowloop.halleluja.design.CHANGED"
        private const val EXTRA_JOB = "arrowloop.halleluja.design.JOB"
        private const val EXTRA_PATHS = "arrowloop.halleluja.design.PATHS"
        private const val EXTRA_UNRESOLVED = "arrowloop.halleluja.design.UNRESOLVED"
        private const val ACTION_GUARD = "arrowloop.halleluja.design.GUARD"
        private const val ACTION_RELEASE = "arrowloop.halleluja.design.RELEASE"

        private const val CHECK_DUE = "/api/check-due"

        /** Shared by every instance of the service, since the engine outlives one that was only bound. */
        private val use = EngineUse()

        /** How often a run started on request, or one a check waits for, is asked whether it is over. */
        private const val GUARD_EVERY_MS = 3000L

        /** How often the notification asks the engine how far it has got. Android drops faster updates. */
        private const val TICK_MS = 1000L

        /** The steps of the notification's bar. */
        private const val PROGRESS_MAX = 1000

        /** Whether the screens are away, so a guard asked for late is not started over them. */
        @Volatile
        private var away = false

        /** Whether a guard was started that the returning screens have to release. */
        @Volatile
        private var guarded = false

        /**
         * Creates one channel per thing the app can say: running, finished,
         * failed, found. Failures and findings make a sound. Android lets only the person change
         * a channel's importance once it exists, so these are starting points.
         */
        fun channels(context: Context) {
            val manager = context.getSystemService(NotificationManager::class.java)
            val wanted = listOf(
                Triple(CHANNEL, R.string.channel_engine, R.string.channel_engine_why)
                    to NotificationManager.IMPORTANCE_LOW,
                Triple(CHANNEL_DONE, R.string.channel_done, R.string.channel_done_why)
                    to NotificationManager.IMPORTANCE_LOW,
                Triple(CHANNEL_FAILED, R.string.channel_failed, R.string.channel_failed_why)
                    to NotificationManager.IMPORTANCE_DEFAULT,
                Triple(CHANNEL_ANOMALY, R.string.channel_anomaly, R.string.channel_anomaly_why)
                    to NotificationManager.IMPORTANCE_DEFAULT,
            )
            for ((names, importance) in wanted) {
                val (id, title, why) = names
                if (manager.getNotificationChannel(id) != null) continue
                manager.createNotificationChannel(
                    NotificationChannel(id, context.getString(title), importance).apply {
                        description = context.getString(why)
                        setShowBadge(id == CHANNEL_FAILED || id == CHANNEL_ANOMALY)
                    },
                )
            }
        }

        /**
         * Starts the service to run whatever is due, and the watching jobs a
         * change reached when the wake-up is for one. Only a wake-up calls this.
         */
        fun runDue(context: Context, change: MediaChange?) {
            val intent = Intent(context, EngineService::class.java)
            if (change != null) {
                intent.action = ACTION_CHANGED
                intent.putStringArrayListExtra(EXTRA_PATHS, ArrayList(change.paths))
                intent.putExtra(EXTRA_UNRESOLVED, change.unresolved)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        /**
         * Starts the service to start a job, or all of them, for an automation
         * app. Throws IllegalStateException where Android refuses a foreground
         * service from the background, as runDue does.
         */
        fun startJob(context: Context, job: String) {
            context.startForegroundService(
                Intent(context, EngineService::class.java).setAction(ACTION_START).putExtra(EXTRA_JOB, job),
            )
        }

        /**
         * Hands a run in progress to the service as the screens go away.
         * Android lets an app that was just visible start a foreground service
         * and refuses it a few seconds later. It asks the engine over HTTP, so
         * it must not be called on the main thread.
         */
        fun leave(context: Context) {
            away = true
            if (working(context).isNullOrEmpty() || !away) return
            try {
                val intent = Intent(context, EngineService::class.java).setAction(ACTION_GUARD)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
                guarded = true
            } catch (e: IllegalStateException) {
                Log.w(TAG, "could not keep the run in the foreground: ${e.message}")
            }
        }

        /** Releases the guard as the screens come back, which hold the network themselves. */
        fun back(context: Context) {
            away = false
            seen(context)
            if (!guarded) return
            guarded = false
            context.startService(Intent(context, EngineService::class.java).setAction(ACTION_RELEASE))
        }

        /** Takes down what was posted about findings, which the screens show from here on. */
        private fun seen(context: Context) {
            val notes = context.getSystemService(NotificationManager::class.java)
            notes.activeNotifications.filter { it.id >= ANOMALY_ID }.forEach { notes.cancel(it.id) }
        }

        /**
         * The runs and previews under way, runs first, or null when the engine
         * does not answer.
         */
        private fun working(context: Context): List<Work>? = try {
            val call = Engine.connect(context, "/api/working")
            call.connectTimeout = 2000
            call.readTimeout = 2000
            val listed = JSONArray(call.inputStream.bufferedReader().readText())
            call.disconnect()
            (0 until listed.length()).map {
                val one = listed.getJSONObject(it)
                Work(
                    job = one.optString("job"),
                    preview = one.optBoolean("preview"),
                    queued = one.optBoolean("queued"),
                    stage = one.optString("stage"),
                    side = one.optString("side"),
                    done = one.optInt("done"),
                    total = one.optInt("total"),
                    guess = one.optBoolean("guess"),
                    speed = one.optLong("speed"),
                    share = one.optDouble("share", 0.0),
                )
            }
        } catch (_: Exception) {
            null
        }
    }
}

/** The summary of one wake-up, as the engine reports it. */
internal data class Due(
    val ran: Int = 0,
    val failed: Int = 0,
    val copied: Int = 0,
    val moved: Int = 0,
    val trashed: Int = 0,
    val deleted: Int = 0,
    val conflicts: Int = 0,
    val reason: String = "",
    val failedJob: String = "",
    /** The kind of failure the engine named in reason, and its figures; internal/failure. */
    val failure: String = "",
    val params: Map<String, String> = emptyMap(),
    val found: List<Found> = emptyList(),
    val gone: List<Gone> = emptyList(),
    /** The HTTP status of a start the engine turned down, counted in failed. */
    val refused: Int = 0,
) {
    fun changed() = copied + moved + trashed + deleted + conflicts > 0
}

/** A new finding the engine thinks somebody should hear of. */
internal data class Found(val job: String, val kind: String, val held: Boolean)

/** A job whose server has been out of reach for longer than it may be overdue, and when it last synced. */
internal data class Gone(val job: String, val since: Long)

/** A finished run of a job, as /api/jobs lists it among the job's recent runs. */
internal data class Ran(
    val job: String,
    val err: String = "",
    /** Somebody stopped it, or it ended with the engine; history.Run.Stopped. */
    val stopped: Boolean = false,
    val failure: String = "",
    val params: Map<String, String> = emptyMap(),
    val copied: Int = 0,
    val moved: Int = 0,
    val trashed: Int = 0,
    val noTrash: Boolean = false,
    val conflicts: Int = 0,
)

/**
 * The summary with run added. A stopped run has no error, yet what it left
 * undone is still owed, so it counts as failed, as RunDue in
 * internal/daemon/due.go counts it. What a job without a trash trashed is
 * gone for good.
 */
internal fun Due.with(run: Ran): Due {
    val failure = when {
        run.err.isNotEmpty() -> run.failure
        run.stopped -> "stopped"
        else -> return copy(
            ran = ran + 1,
            copied = copied + run.copied,
            moved = moved + run.moved,
            trashed = trashed + if (run.noTrash) 0 else run.trashed,
            deleted = deleted + if (run.noTrash) run.trashed else 0,
            conflicts = conflicts + run.conflicts,
        )
    }
    if (failed > 0) return copy(ran = ran + 1, failed = failed + 1)
    return copy(
        ran = ran + 1,
        failed = 1,
        reason = "${run.job}: ${run.err.ifEmpty { "stopped" }}",
        failedJob = run.job,
        failure = failure,
        params = run.params,
    )
}

/**
 * Whether a run that ended goes on with the starts asked for meanwhile. One
 * that failed has told the failure, and its starts would fail the same way
 * again. One the person stopped failed for the stop alone, and a start asked
 * for after it has not been tried yet.
 */
internal fun carriesOn(waiting: Boolean, failed: Boolean, stopped: Boolean): Boolean =
    waiting && (!failed || stopped)

/** How a failed run is told. */
internal enum class FailedNote { REASON, CUT, NONE }

/**
 * A run Android cut short is told with the way to give runs more time, and
 * one the person stopped is not told at all, since they asked for it.
 */
internal fun failedNote(cut: Boolean, stopped: Boolean): FailedNote = when {
    stopped -> FailedNote.NONE
    cut -> FailedNote.CUT
    else -> FailedNote.REASON
}

/**
 * What the engine found, as the notification says it, by the finding's kind.
 * A kind without words of its own is left to the app's Anomalies screen
 * rather than told as another kind.
 */
internal fun foundSaid(kind: String): Int? = when (kind) {
    "delete" -> R.string.anomaly_delete
    "change" -> R.string.anomaly_change
    "empty" -> R.string.anomaly_empty
    "failing" -> R.string.anomaly_failing
    "overdue" -> R.string.anomaly_overdue
    "unusual" -> R.string.anomaly_unusual
    "differs" -> R.string.anomaly_differs
    "waiting" -> R.string.anomaly_waiting
    "damaged" -> R.string.anomaly_damaged
    else -> null
}

/** A partial wake lock that one release lets go of, however often it was taken. */
internal fun partialWakeLock(context: Context): Lock {
    val lock = context.getSystemService(PowerManager::class.java)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ArrowLoop:run")
    lock.setReferenceCounted(false)
    return object : Lock {
        override val isHeld get() = lock.isHeld
        override fun acquire(timeoutMs: Long) = lock.acquire(timeoutMs)
        override fun release() = lock.release()
    }
}
