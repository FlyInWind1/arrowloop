package arrowloop.halleluja.design

import android.content.Context
import android.graphics.Color
import android.widget.FrameLayout
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.PixelUtil.dpToPx
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.uimanager.events.Event
import io.github.junkerderprovinz.glimstone.GlimSignInMark
import io.github.junkerderprovinz.glimstone.GlimSignInPage
import io.github.junkerderprovinz.glimstone.GlimSignInScene
import io.github.junkerderprovinz.glimstone.GlimSignInSceneView

/** GlimStone's sign-in picture with what lockScreen.tsx last asked it to show. */
class LockPicture(context: Context) : FrameLayout(context) {
    val picture = GlimSignInSceneView(context)
    var scene = GlimSignInScene.Default
    var dark = true
    var ground = Color.BLACK
    var reach = 0f
    private val mark = lockMark(context)

    init {
        addView(picture)
    }

    fun show() = picture.show(scene, mark, GlimSignInPage(dark, ground), reach)
}

/**
 * The picture for src/lockScreen.tsx, which lays the app's name and the button
 * over it. Lengths come in dp and the picture takes pixels.
 */
class LockPictureManager : SimpleViewManager<LockPicture>() {
    override fun getName() = "ArrowLoopLockPicture"

    override fun createViewInstance(context: ThemedReactContext) = LockPicture(context)

    @ReactProp(name = "scene")
    fun setScene(view: LockPicture, id: String?) {
        view.scene = GlimSignInScene.of(id)
    }

    @ReactProp(name = "dark")
    fun setDark(view: LockPicture, dark: Boolean) {
        view.dark = dark
    }

    @ReactProp(name = "ground", customType = "Color")
    fun setGround(view: LockPicture, ground: Int?) {
        view.ground = ground ?: Color.BLACK
    }

    @ReactProp(name = "reach")
    fun setReach(view: LockPicture, reach: Float) {
        view.reach = reach
    }

    override fun onAfterUpdateTransaction(view: LockPicture) {
        super.onAfterUpdateTransaction(view)
        view.show()
    }

    override fun receiveCommand(view: LockPicture, command: String, args: ReadableArray?) {
        fun length(at: Int) = (args?.getDouble(at) ?: 0.0).toFloat().dpToPx()
        when (command) {
            "form" -> view.picture.form(length(0), length(1))
            "point" -> view.picture.point(length(0), length(1))
            "lift" -> view.picture.lift()
            "strike" -> view.picture.strike()
            "refuse" -> view.picture.refuse()
            "leave" -> view.picture.leave { gone(view) }
        }
    }

    private fun gone(view: LockPicture) {
        val context = view.context as ReactContext
        UIManagerHelper.getEventDispatcher(context)?.dispatchEvent(Gone(UIManagerHelper.getSurfaceId(view), view.id))
    }

    override fun getExportedCustomDirectEventTypeConstants(): Map<String, Any> =
        mapOf(Gone.NAME to mapOf("registrationName" to "onGone"))

    private class Gone(surface: Int, view: Int) : Event<Gone>(surface, view) {
        override fun getEventName() = NAME

        override fun getEventData(): WritableMap = Arguments.createMap()

        companion object {
            const val NAME = "topGone"
        }
    }
}

/** The colours of LOGO_MARK in web/src/lib/signInScene.ts. */
private val LOGO_COLOURS = listOf("#23272d", "#3a4048", "#566070", "#7d8896", "#e6bc59")

/**
 * The web's favicon, which the build copies in as `raw/logo`. Its four groups
 * are the sheets of the paper picture, numbered as the web numbers them.
 */
internal fun lockMark(context: Context): GlimSignInMark {
    val logo = context.resources.openRawResource(R.raw.logo).bufferedReader().use { it.readText() }
    var sheet = 0
    return GlimSignInMark(logo.replace(Regex("^ {6}<g>", RegexOption.MULTILINE)) { "<g data-sheet=\"${sheet++}\">" }, LOGO_COLOURS)
}
