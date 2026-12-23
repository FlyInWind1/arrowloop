package arrowloop.halleluja.design

/**
 * The pages where some makers keep background rules of their own, which hold an
 * app back even when Android's battery optimisation lets it run. No API names
 * them, so they come from dontkillmyapp.com. They move between versions, so
 * each is tried in turn.
 */
object MakerRules {

    data class Page(val app: String, val activity: String)

    private val xiaomi = listOf(
        Page("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"),
        Page("com.miui.powerkeeper", "com.miui.powerkeeper.ui.HiddenAppsConfigActivity"),
    )
    private val onePlus = listOf(
        Page("com.oneplus.security", "com.oneplus.security.chainlaunch.view.ChainLaunchAppListActivity"),
        Page("com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity"),
    )
    private val oppo = listOf(
        Page("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"),
        Page("com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity"),
        Page("com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity"),
    )
    private val vivo = listOf(
        Page("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"),
        Page("com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.BgStartUpManager"),
    )
    private val huawei = listOf(
        Page("com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"),
        Page("com.huawei.systemmanager", "com.huawei.systemmanager.optimize.process.ProtectActivity"),
    )
    private val samsung = listOf(
        Page("com.samsung.android.lool", "com.samsung.android.sm.battery.ui.BatteryActivity"),
        Page("com.samsung.android.lool", "com.samsung.android.sm.ui.battery.BatteryActivity"),
    )
    private val asus = listOf(
        Page("com.asus.mobilemanager", "com.asus.mobilemanager.entry.FunctionActivity"),
    )

    /** The pages to try on a phone by its Build.MANUFACTURER, none where Android's rules are the only ones. */
    fun pagesFor(manufacturer: String): List<Page> = when (manufacturer.lowercase()) {
        "xiaomi", "redmi", "poco" -> xiaomi
        "oneplus" -> onePlus
        "oppo", "realme" -> oppo
        "vivo", "iqoo" -> vivo
        "huawei", "honor" -> huawei
        "samsung" -> samsung
        "asus" -> asus
        else -> emptyList()
    }
}
