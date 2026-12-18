package arrowloop.halleluja.design

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class KeptTest {

    @Test
    fun `a file the provider has not taken yet reports the bytes written`() {
        val kept = Kept.written(88, modified = 1000, size = 0)
        val shown = shown(kept, modified = 1000, size = 0)
        assertEquals(88, shown.size)
        assertEquals(1000, shown.mtime)
    }

    @Test
    fun `a file the provider has not taken yet reports the time asked for`() {
        val kept = Kept.written(88, modified = 1000, size = 0).dated(5000)
        val shown = shown(kept, modified = 1000, size = 0)
        assertEquals(88, shown.size)
        assertEquals(5000, shown.mtime)
    }

    @Test
    fun `a provider that dates the empty file while it uploads still waits for its size`() {
        val kept = Kept.written(88, modified = 0, size = 0).dated(5000)
        val shown = shown(kept, modified = 1000, size = 0)
        assertEquals(88, shown.size)
        assertEquals(5000, shown.mtime)
    }

    @Test
    fun `the time asked for outlives the upload that lands the file`() {
        val kept = Kept.written(88, modified = 1000, size = 0).dated(5000)
        val landed = shown(kept, modified = 9000, size = 88)
        assertEquals(88, landed.size)
        assertEquals(5000, landed.mtime)
        val later = shown(landed.kept, modified = 9000, size = 88)
        assertEquals(5000, later.mtime)
    }

    @Test
    fun `a change after the upload landed shows the provider's own time`() {
        val kept = Kept.written(88, modified = 1000, size = 0).dated(5000)
        val landed = shown(kept, modified = 9000, size = 88)
        val changed = shown(landed.kept, modified = 9500, size = 88)
        assertEquals(9500, changed.mtime)
        assertNull(changed.kept)
    }

    @Test
    fun `a file written elsewhere to another size shows what the provider says`() {
        val kept = Kept.written(88, modified = 1000, size = 0).dated(5000)
        val shown = shown(kept, modified = 2000, size = 12)
        assertEquals(12, shown.size)
        assertEquals(2000, shown.mtime)
        assertNull(shown.kept)
    }

    @Test
    fun `a dated file keeps its time while it is unchanged`() {
        val kept = Kept.dated(5000, modified = 1000, size = 88)
        assertEquals(5000, shown(kept, modified = 1000, size = 88).mtime)
        assertNull(shown(kept, modified = 1001, size = 88).kept)
    }

    @Test
    fun `a time kept before sizes were kept still reads`() {
        val kept = Kept.decode("5000:1000:88")
        assertEquals(5000, shown(kept, modified = 1000, size = 88).mtime)
    }

    @Test
    fun `a kept file survives being stored and read back`() {
        val kept = Kept.written(88, modified = 1000, size = 0).dated(5000)
        val back = Kept.decode(kept.encode())
        assertEquals(88, shown(back, modified = 1000, size = 0).size)
        assertEquals(5000, shown(back, modified = 1000, size = 0).mtime)
    }

    @Test
    fun `a file without anything kept shows what the provider says`() {
        val shown = shown(null, modified = 1000, size = 88)
        assertEquals(88, shown.size)
        assertEquals(1000, shown.mtime)
    }
}
