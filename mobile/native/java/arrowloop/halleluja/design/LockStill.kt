package arrowloop.halleluja.design

import android.content.Context
import android.graphics.Color
import android.widget.ImageView
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp
import io.github.junkerderprovinz.glimstone.GlimSignInPage
import io.github.junkerderprovinz.glimstone.GlimSignInScene
import io.github.junkerderprovinz.glimstone.glimSignInSketch
import java.util.concurrent.Executors

/** A still of one lock screen, painted off the main thread at the view's width. */
class LockStill(context: Context) : ImageView(context) {
    var scene = GlimSignInScene.Default
    var dark = true
    var ground = Color.BLACK
    var surface = Color.BLACK
    var ink = Color.WHITE
    var accent = Color.WHITE
    private var asked = 0

    init {
        scaleType = ScaleType.CENTER_CROP
    }

    fun paint() {
        val across = width
        if (across == 0) return
        val turn = ++asked
        val scene = scene
        val page = GlimSignInPage(dark, ground)
        val colours = Triple(surface, ink, accent)
        painter.execute {
            val still = glimSignInSketch(scene, lockMark(context), page, colours.first, colours.second, colours.third, across)
            post { if (turn == asked) setImageBitmap(still) }
        }
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        if (w != oldw) paint()
    }

    private companion object {
        val painter = Executors.newSingleThreadExecutor()
    }
}

/** The stills for the picker in src/lockSceneRow.tsx. */
class LockStillManager : SimpleViewManager<LockStill>() {
    override fun getName() = "ArrowLoopLockStill"

    override fun createViewInstance(context: ThemedReactContext) = LockStill(context)

    @ReactProp(name = "scene")
    fun setScene(view: LockStill, id: String?) {
        view.scene = GlimSignInScene.of(id)
    }

    @ReactProp(name = "dark")
    fun setDark(view: LockStill, dark: Boolean) {
        view.dark = dark
    }

    @ReactProp(name = "ground", customType = "Color")
    fun setGround(view: LockStill, colour: Int?) {
        view.ground = colour ?: Color.BLACK
    }

    @ReactProp(name = "surface", customType = "Color")
    fun setSurface(view: LockStill, colour: Int?) {
        view.surface = colour ?: Color.BLACK
    }

    @ReactProp(name = "ink", customType = "Color")
    fun setInk(view: LockStill, colour: Int?) {
        view.ink = colour ?: Color.WHITE
    }

    @ReactProp(name = "accent", customType = "Color")
    fun setAccent(view: LockStill, colour: Int?) {
        view.accent = colour ?: Color.WHITE
    }

    override fun onAfterUpdateTransaction(view: LockStill) {
        super.onAfterUpdateTransaction(view)
        view.paint()
    }
}
