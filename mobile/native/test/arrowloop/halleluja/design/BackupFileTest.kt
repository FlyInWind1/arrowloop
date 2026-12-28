package arrowloop.halleluja.design

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.IOException
import java.nio.file.Files

class BackupFileTest {

    @get:Rule
    val folder = TemporaryFolder()

    @Test
    fun `a backup replaces the file at its place instead of writing into it`() {
        val place = File(folder.root, "settings.json").apply { writeText("made by another app") }
        // A second name for the same file sees what is written into it.
        val same = File(folder.root, "same").toPath()
        Files.createLink(same, place.toPath())

        replace(place, "the settings".toByteArray())

        assertEquals("the settings", place.readText())
        assertEquals("made by another app", String(Files.readAllBytes(same)))
    }

    @Test
    fun `a backup that cannot be put in place leaves nothing behind`() {
        val taken = File(folder.root, "settings.json").apply { mkdir() }
        File(taken, "inside").writeText("x")

        assertThrows(IOException::class.java) { replace(taken, ByteArray(1)) }

        assertArrayEquals(arrayOf("settings.json"), folder.root.list())
    }
}
