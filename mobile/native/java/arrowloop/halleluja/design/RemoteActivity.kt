package arrowloop.halleluja.design

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.TextView
import android.window.OnBackInvokedDispatcher
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

/**
 * The window on another paired instance: its whole interface in a web view
 * that this phone's engine carries, under a bar with the instance's name and
 * a close button. The engine lets the view in by the window's key in its
 * address, and the page runs sandboxed there, so it reaches that window alone.
 */
class RemoteActivity : Activity() {

    private lateinit var web: WebView
    private var leftAt = 0L

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val look = StartJobActivity.Look.of(this)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.setBackgroundDrawable(ColorDrawable(look.background))
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.TRANSPARENT
        @Suppress("DEPRECATION")
        window.navigationBarColor = Color.TRANSPARENT
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = look.light
            isAppearanceLightNavigationBars = look.light
        }

        val title = TextView(this).apply {
            text = intent.getStringExtra(EXTRA_TITLE) ?: ""
            setTextColor(look.text)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, TITLE_SP)
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            textAlignment = View.TEXT_ALIGNMENT_VIEW_START
        }
        val close = TextView(this).apply {
            text = intent.getStringExtra(EXTRA_CLOSE) ?: ""
            setTextColor(look.text)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, BODY_SP)
            gravity = Gravity.CENTER
            minimumHeight = dp(TOUCH_DP)
            minimumWidth = dp(TOUCH_DP)
            setPadding(dp(12), 0, dp(12), 0)
            isClickable = true
            isFocusable = true
            setOnClickListener { finish() }
        }
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(4), dp(4), dp(4))
            setBackgroundColor(look.surface)
            addView(title, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            addView(close)
        }

        val origin = intent.getStringExtra(EXTRA_ORIGIN) ?: ""
        web = WebView(this).apply {
            setBackgroundColor(look.background)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val url = request.url
                    if ("${url.scheme}://${url.authority}" == origin) return false
                    // A link out of the instance, such as its docs, belongs in the browser.
                    if (leaves(url.scheme, request.hasGesture(), request.isForMainFrame)) {
                        try {
                            startActivity(Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE))
                        } catch (_: ActivityNotFoundException) {
                        }
                    }
                    return true
                }
            }
        }

        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(look.surface)
            addView(bar, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            addView(web, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        }
        ViewCompat.setOnApplyWindowInsetsListener(column) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime(),
            )
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        setContentView(column)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { back() }
        }

        leftAt = savedInstanceState?.getLong(LEFT_AT) ?: 0L
        // A view that comes back goes on from where it was, unless the engine
        // that opened it is gone. The window went with it, and any app may
        // listen on its port since.
        if (savedInstanceState != null && !Engine.listensAt(this, origin)) {
            finish()
        } else if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) {
            web.loadUrl("$origin/${intent.getStringExtra(EXTRA_PATH) ?: ""}")
        }
    }

    override fun onStart() {
        super.onStart()
        // This window lies over the app's own lock screen.
        val away = leftAt != 0L && SystemClock.elapsedRealtime() - leftAt > StartJobActivity.AWAY_MS
        if (away && StartJobActivity.Look.of(this).lock) finish()
    }

    override fun onStop() {
        super.onStop()
        leftAt = SystemClock.elapsedRealtime()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putLong(LEFT_AT, SystemClock.elapsedRealtime())
        web.saveState(outState)
    }

    @Deprecated("Android 13 and later go through the back callback")
    override fun onBackPressed() = back()

    private fun back() {
        if (web.canGoBack()) web.goBack() else finish()
    }

    override fun onDestroy() {
        web.destroy()
        super.onDestroy()
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    companion object {
        const val EXTRA_ORIGIN = "origin"
        const val EXTRA_PATH = "path"
        const val EXTRA_TITLE = "title"
        const val EXTRA_CLOSE = "close"

        private const val LEFT_AT = "leftAt"
        private const val TITLE_SP = 16f
        private const val BODY_SP = 14f
        private const val TOUCH_DP = 48
    }
}

/**
 * Whether a link of the page may open another app. The page comes from another
 * instance, so it gets to the browser and the mail app alone, and only on a tap.
 */
internal fun leaves(scheme: String?, tapped: Boolean, wholePage: Boolean) =
    tapped && wholePage && scheme?.lowercase() in setOf("https", "http", "mailto")
