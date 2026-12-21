package arrowloop.halleluja.design

import android.app.Activity
import android.app.ActivityOptions
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.IntentSender
import android.os.Build
import android.os.Bundle
import android.util.Log
import androidx.core.app.NotificationCompat

/**
 * Shared folders whose app keeps them locked, as Cryptomator keeps a vault
 * until somebody gives its password. A run that meets one fails as locked,
 * and the phone says so once with a way to unlock it, [UnlockActivity], which
 * Unlock on the job opens as well.
 */
object Unlock {

    const val EXTRA_FOLDER = "arrowloop.halleluja.design.FOLDER"

    /** The first of a range of notification ids, one per folder, below the servers gone. */
    private const val LOCKED_ID = 0x4000

    private val folders = LockedFolders()

    /** Tells the phone that folder is locked, unless it did since the folder was last open. */
    fun locked(context: Context, folder: String) {
        if (!folders.met(folder)) return
        EngineService.channels(context)
        val unlock = PendingIntent.getActivity(
            context, id(folder), intent(context, folder),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val why = context.getString(R.string.notify_locked_why)
        val note = NotificationCompat.Builder(context, EngineService.CHANNEL_FAILED)
            .setContentTitle(context.getString(R.string.notify_locked, folder))
            .setContentText(why)
            .setStyle(NotificationCompat.BigTextStyle().bigText(why))
            .setSmallIcon(R.drawable.ic_notification)
            .setContentIntent(unlock)
            .addAction(0, context.getString(R.string.notify_unlock), unlock)
            .setAutoCancel(true)
            .build()
        try {
            context.getSystemService(NotificationManager::class.java).notify(id(folder), note)
        } catch (_: SecurityException) {
            // Notifications were refused; the job's Unlock still offers it.
        }
    }

    /** Takes the notification about folder down once it answers again. */
    fun open(context: Context, folder: String) {
        if (folders.opened(folder)) context.getSystemService(NotificationManager::class.java).cancel(id(folder))
    }

    fun intent(context: Context, folder: String): Intent =
        Intent(context, UnlockActivity::class.java).putExtra(EXTRA_FOLDER, folder)

    private fun id(folder: String) = LOCKED_ID + (folder.hashCode() and 0x3fff)
}

/**
 * The shared folders a request found locked, by their names in the Apps
 * target. The phone is told when one locks rather than with every request of
 * a run, and again only after it was open in between.
 */
internal class LockedFolders {
    private val locked = HashSet<String>()

    /** Notes folder as locked, and reports whether it was open before. */
    @Synchronized
    fun met(folder: String): Boolean = locked.add(folder)

    /** Notes folder as open, and reports whether it was locked before. */
    @Synchronized
    fun opened(folder: String): Boolean = locked.remove(folder)
}

/**
 * Opens the window in which the app that shares a folder unlocks it, and
 * starts the jobs the lock failed once the folder is open. It draws nothing
 * of its own. The provider tells nobody when a folder opens, so the moment to
 * look is the return from that window, and a folder already open starts the
 * jobs at once.
 */
class UnlockActivity : Activity() {

    private var folder = ""

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        folder = intent.getStringExtra(Unlock.EXTRA_FOLDER) ?: return finish()
        // Recreated while the unlock window is up, its answer is still to come.
        if (savedInstanceState != null) return
        look { way ->
            if (way == null) {
                carryOn()
            } else {
                ask(way)
            }
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != ASK) return
        // The window says nothing about how it closed, so the folder is asked again.
        look { way -> if (way == null) carryOn() else finish() }
    }

    /** Asks the folder's app on a thread of its own, then hands its answer to then on the main thread. */
    private fun look(then: (PendingIntent?) -> Unit) {
        Thread {
            val way = Docs.unlockWay(this, folder)
            runOnUiThread { then(way) }
        }.start()
    }

    private fun ask(way: PendingIntent) {
        try {
            startIntentSenderForResult(way.intentSender, ASK, null, 0, 0, 0, lent())
        } catch (e: IntentSender.SendIntentException) {
            Log.w(TAG, "could not open the window that unlocks $folder: ${e.message}")
            finish()
        }
    }

    /**
     * Android 14 opens another app's window from a sender only when the sender
     * lends it its own right to, which a window in front has.
     */
    @Suppress("DEPRECATION")
    private fun lent(): Bundle? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            ActivityOptions.makeBasic()
                .setPendingIntentBackgroundActivityStartMode(ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED)
                .toBundle()
        } else {
            null
        }

    /** Takes the notice down and starts the jobs the lock failed, while this window still counts as in front. */
    private fun carryOn() {
        Unlock.open(this, folder)
        try {
            EngineService.startJob(this, StartJob.UNLOCKED)
        } catch (e: IllegalStateException) {
            Log.w(TAG, "could not start the jobs $folder held up: ${e.message}")
        }
        finish()
    }

    private companion object {
        const val TAG = "ArrowLoop"
        const val ASK = 1
    }
}
