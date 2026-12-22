package arrowloop.halleluja.design

import java.io.File
import java.security.GeneralSecurityException
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** Seals with a key of its own, as the Keystore would with one it keeps. */
private open class TestSealer : KeySealer {
    private val key = SecretKeySpec(ByteArray(32) { 7 }, "AES")

    override fun seal(plain: ByteArray): ByteArray {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        val iv = ByteArray(12) { 1 }
        cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, iv))
        return iv + cipher.doFinal(plain)
    }

    override fun open(sealed: ByteArray): ByteArray {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, sealed, 0, 12))
        return cipher.doFinal(sealed, 12, sealed.size - 12)
    }
}

/** Stands for a Keystore that lost the key a sealed file was made with. */
private class ForgetfulSealer : TestSealer() {
    override fun open(sealed: ByteArray): ByteArray = try {
        super.open(sealed)
    } catch (_: AEADBadTagException) {
        throw SealingKeyGone("no key under the alias")
    }
}

class AppKeyTest {

    @get:Rule
    val folder = TemporaryFolder()

    private val keyA = ByteArray(32) { 0xaa.toByte() }
    private val keyB = ByteArray(32) { 0xbb.toByte() }
    private val logged = mutableListOf<String>()

    private val sealed get() = File(folder.root, "app.key.sealed")
    private val keyFile get() = File(folder.root, "app.key")

    private fun hex(key: ByteArray) = key.joinToString("") { "%02x".format(it) } + "\n"

    private fun load(sealer: KeySealer = TestSealer()) = appKey(sealed, keyFile, sealer) { logged.add(it) }

    @Test
    fun `a new install seals a new key and writes no key file`() {
        val key = load()
        assertNotNull(key)
        assertEquals(32, key!!.size)
        assertFalse(keyFile.exists())
        assertArrayEquals(key, load())
    }

    @Test
    fun `a key file is sealed and removed`() {
        keyFile.writeText(hex(keyA))
        assertArrayEquals(keyA, load())
        assertFalse(keyFile.exists())
        assertArrayEquals(keyA, TestSealer().open(sealed.readBytes()))
        assertEquals(1, logged.size)
    }

    @Test
    fun `a key file left beside the same sealed key is removed`() {
        sealed.writeBytes(TestSealer().seal(keyA))
        keyFile.writeText(hex(keyA))
        assertArrayEquals(keyA, load())
        assertFalse(keyFile.exists())
    }

    @Test
    fun `the sealed key wins over another in the file, which is left alone`() {
        sealed.writeBytes(TestSealer().seal(keyA))
        keyFile.writeText(hex(keyB))
        assertArrayEquals(keyA, load())
        assertEquals(hex(keyB), keyFile.readText())
        assertEquals(1, logged.size)
    }

    @Test
    fun `a Keystore that refuses to seal leaves the key in the file`() {
        keyFile.writeText(hex(keyA))
        val refusing = object : TestSealer() {
            override fun seal(plain: ByteArray): ByteArray = throw GeneralSecurityException("refused")
        }
        assertNull(load(refusing))
        assertEquals(hex(keyA), keyFile.readText())
        assertFalse(sealed.exists())
        assertEquals(1, logged.size)
    }

    @Test
    fun `a sealed key that opens to another key is dropped and the file kept`() {
        keyFile.writeText(hex(keyA))
        val garbling = object : TestSealer() {
            override fun open(sealed: ByteArray): ByteArray = super.open(sealed).also { it[0] = 0 }
        }
        assertNull(load(garbling))
        assertEquals(hex(keyA), keyFile.readText())
        assertFalse(sealed.exists())
        assertFalse(File(folder.root, "app.key.sealed.new").exists())
    }

    @Test
    fun `a sealed key that no longer opens leaves the key to the engine`() {
        sealed.writeBytes(ByteArray(60) { 3 })
        keyFile.writeText(hex(keyA))
        assertNull(load())
        assertEquals(hex(keyA), keyFile.readText())
    }

