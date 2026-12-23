package arrowloop.halleluja.design

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class MakerRulesTest {

    @Test
    fun `a phone that follows Android's own rules has no maker pages`() {
        assertTrue(MakerRules.pagesFor("Google").isEmpty())
    }

    @Test
    fun `the maker is found however the phone writes its name`() {
        assertEquals("com.oneplus.security", MakerRules.pagesFor("OnePlus").first().app)
        assertEquals("com.samsung.android.lool", MakerRules.pagesFor("samsung").first().app)
        assertEquals("com.huawei.systemmanager", MakerRules.pagesFor("HUAWEI").first().app)
    }

    @Test
    fun `a brand opens the pages of the maker behind it`() {
        assertEquals(MakerRules.pagesFor("Xiaomi"), MakerRules.pagesFor("POCO"))
        assertEquals(MakerRules.pagesFor("OPPO"), MakerRules.pagesFor("realme"))
    }
}
