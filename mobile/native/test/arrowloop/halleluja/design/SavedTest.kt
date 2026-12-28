package arrowloop.halleluja.design

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.IOException

class SavedTest {

    /** The file as the save dialog leaves it, empty, and null once it is removed. */
    private var file: String? = ""

    private fun save(
        bytes: () -> ByteArray = { "the settings".toByteArray() },
        write: (ByteArray) -> Long = { put(it) },
        remove: () -> Unit = { file = null },
    ) = writeWhole(bytes, write, remove, empty = { file = "" })

    private fun put(bytes: ByteArray): Long {
        file = String(bytes)
        return bytes.size.toLong()
    }

    @Test
    fun `a file that arrives whole stays`() {
        save()
        assertEquals("the settings", file)
    }

    @Test
    fun `a file whose size nobody can tell stays`() {
        save(write = {
            put(it)
            -1
        })
        assertEquals("the settings", file)
    }

    @Test
    fun `a file that breaks off is reported and removed`() {
        val broken = assertThrows(IOException::class.java) {
            save(write = {
                put(it.copyOf(4))
                throw IOException("no space left")
            })
        }
        assertEquals("no space left", broken.message)
        assertNull(file)
    }

    @Test
    fun `a file shorter than what was written is reported and removed`() {
        assertThrows(IOException::class.java) { save(write = { put(it.copyOf(4)) }) }
        assertNull(file)
    }

    @Test
    fun `a broken file that cannot be removed is emptied`() {
        assertThrows(IOException::class.java) {
            save(write = { put(it.copyOf(4)) }, remove = { throw UnsupportedOperationException() })
        }
        assertEquals("", file)
    }

    @Test
    fun `nothing is left when there is nothing to write`() {
        assertThrows(IOException::class.java) { save(bytes = { throw IOException("the engine is gone") }) }
        assertNull(file)
    }
}
