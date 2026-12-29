package arrowloop.halleluja.design

import android.app.job.JobParameters
import android.app.job.JobService
import android.content.ComponentName
import android.content.Intent
import android.content.ServiceConnection
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log

/**
 * Hands a scheduled wake-up to EngineService and finishes at once. A job gets
 * a window of minutes, which a sync over a mobile connection can outlast; the
 * foreground service owns its own lifetime and its notification lasts only as
 * long as the run. Only when Android refuses that service does the run go on
 * inside the job. A start an automation app asked for arrives here the same way
 * when Android refused the service to StartJobReceiver. The check of files
 * always goes on inside its job, for as long as Android gives it.
 */
class SyncJobService : JobService() {

    /** Runs going on inside their job, by job id: the two jobs can overlap. */
    private val inside = HashMap<Int, Inside>()

    private val main = Handler(Looper.getMainLooper())

    override fun onStartJob(params: JobParameters): Boolean {
        if (params.jobId == Waker.CHECK) return runInside(Inside(params, null, null))
        val job = params.extras.getString(Waker.START_JOB)
        val change = if (params.jobId == Waker.WATCH) Waker.change(this, params.triggeredContentUris) else null
        Log.i(TAG, if (job == null) "woken by Android, handing over to the engine" else "starting job $job for an automation app")
        try {
            if (job == null) EngineService.runDue(this, change) else EngineService.startJob(this, job)
            // No retry: the periodic job comes round again, and the content
            // trigger is scheduled anew.
            rearm(params)
            return false
        } catch (e: IllegalStateException) {
            // Android 12 and later refuse a foreground service started from
            // the background unless the app is exempt from battery
            // optimisation. The run then goes on inside this job, for as long
            // as Android gives it.
            Log.i(TAG, "running inside the job, since Android refused the service: ${e.message}")
        }
        return runInside(Inside(params, job, change))
    }

    /** Runs inside the job, and reports whether it goes on after this. */
    private fun runInside(run: Inside): Boolean {
        val params = run.params
        if (!bindService(Intent(this, EngineService::class.java), run, BIND_AUTO_CREATE)) {
            unbindService(run)
            rearm(params)
            return false
        }
        inside[params.jobId] = run
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean {
        // done() skips a run that is no longer listed, so the trigger is
        // scheduled again here.
        inside.remove(params.jobId)?.let {
            it.stop()
            rearm(params)
        }
        // A check has more to do, and comes round again after the pause
        // Waker sets, once the phone charges on such a network.
        return params.jobId == Waker.CHECK
    }

    /**
     * Schedules the content trigger again, since it fires only once. The timer
     * arms the check, which a phone updated from a version without it lacks
     * until the app is opened.
     */
    private fun rearm(params: JobParameters) {
        when (params.jobId) {
            Waker.WATCH -> Waker.watch(this)
            Waker.TIMER -> Waker.check(this)
        }
    }

    /**
     * A run inside a job, which holds EngineService bound until it is over: a
     * wake-up's, the check of files, or the start of job when an automation app
     * asked for one.
     */
    private inner class Inside(
        val params: JobParameters,
        private val job: String?,
        private val change: MediaChange?,
    ) : ServiceConnection {

        private var binder: EngineService.Run? = null

        override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
            val run = service as EngineService.Run
            binder = run
            // The run ends on its own thread.
            val over: () -> Unit = { main.post { done() } }
            when {
                params.jobId == Waker.CHECK -> run.check(over)
                job == null -> run.start(change, over)
                else -> run.startJob(job, over)
            }
        }

        override fun onServiceDisconnected(name: ComponentName?) {}

        private fun done() {
            if (inside[params.jobId] !== this) return
            inside.remove(params.jobId)
            unbindService(this)
            rearm(params)
            jobFinished(params, false)
        }

        fun stop() {
            if (params.jobId == Waker.CHECK) binder?.stopCheck() else binder?.stop()
            unbindService(this)
        }
    }

    private companion object {
        const val TAG = "ArrowLoop"
    }
}
