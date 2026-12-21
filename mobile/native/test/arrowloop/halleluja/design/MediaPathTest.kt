package arrowloop.halleluja.design

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class MediaPathTest {

    private val primary = "/storage/emulated/0"

    @Test
    fun `the path the media store keeps is the file's`() {
        assertEquals(
            "/storage/1234-ABCD/DCIM/IMG_1.jpg",
            mediaPath("/storage/1234-ABCD/DCIM/IMG_1.jpg", "1234-abcd", "DCIM/", "IMG_1.jpg", primary),
        )
    }

    @Test
    fun `without a kept path the file lies in its folder on the phone's own storage`() {
        assertEquals(
            "/storage/emulated/0/DCIM/Camera/IMG_1.jpg",
            mediaPath(null, "external_primary", "DCIM/Camera/", "IMG_1.jpg", primary),
        )
        assertEquals(
            "/storage/emulated/0/IMG_1.jpg",
            mediaPath("", "external_primary", "", "IMG_1.jpg", "$primary/"),
        )
    }

    @Test
    fun `a file on a card without a kept path cannot be placed`() {
        assertNull(mediaPath(null, "1234-abcd", "DCIM/", "IMG_1.jpg", primary))
    }

    @Test
    fun `a row without a name cannot be placed`() {
        assertNull(mediaPath(null, "external_primary", "DCIM/", null, primary))
    }
}
