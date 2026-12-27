package arrowloop.halleluja.design

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkInfo
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings

/**
 * Watches power and network and tells the engine whether a condition holds
 * automatic runs; runs started by hand are never held. It lives in Kotlin,
 * with its settings in SharedPreferences, because it has to keep working
 * after React Native's context is gone. The engine gets a sentence for its
 * log, and the network as it is, since each job says which ones it uses.
 */
object Device {

    private const val PREFS = "device"
    private const val ONLY_CHARGING = "onlyCharging"
    private const val ONLY_WIFI = "onlyWifi"

    /** The battery floor in percent; zero, the default, is off. */
    private const val MIN_BATTERY = "minBattery"
    private const val NOT_ROAMING = "notRoaming"
    private const val NOT_METERED = "notMetered"

    /** The last verdict sent; Android rebroadcasts the battery level every few seconds. */
    private var sent: String? = null

    /** The verdict being sent, so a burst of broadcasts sends it once. */
    private var inFlight: String? = null

    /**
     * The wifi last read and whether a network change has made it old since.
     * Android counts every read of its name as a use of the location, and the
     * battery broadcasts come every few seconds.
     */
    private var wifiSeen: Wifi? = null
    private var wifiOld = true

    private var power: BroadcastReceiver? = null
    private var network: ConnectivityManager.NetworkCallback? = null

    /**
     * How often an unchanged verdict is sent again. The engine stops believing
     * a report after ten minutes (hold.Stale), and a verdict that never
     * changes is otherwise sent only once.
     */
    private const val RENEW_MS = 4L * 60L * 1000L

    /**
     * How long after a network change the network is read once more. Android
     * can still name the old one as active while it tells of the change.
     */
    private const val SETTLE_MS = 1000L

    private val main = Handler(Looper.getMainLooper())
    private var renew: Runnable? = null

    fun onlyCharging(context: Context): Boolean = prefs(context).getBoolean(ONLY_CHARGING, false)

    fun onlyWifi(context: Context): Boolean = prefs(context).getBoolean(ONLY_WIFI, false)

    fun minBattery(context: Context): Int = prefs(context).getInt(MIN_BATTERY, 0)

    fun notRoaming(context: Context): Boolean = prefs(context).getBoolean(NOT_ROAMING, false)

    fun notMetered(context: Context): Boolean = prefs(context).getBoolean(NOT_METERED, false)

    /**
     * Stores the given conditions and tells the engine at once. Keys the map
     * leaves out keep their stored value.
     */
    fun setPolicy(context: Context, values: Map<String, Any?>) {
        val edit = prefs(context).edit()
        for (key in listOf(ONLY_CHARGING, ONLY_WIFI, NOT_ROAMING, NOT_METERED)) {
            (values[key] as? Boolean)?.let { edit.putBoolean(key, it) }
        }
        (values[MIN_BATTERY] as? Number)?.let {
            // A floor above 100 would hold every run for ever.
            edit.putInt(MIN_BATTERY, it.toInt().coerceIn(0, 95))
        }
        edit.apply()
        synchronized(Device) {
            sent = null
            inFlight = null
        }
        report(context)
    }

    /**
     * Reports whether a cable, dock or wireless pad supplies power. It reads
     * the sticky broadcast rather than BatteryManager.isCharging, which
     * `dumpsys battery set ac 1` does not move on an emulator. A full battery on
     * the charger reports FULL, which counts as charging.
     */
    fun charging(context: Context): Boolean {
        val now = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        if (now != null) {
            val plugged = now.getIntExtra(BatteryManager.EXTRA_PLUGGED, -1)
            if (plugged > 0) return true
            val status = now.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
            if (status == BatteryManager.BATTERY_STATUS_CHARGING ||
                status == BatteryManager.BATTERY_STATUS_FULL
            ) {
                return true
            }
            if (plugged == 0 || status != -1) return false
        }
        // No broadcast yet, as in the seconds after a boot; assume charging so
        // runs go through.
        return context.getSystemService(BatteryManager::class.java)?.isCharging ?: true
    }

    /**
     * Reports whether the phone is on wifi or ethernet rather than mobile data,
     * regardless of cost. No network at all counts as not on wifi.
     */
    fun onWifi(context: Context): Boolean {
        val manager = context.getSystemService(ConnectivityManager::class.java) ?: return false
        val caps = manager.getNetworkCapabilities(manager.activeNetwork ?: return false)
            ?: return false
        return caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
    }

