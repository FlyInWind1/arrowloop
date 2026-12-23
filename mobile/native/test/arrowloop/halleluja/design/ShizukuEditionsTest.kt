package arrowloop.halleluja.design

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ShizukuEditionsTest {

    private val shared = "moe.shizuku.privileged.api"

    private fun app(edition: ShizukuEdition, packageName: String = edition.packageName, opens: Boolean = true) =
        ShizukuApp(packageName, "Shizuku", edition.certificate, opens)

    private val selfBuilt = ShizukuApp(shared, "My Shizuku", null, opens = true)
    private val compatHub = app(ShizukuEdition.PLUS, shared, opens = false)

    @Test
    fun `the signing key tells apart what shares one package name`() {
        for (edition in listOf(ShizukuEdition.NEXT, ShizukuEdition.SKY_BOY, ShizukuEdition.ORIGINAL)) {
            assertEquals(shared, edition.packageName)
            assertEquals(edition, app(edition).edition)
        }
    }

    @Test
    fun `a package name of its own is enough to know an edition`() {
        assertEquals(ShizukuEdition.SHEVERY, ShizukuApp("com.hamondev.shevery", "Shevery", null, opens = true).edition)
        assertEquals(ShizukuEdition.PLUS, ShizukuApp("af.shizuku.plus.api", "Shizuku+", null, opens = true).edition)
    }

    @Test
    fun `Shizuku+ is known under the shared name too`() {
        assertEquals(ShizukuEdition.PLUS, app(ShizukuEdition.PLUS, shared).edition)
    }

    @Test
    fun `a self-built fork is installed without being named`() {
        val apps = ShizukuApps.of(listOf(selfBuilt)) { null }
        assertTrue(apps.editions.isEmpty())
        assertNull(apps.current)
        assertTrue(apps.unknown)
        assertEquals("My Shizuku", apps.shared?.label)
    }

    @Test
    fun `a helper without a page is no edition but keeps the shared name taken`() {
        val apps = ShizukuApps.of(listOf(compatHub, app(ShizukuEdition.PLUS))) { null }
        assertEquals(setOf(ShizukuEdition.PLUS), apps.editions)
        assertEquals(ShizukuEdition.PLUS, apps.current)
        assertFalse(apps.unknown)
        assertEquals(compatHub, apps.shared)
    }

    @Test
    fun `of several editions only the one known to run is current`() {
        val two = listOf(app(ShizukuEdition.NEXT), app(ShizukuEdition.SHEVERY))
        assertNull(ShizukuApps.of(two) { null }.current)
        assertEquals(ShizukuEdition.SHEVERY, ShizukuApps.of(two) { "com.hamondev.shevery" }.current)
        assertEquals(ShizukuEdition.NEXT, ShizukuApps.of(two) { shared }.current)
    }

    @Test
    fun `a running fork without a name leaves the others unmarked`() {
        assertNull(ShizukuApps.of(listOf(selfBuilt, app(ShizukuEdition.SHEVERY))) { shared }.current)
    }

    @Test
    fun `the server is asked where it runs from only when that decides something`() {
        ShizukuApps.of(listOf(app(ShizukuEdition.NEXT))) { throw AssertionError("asked") }
    }

    @Test
    fun `the server is known by the APK it runs from`() {
        assertEquals("com.hamondev.shevery", shizukuPackageAt("/data/app/~~kT3w==/com.hamondev.shevery-9xQ==/base.apk"))
        assertEquals(shared, shizukuPackageAt("/data/app/moe.shizuku.privileged.api-Zk1==/base.apk"))
        assertNull(shizukuPackageAt("/data/local/tmp/shizuku.dex"))
        assertNull(shizukuPackageAt(""))
    }
}
