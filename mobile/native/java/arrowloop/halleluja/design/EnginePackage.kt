package arrowloop.halleluja.design

import android.view.View
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.common.assets.ReactFontManager
import com.facebook.react.uimanager.ReactShadowNode
import com.facebook.react.uimanager.ViewManager

/**
 * Registers EngineModule, the lock screen's pictures and the donation pages with
 * React Native. Without it `NativeModules.ArrowLoopEngine` is undefined at runtime.
 */
class EnginePackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
        listOf(EngineModule(context))

    override fun createViewManagers(
        context: ReactApplicationContext,
    ): List<ViewManager<out View, out ReactShadowNode<*>>> {
        ReactFontManager.getInstance().addCustomFont(context, "Bree Serif", R.font.bree_serif)
        return listOf(LockPictureManager(), LockLogoManager(), LockStillManager(), GiveWebManager())
    }
}
