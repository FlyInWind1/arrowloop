package arrowloop.halleluja.design

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.net.http.SslError
import android.os.Message
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.uimanager.events.Event

/** A provider's payment page, which tells src/giveWindow.tsx how it is doing. */
@SuppressLint("SetJavaScriptEnabled", "ViewConstructor")
class GiveWeb(private val react: ThemedReactContext) : WebView(react) {
    private var state = LOADING

    init {
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        settings.setSupportMultipleWindows(true)
        // The card fields sit in frames of the payment service, which keeps its session in cookies.
        CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
        webViewClient = Pages()
        webChromeClient = Windows()
    }

    private fun tell(next: String = state) {
        state = next
        UIManagerHelper.getEventDispatcher(react)
            ?.dispatchEvent(Page(UIManagerHelper.getSurfaceId(this), id, state, canGoBack()))
    }

    private fun browse(address: Uri) {
        try {
            react.startActivity(
                Intent(Intent.ACTION_VIEW, address)
                    .addCategory(Intent.CATEGORY_BROWSABLE)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
        } catch (_: ActivityNotFoundException) {
        }
    }

    private inner class Pages : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (request.url.scheme == "https") return false
            if (leaves(request.url.scheme, request.hasGesture(), request.isForMainFrame)) browse(request.url)
            return true
        }

        override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) = tell()

        override fun onPageFinished(view: WebView, url: String?) {
            if (state == LOADING) tell(READY)
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) tell(FAILED)
        }

        override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
            handler.cancel()
            if (state == LOADING) tell(FAILED)
        }

        // Unhandled, the end of the page's process would end the app with it.
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            tell(FAILED)
            return true
        }
    }

    /** Sends a page that asks for a window of its own, such as the terms, to the browser. */
    private inner class Windows : WebChromeClient() {
        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
            if (!isUserGesture) return false
            // Android names the address only to the new window, so one is made to read it.
            val reader = WebView(react)
            reader.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    if (leaves(request.url.scheme, tapped = true, wholePage = true)) browse(request.url)
                    view.post { view.destroy() }
                    return true
                }
            }
            (resultMsg.obj as WebViewTransport).webView = reader
            resultMsg.sendToTarget()
            return true
        }
    }

    class Page(surface: Int, view: Int, private val state: String, private val back: Boolean) : Event<Page>(surface, view) {
        override fun getEventName() = NAME

        override fun getEventData(): WritableMap = Arguments.createMap().apply {
            putString("state", state)
            putBoolean("back", back)
        }

        companion object {
            const val NAME = "topPage"
        }
    }

    private companion object {
        // GiveState in src/givePage.ts.
        const val LOADING = "loading"
        const val READY = "ready"
        const val FAILED = "failed"
    }
}

/** The web view for src/giveWindow.tsx. */
class GiveWebManager : SimpleViewManager<GiveWeb>() {
    override fun getName() = "ArrowLoopGiveWeb"

    override fun createViewInstance(context: ThemedReactContext) = GiveWeb(context)

    @ReactProp(name = "address")
    fun setAddress(view: GiveWeb, address: String?) {
        if (address != null) view.loadUrl(address)
    }

    override fun receiveCommand(view: GiveWeb, command: String, args: ReadableArray?) {
        if (command == "back") view.goBack()
    }

    override fun onDropViewInstance(view: GiveWeb) {
        super.onDropViewInstance(view)
        view.destroy()
    }

    override fun getExportedCustomDirectEventTypeConstants(): Map<String, Any> =
        mapOf(GiveWeb.Page.NAME to mapOf("registrationName" to "onPage"))
}
