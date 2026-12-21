package arrowloop.halleluja.design

import org.junit.Assert.assertEquals
import org.junit.Test

class DueRequestTest {

    @Test
    fun `a wake-up by the clock asks for the due jobs alone`() {
        assertEquals("{}", dueRequest(null))
    }

    @Test
    fun `a change nobody could place asks for every watching job`() {
        assertEquals("""{"changed":true}""", dueRequest(MediaChange()))
    }

    @Test
    fun `a change names the files the media store placed`() {
        assertEquals(
            """{"changed":true,"paths":["/storage/emulated/0/DCIM/Camera/IMG_1.jpg","/storage/emulated/0/Pictures/a \"b\".png"]}""",
            dueRequest(MediaChange(listOf("/storage/emulated/0/DCIM/Camera/IMG_1.jpg", "/storage/emulated/0/Pictures/a \"b\".png"))),
        )
    }

    @Test
    fun `a change with files the media store lost says so`() {
        assertEquals(
            """{"changed":true,"paths":["/storage/emulated/0/DCIM/IMG_1.jpg"],"unresolved":true}""",
            dueRequest(MediaChange(listOf("/storage/emulated/0/DCIM/IMG_1.jpg"), unresolved = true)),
        )
        assertEquals("""{"changed":true,"unresolved":true}""", dueRequest(MediaChange(unresolved = true)))
    }
}
