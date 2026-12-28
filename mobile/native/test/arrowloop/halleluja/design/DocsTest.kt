package arrowloop.halleluja.design

import android.app.AuthenticationRequiredException
import java.io.Closeable
import java.io.FileNotFoundException
import java.io.IOException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class DocsTest {

    private class Connection : Closeable {
        var closed = false
        override fun close() {
            closed = true
        }
    }

    @Test
    fun `an engine that hangs up in the middle of a file ends that request alone`() {
        val conn = Connection()
        val broken = IOException("Broken pipe")
        assertSame(broken, exchange(conn) { throw broken })
        assertTrue(conn.closed)
    }

    @Test
    fun `a request answered whole reports nothing`() {
        val conn = Connection()
        assertNull(exchange(conn) {})
        assertTrue(conn.closed)
    }

    @Test
    fun `a provider asking for its user is answered as locked, not as a refusal`() {
        assertEquals("locked", refusal(authenticationRequired()))
        assertEquals("denied", refusal(SecurityException("not allowed")))
        assertEquals("missing", refusal(FileNotFoundException("gone")))
        assertNull(refusal(IllegalArgumentException("no such column")))
    }

    @Test
    fun `a name that would lead out of its folder is no name for a file`() {
        for (name in listOf("", ".", "..", "../../other", "a/b", "a\u0000b")) assertFalse(name, isFileName(name))
        for (name in listOf("a", ".nomedia", "...", "a..b", "a\\b")) assertTrue(name, isFileName(name))
    }

    @Test
    fun `a shared folder always gets a name a path can hold`() {
        assertEquals("a_b", folderName("a/b"))
        assertEquals("a_b", folderName("a\u0000b"))
        for (name in listOf("", "  ", ".", "..")) assertEquals("folder", folderName(name))
    }

    // android.jar's constructors only throw in a unit test, and the class
    // check needs no more than an instance.
    private fun authenticationRequired(): Exception {
        val unsafe = Class.forName("sun.misc.Unsafe").getDeclaredField("theUnsafe").apply { isAccessible = true }.get(null)
        val make = unsafe.javaClass.getMethod("allocateInstance", Class::class.java)
        return make.invoke(unsafe, AuthenticationRequiredException::class.java) as Exception
    }
}

class FolderNamesTest {

    private val a = "content://one/tree/primary%3ADocuments"
    private val b = "content://two/tree/Documents"
    private val c = "content://three/tree/Documents"

    private val treeId = { _: String -> "primary:Documents" }

    @Test
    fun `folders with the same name are numbered in the order they were added`() {
        val given = folderNames(listOf(a, b), emptyMap(), treeId) { "Documents" }
        assertEquals(mapOf(a to "Documents", b to "Documents 2"), given.names)
        assertEquals(given.names, given.keep)
    }

    @Test
    fun `a folder keeps its name when another one with the same name is removed`() {
        val kept = mapOf(a to "Documents", b to "Documents 2")
        assertEquals(mapOf(b to "Documents 2"), folderNames(listOf(b), kept, treeId) { "Documents" }.names)
    }

    @Test
    fun `a new folder never takes the name of one that was removed`() {
        val kept = mapOf(a to "Documents", b to "Documents 2")
        assertEquals(
            mapOf(b to "Documents 2", c to "Documents 3"),
            folderNames(listOf(b, c), kept, treeId) { "Documents" }.names,
        )
    }

    @Test
    fun `a folder picked again gets its old name back`() {
        val kept = mapOf(a to "Documents", b to "Documents 2")
        assertEquals(
            mapOf(b to "Documents 2", a to "Documents"),
            folderNames(listOf(b, a), kept, treeId) { "Documents" }.names,
        )
    }

    @Test
    fun `a folder its app renamed keeps the name the jobs know`() {
        val kept = mapOf(a to "Documents")
        val given = folderNames(listOf(a), kept, treeId) { "Notes" }
        assertEquals(mapOf(a to "Documents"), given.names)
        assertEquals(emptyMap<String, String>(), given.keep)
    }

    @Test
    fun `a folder its app does not answer for goes by its tree until the app names it`() {
        val first = folderNames(listOf(a), emptyMap(), treeId) { null }
        assertEquals(mapOf(a to "primary:Documents"), first.names)
        assertEquals(emptyMap<String, String>(), first.keep)

        val later = folderNames(listOf(a), first.keep, treeId) { "Documents" }
        assertEquals(mapOf(a to "Documents"), later.keep)
    }

    @Test
    fun `a folder added after one that is not named yet waits for that name`() {
        val given = folderNames(listOf(a, b), emptyMap(), treeId) { if (it == a) null else "Documents" }
        assertEquals(mapOf(a to "primary:Documents", b to "Documents"), given.names)
        assertEquals(emptyMap<String, String>(), given.keep)
    }
}
