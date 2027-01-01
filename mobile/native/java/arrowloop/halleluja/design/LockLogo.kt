package arrowloop.halleluja.design

import android.animation.Keyframe
import android.animation.PropertyValuesHolder
import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Color
import android.graphics.PorterDuff
import android.graphics.PorterDuffColorFilter
import android.view.animation.LinearInterpolator
import android.widget.ImageView
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import io.github.junkerderprovinz.glimstone.REFUSED
import kotlin.math.roundToInt

// Milliseconds until the logo is red, starts to fade and has its colours back, as in GlimStone's LockScreen.kt.
private const val RED_FULL = 90f
private const val RED_UNTIL = 500f
private const val RED_GONE = 900f

/** How much red covers the logo. The rest lets its edges show. */
private const val RED_SHARE = 0.8f

/** The logo on the lock screen without a picture, which turns red when the phone refuses a finger. */
class LockLogo(context: Context) : ImageView(context) {
    private var red = 0f
    private var fade: ValueAnimator? = null

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        if (w > 0) setImageBitmap(lockMark(context).picture(w))
    }

    /** A second refusal starts from the red in sight. */
    fun refuse() {
        fade?.cancel()
        val frames = PropertyValuesHolder.ofKeyframe(
            "red",
            Keyframe.ofFloat(0f, red),
            Keyframe.ofFloat(RED_FULL / RED_GONE, 1f),
            Keyframe.ofFloat(RED_UNTIL / RED_GONE, 1f),
            Keyframe.ofFloat(1f, 0f),
        )
        fade = ValueAnimator.ofPropertyValuesHolder(frames).apply {
            duration = RED_GONE.toLong()
            interpolator = LinearInterpolator()
            addUpdateListener { paint(it.animatedValue as Float) }
            start()
        }
    }

    // A red copy laid over the logo would leave a golden rim where the edges are see-through.
    private fun paint(red: Float) {
        this.red = red
        val cover = Color.argb((red * RED_SHARE * 255).roundToInt(), Color.red(REFUSED), Color.green(REFUSED), Color.blue(REFUSED))
        colorFilter = PorterDuffColorFilter(cover, PorterDuff.Mode.SRC_ATOP)
    }

    override fun onDetachedFromWindow() {
        fade?.cancel()
        super.onDetachedFromWindow()
    }
}

/** The logo for the card in src/lockScreen.tsx. */
class LockLogoManager : SimpleViewManager<LockLogo>() {
    override fun getName() = "ArrowLoopLockLogo"

    override fun createViewInstance(context: ThemedReactContext) = LockLogo(context)

    override fun receiveCommand(view: LockLogo, command: String, args: ReadableArray?) {
        if (command == "refuse") view.refuse()
    }
}