    @Test
    fun `an unfinished key file is left to the engine`() {
        keyFile.writeText("3f9a")
        assertNull(load())
        assertEquals("3f9a", keyFile.readText())
        assertFalse(sealed.exists())
    }

    @Test
    fun `a start that dies before removing the key file leaves the next one the same key`() {
        keyFile.writeText(hex(keyA))
        val dying = object : TestSealer() {
            override fun seal(plain: ByteArray): ByteArray {
                val out = super.seal(plain)
                sealed.writeBytes(out)
                throw IllegalStateException("died")
            }
        }
        assertNull(load(dying))
        assertTrue(keyFile.exists())
        assertArrayEquals(keyA, load())
        assertFalse(keyFile.exists())
    }

    private val keyed = listOf("security.json", "signin.json", "pairing.json", "group.json", "vpn.json")

    @Test
    fun `a lost key leaves the backup password where it is`() {
        sealed.writeBytes(ByteArray(60) { 3 })
        val lock = File(folder.root, "backup-lock.json").apply { writeText("{}") }
        assertNotNull(load(ForgetfulSealer()))
        assertTrue(keyLost(folder.root))
        assertEquals("{}", lock.readText())
    }

    @Test
    fun `a key the Keystore lost starts the engine over with a new key`() {
        sealed.writeBytes(ByteArray(60) { 3 })
        keyed.forEach { File(folder.root, it).writeText("{}") }
        val sealer = ForgetfulSealer()
        val key = load(sealer)
        assertNotNull(key)
        assertEquals(32, key!!.size)
        assertArrayEquals(key, sealer.open(sealed.readBytes()))
        assertFalse(keyFile.exists())
        for (name in keyed) {
            assertFalse(name, File(folder.root, name).exists())
            assertEquals(name, "{}", File(File(folder.root, "lost-key"), name).readText())
        }
        assertArrayEquals(key, load(sealer))
    }

    @Test
    fun `a lost key leaves everything in place while the password still opens it`() {
        sealed.writeBytes(ByteArray(60) { 3 })
        val engineKey = File(folder.root, "key.json").apply { writeText("{\"version\":1,\"machine\":{},\"passwords\":{\"app\":{}}}") }
        keyed.forEach { File(folder.root, it).writeText("{}") }
        val sealer = ForgetfulSealer()
        val key = load(sealer)
        assertNotNull(key)
        assertArrayEquals(key, sealer.open(sealed.readBytes()))
        assertTrue(engineKey.exists())
        for (name in keyed) assertTrue(name, File(folder.root, name).exists())
        assertFalse(keyLost(folder.root))
    }

    @Test
    fun `a lost key takes the engine's own key with it when nothing else opens that`() {
        sealed.writeBytes(ByteArray(60) { 3 })
        File(folder.root, "key.json").writeText("{\"version\":1,\"machine\":{}}")
        assertNotNull(load(ForgetfulSealer()))
        assertFalse(File(folder.root, "key.json").exists())
        assertTrue(File(File(folder.root, "lost-key"), "key.json").exists())
        assertTrue(keyLost(folder.root))
    }

    @Test
    fun `a lost key is told once`() {
        assertFalse(keyLost(folder.root))
        sealed.writeBytes(ByteArray(60) { 3 })
        load(ForgetfulSealer())
        assertTrue(keyLost(folder.root))
        keyLostRead(folder.root)
        assertFalse(keyLost(folder.root))
        load(ForgetfulSealer())
        assertFalse(keyLost(folder.root))
    }

    @Test
    fun `a lost key gives way to the key in app key`() {
        sealed.writeBytes(ByteArray(60) { 3 })
        keyFile.writeText(hex(keyA))
        File(folder.root, "pairing.json").writeText("{}")
        val sealer = ForgetfulSealer()
        assertArrayEquals(keyA, load(sealer))
        assertArrayEquals(keyA, sealer.open(sealed.readBytes()))
        assertFalse(keyFile.exists())
        assertTrue(File(folder.root, "pairing.json").exists())
        assertFalse(keyLost(folder.root))
    }
}