    /**
     * Returns the battery level from 0 to 100, or -1 when unknown, from the
     * same sticky broadcast as `charging`. The level is scaled, since a device
     * may count in other units than percent.
     */
    fun batteryLevel(context: Context): Int {
        val now = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            ?: return -1
        val level = now.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val scale = now.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
        if (level < 0 || scale <= 0) return -1
        return level * 100 / scale
    }

    /**
     * Reports whether the phone is roaming. NET_CAPABILITY_NOT_ROAMING needs
     * API 28, and below that, or when unknown, the answer is not roaming so
     * runs are not held.
     */
    fun roaming(context: Context): Boolean {
        if (android.os.Build.VERSION.SDK_INT < 28) return false
        val manager = context.getSystemService(ConnectivityManager::class.java) ?: return false
        val caps = manager.getNetworkCapabilities(manager.activeNetwork ?: return false)
            ?: return false
        return !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_ROAMING)
    }

    /**
     * Reports whether the connection is metered, which a wifi hotspot can be.
     * No connection at all counts as metered.
     */
    fun metered(context: Context): Boolean {
        val manager = context.getSystemService(ConnectivityManager::class.java) ?: return true
        val caps = manager.getNetworkCapabilities(manager.activeNetwork ?: return true)
            ?: return true
        return !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
    }

    /**
     * Reports whether Android is keeping this app off a network that is there.
     * Android 16 cuts an app without the battery exemption off the network a
     * few seconds after it leaves the screen, while the engine and its clock
     * live on. A run the clock starts then fails on its first lookup.
     *
     * The deprecated call is the one that answers at once and tells a blocked
     * network from none; `activeNetwork` is null for both.
     */
    @Suppress("DEPRECATION")
    fun blocked(context: Context): Boolean {
        val manager = context.getSystemService(ConnectivityManager::class.java) ?: return false
        return manager.activeNetworkInfo?.detailedState == NetworkInfo.DetailedState.BLOCKED
    }

    /**
     * Reports whether the phone has no network at all, as when a battery saver
     * turns wifi off for the night. It is sent beside the reason rather than as
     * one, since only the jobs that reach a server need a network.
     */
    @Suppress("DEPRECATION")
    fun offline(context: Context): Boolean {
        val manager = context.getSystemService(ConnectivityManager::class.java) ?: return false
        fun route(network: Network) = manager.getNetworkCapabilities(network)?.let {
            Route(it.hasTransport(NetworkCapabilities.TRANSPORT_VPN), it.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET))
        }
        return cutOff(manager.activeNetwork?.let(::route), manager.allNetworks.mapNotNull(::route))
    }

    /** The wifi the phone's traffic leaves by: its name and the phone's addresses on it. */
    data class Wifi(val name: String, val addresses: List<String>)

    /**
     * Returns the wifi the phone's traffic leaves by, or null when it leaves
     * by another network or Android does not say which wifi it is. Android
     * names it only to an app with location access while the location is on,
     * and in the background only with access all the time. The engine checks
     * the addresses against its own way out before it lets a job go without
     * its VPN.
     */
    @Suppress("DEPRECATION")
    fun wifi(context: Context): Wifi? {
        if (wifiAccess(context) == "none" || !locationOn(context)) return null
        val manager = context.getSystemService(ConnectivityManager::class.java) ?: return null
        val active = manager.activeNetwork ?: return null
        val caps = manager.getNetworkCapabilities(active) ?: return null
        // Behind another app's VPN the traffic leaves by that VPN, wherever
        // the phone is.
        if (!caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
            caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
        ) {
            return null
        }
        val wifi = context.applicationContext.getSystemService(WifiManager::class.java) ?: return null
        val name = ssidOf(wifi.connectionInfo?.ssid ?: return null) ?: return null
        val addresses = manager.getLinkProperties(active)?.let(::addressesOf).orEmpty()
        return if (addresses.isEmpty()) null else Wifi(name, addresses)
    }

    private fun addressesOf(link: LinkProperties): List<String> =
        link.linkAddresses.mapNotNull { it.address?.hostAddress?.substringBefore('%') }

    /**
     * How far the location access goes that naming the wifi needs: "none",
     * "foreground" while the app shows, or "always". Before Android 10 there
     * is no separate access for the background.
     */
    fun wifiAccess(context: Context): String {
        fun granted(p: String) = context.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED
        return when {
            !granted(Manifest.permission.ACCESS_FINE_LOCATION) -> "none"
            Build.VERSION.SDK_INT < Build.VERSION_CODES.Q -> "always"
            granted(Manifest.permission.ACCESS_BACKGROUND_LOCATION) -> "always"
            else -> "foreground"
        }
    }

    /** Reports whether the location is switched on, without which Android names no wifi. */
    @Suppress("DEPRECATION")
    fun locationOn(context: Context): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            return context.getSystemService(LocationManager::class.java)?.isLocationEnabled ?: false
        }
        return Settings.Secure.getInt(
            context.contentResolver,
            Settings.Secure.LOCATION_MODE,
            Settings.Secure.LOCATION_MODE_OFF,
        ) != Settings.Secure.LOCATION_MODE_OFF
    }

    /** Has the next report read the wifi again, after a network or the access changed. */
    fun wifiChanged(context: Context) {
        synchronized(Device) { wifiOld = true }
        report(context)
    }

    private fun wifiNow(context: Context, fresh: Boolean): Wifi? = synchronized(Device) {
        if (fresh || wifiOld) {
            wifiSeen = wifi(context)
            wifiOld = false
        }
        wifiSeen
    }

    /**
     * Waits up to three seconds for Android to let the app onto the network. A
     * wake-up lifts the block as it starts, and the news can arrive a moment
     * after the run's first line.
     */
    fun awaitUnblocked(context: Context) {
        repeat(30) {
            if (!blocked(context)) return
            Thread.sleep(100)
        }
    }

    /**
     * Returns the first condition holding automatic runs, as a sentence for the
     * engine's log, or an empty string. deviceConditions.ts checks in the same
     * order, without the block: a screen that is showing is never blocked.
     */
    fun reason(context: Context): String {
        if (onlyCharging(context) && !charging(context)) {
            return "this phone is not charging"
        }
        // The floor applies only off the charger; a phone on the cable is climbing.
        val floor = minBattery(context)
        if (floor > 0 && !charging(context)) {
            val level = batteryLevel(context)
            if (level in 0 until floor) {
                return "this phone is below $floor percent"
            }
        }
        // Before the network conditions, which cannot see a network Android
        // keeps from the app and would name the wrong reason. The held run
        // goes with the next wake-up, which Android lets onto the network.
        if (blocked(context)) {
            return "Android keeps this app off the network in the background"
        }
        if (onlyWifi(context) && !onWifi(context)) {
            return "this phone is not on wifi"
        }
        if (notRoaming(context) && roaming(context)) {
            return "this phone is roaming"
        }
        if (notMetered(context) && metered(context)) {
            return "this connection is metered"
        }
        return ""
    }

    /**
     * Sends the verdict to the engine unless it already has it. The request
     * runs on its own thread, since this is called from broadcast receivers on
     * the main thread.
     */
    @Synchronized
    fun report(context: Context) {
        val why = reason(context)
        val now = verdict(why, link(context), wifiNow(context, fresh = false))
        if (now == sent || now == inFlight) return
        // Claimed before the thread starts, since a cable going in fires
        // several broadcasts a second.
        inFlight = now
        android.util.Log.i("ArrowLoop", if (why.isEmpty()) "nothing holds automatic runs" else "holding automatic runs: $why")
        Thread { send(context, now) }.start()
    }

    private fun link(context: Context): Link {
        val on = !offline(context)
        return Link(!on, on && !onWifi(context), on && metered(context), on && roaming(context))
    }

    /**
     * Sends the verdict on the calling thread and reports whether the engine
     * took it, for a caller that must not go on before it has. The wifi is
     * read again, since a wake-up can come long after the last network change.
     */
    fun reportNow(context: Context): Boolean =
        send(context, verdict(reason(context), link(context), wifiNow(context, fresh = true)))

    private fun send(context: Context, now: String): Boolean {
        return try {
            // The token goes only to a listener that proves it is our engine,
            // since another app can hold the port while ours is still starting.
            Engine.answers(context) && Engine.connect(context, "/api/device").run {
                requestMethod = "PUT"
                doOutput = true
                connectTimeout = 2000
                readTimeout = 2000
                setRequestProperty("Content-Type", "application/json")
                outputStream.use { it.write(now.toByteArray()) }
                val took = responseCode in 200..299
                disconnect()
                if (took) synchronized(Device) { sent = now }
                took
            }
        } catch (_: Exception) {
            // The engine is not up; `sent` stays unchanged so the next
            // broadcast tries again.
            false
        } finally {
            synchronized(Device) { if (inFlight == now) inFlight = null }
        }
    }

    /**
     * Starts listening and reports once the engine answers, since a phone
     * already on the charger sends no broadcast.
     */
    fun watch(caller: Context) {
        // Android drops a receiver along with the service that registered it,
        // and the screens may still need it after a wake-up's service is gone.
        val context = caller.applicationContext
        if (power == null) {
            power = object : BroadcastReceiver() {
                override fun onReceive(c: Context, i: Intent) = report(context)
            }
            // ACTION_BATTERY_CHANGED cannot be declared in the manifest.
            val filter = IntentFilter().apply {
                addAction(Intent.ACTION_POWER_CONNECTED)
                addAction(Intent.ACTION_POWER_DISCONNECTED)
                addAction(Intent.ACTION_BATTERY_CHANGED)
            }
            context.registerReceiver(power, filter)
        }
        if (network == null) {
            val manager = context.getSystemService(ConnectivityManager::class.java)
            if (manager != null) {
                val settled = Runnable { wifiChanged(context) }
                fun changed() {
                    wifiChanged(context)
                    main.removeCallbacks(settled)
                    main.postDelayed(settled, SETTLE_MS)
                }
                val callback = object : ConnectivityManager.NetworkCallback() {
                    override fun onAvailable(n: Network) = changed()
                    override fun onLost(n: Network) = changed()
                    override fun onCapabilitiesChanged(n: Network, c: NetworkCapabilities) = changed()
                    override fun onLinkPropertiesChanged(n: Network, l: LinkProperties) = changed()
                    override fun onBlockedStatusChanged(n: Network, blocked: Boolean) =
                        report(context)
                }
                manager.registerDefaultNetworkCallback(callback)
                network = callback
            }
        }
        if (renew == null) {
            renew = object : Runnable {
                override fun run() {
                    synchronized(Device) {
                        sent = null
                        wifiOld = true
                    }
                    report(context)
                    main.postDelayed(this, RENEW_MS)
                }
            }.also { main.postDelayed(it, RENEW_MS) }
        }
        Thread { if (Engine.awaitAnswer(context)) report(context) }.start()
    }

    /** Stops listening when the service goes down. */
    fun forget(caller: Context) {
        val context = caller.applicationContext
        power?.let {
            try {
                context.unregisterReceiver(it)
            } catch (_: IllegalArgumentException) {
                // Already unregistered.
            }
        }
        power = null
        network?.let {
            try {
                context.getSystemService(ConnectivityManager::class.java)?.unregisterNetworkCallback(it)
            } catch (_: IllegalArgumentException) {
            }
        }
        network = null
        renew?.let { main.removeCallbacks(it) }
        renew = null
        sent = null
        inFlight = null
        wifiSeen = null
        wifiOld = true
    }

    private fun prefs(context: Context) =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}

