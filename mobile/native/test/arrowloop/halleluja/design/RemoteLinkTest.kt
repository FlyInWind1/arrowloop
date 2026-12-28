package arrowloop.halleluja.design

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RemoteLinkTest {

    @Test
    fun `a tapped link to a web page or a mail address leaves the window`() {
        for (scheme in listOf("https", "http", "mailto", "HTTPS")) {
            assertTrue(scheme, leaves(scheme, tapped = true, wholePage = true))
        }
    }

    @Test
    fun `a page cannot open other apps on the phone`() {
        for (scheme in listOf("intent", "tel", "market", "arrowloop", "content", "file", null)) {
            assertFalse("$scheme", leaves(scheme, tapped = true, wholePage = true))
        }
    }

    @Test
    fun `a page opens nothing by itself`() {
        assertFalse(leaves("https", tapped = false, wholePage = true))
        assertFalse(leaves("https", tapped = true, wholePage = false))
    }
}