/**
 * The wifi's name from WifiInfo's form of it: in quotes when it reads as text,
 * as hex digits when it does not, and "<unknown ssid>" when Android keeps it
 * back. Outside Device, which a unit test cannot load.
 */
internal fun ssidOf(raw: String): String? = when {
    raw == WifiManager.UNKNOWN_SSID || raw.isEmpty() -> null
    raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"') -> raw.substring(1, raw.length - 1).ifEmpty { null }
    else -> raw
}

/** What one of the phone's networks is: another app's VPN, and whether it is meant to reach the internet. */
internal data class Route(val vpn: Boolean, val internet: Boolean)

/**
 * Reports whether nothing the phone sends gets out. A VPN or firewall app can
 * keep its tunnel up with wifi and mobile data off, and Android then names the
 * tunnel as the active network.
 */
internal fun cutOff(active: Route?, all: List<Route>): Boolean =
    active == null || active.vpn && all.none { !it.vpn && it.internet }

/** What the phone's network is to a job that uses only some of them. */
internal data class Link(val offline: Boolean, val mobile: Boolean, val metered: Boolean, val roaming: Boolean)

/** The body the engine gets (hold.Device), which also tells a new verdict from the last. */
internal fun verdict(reason: String, link: Link, wifi: Device.Wifi?): String {
    val on = wifi?.let { w ->
        val addresses = w.addresses.joinToString(",") { quote(it) }
        ""","wifi":{"name":${quote(w.name)},"addresses":[$addresses]}"""
    }.orEmpty()
    val network = """"offline":${link.offline},"mobile":${link.mobile},"metered":${link.metered},"roaming":${link.roaming}"""
    return """{"reason":${quote(reason)},$network$on}"""
}

/**
 * Encodes a string as a JSON string literal. A wifi's name can hold any
 * character, and one the engine cannot read would lose the whole report.
 */
internal fun quote(s: String): String {
    val out = StringBuilder("\"")
    for (c in s) {
        when {
            c == '"' -> out.append("\\\"")
            c == '\\' -> out.append("\\\\")
            c < ' ' -> out.append("\\u%04x".format(c.code))
            else -> out.append(c)
        }
    }
    return out.append('"').toString()
}
