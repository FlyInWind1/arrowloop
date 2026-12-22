package arrowloop.halleluja.design

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.security.SecureRandom
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Keeps the secret that opens the engine's key.json sealed with a key that
 * never leaves the Android Keystore, so a copy of the app's files opens
 * nothing without the password. The engine runs in a process of its own and
 * cannot reach the Keystore, so it gets the secret at every start.
 */
object AppKey {

    /** security.DeviceKeyEnv. */
    private const val ENV = "ARROWLOOP_DEVICE_KEY"

    /**
     * The variable that hands the engine its secret, or nothing when the
     * Keystore cannot be used and the engine keeps its key by itself.
     */
    fun environment(context: Context, log: (String) -> Unit): Map<String, String> {
        val key = try {
            appKey(
                File(context.filesDir, "app.key.sealed"),
                File(Engine.home(context), "app.key"),
                KeystoreSealer,
                log,
            )
        } catch (e: Exception) {
            log("the key stays in app.key, since the Android Keystore cannot be used: ${e.javaClass.simpleName}")
            null
        }
        return key?.let { mapOf(ENV to it.joinToString("") { b -> "%02x".format(b) }) } ?: emptyMap()
    }
}

internal interface KeySealer {
    fun seal(plain: ByteArray): ByteArray

    /** Throws [SealingKeyGone] once nothing sealed before can open again. */
    fun open(sealed: ByteArray): ByteArray
}

/** The key the sealed file was made with is gone, which no retry brings back. */
internal class SealingKeyGone(message: String) : GeneralSecurityException(message)

/**
 * The engine's stores sealed with its key, which a lost key leaves unreadable:
 * security.keyedFiles in the engine apart from backup-lock.json. A backup
 * password that does not open keeps the targets out of the backups, and moved
 * aside it would let them go out unlocked.
 */
private val KEYED = listOf("security.json", "signin.json", "pairing.json", "group.json", "vpn.json")

/** security.KeyFileName, the engine's own key sealed to the one kept here and to the password. */
private const val ENGINE_KEY = "key.json"

/** Where a lost key's stores go, beside the engine's files. */
private const val LOST = "lost-key"

/** Stays in [LOST] until the person has read that the key is gone. */
private const val UNREAD = "unread"

/** Whether the Keystore lost the key and nobody has read so yet. */
internal fun keyLost(home: File) = File(File(home, LOST), UNREAD).exists()

internal fun keyLostRead(home: File) {
    File(File(home, LOST), UNREAD).delete()
}

/**
 * Returns the engine's key from [sealedFile], sealing it there on first use:
 * the key from the engine's [keyFile] if it has one, else a new one. The file
 * goes only once the sealed key has been read back and opened, since a key
 * lost is everything sealed with it lost. Once the Keystore has lost it
 * anyway, the engine starts over with a new key. Null leaves the key to the
 * engine, which reads its file or draws one as it does without the Keystore.
 */
internal fun appKey(sealedFile: File, keyFile: File, sealer: KeySealer, log: (String) -> Unit): ByteArray? {
    var inFile = readKeyFile(keyFile)
    if (sealedFile.exists()) {
        try {
            val key = sealer.open(sealedFile.readBytes())
            when {
                inFile == KeyFile.Missing -> {}
                inFile is KeyFile.Holds && inFile.key.contentEquals(key) -> keyFile.delete()
                else -> log("app.key does not hold the sealed key, which is the one in use, so the file is left as it is")
            }
            return key
        } catch (_: SealingKeyGone) {
            // A key in app.key may be what the stores were made with, and it
            // is the only one left to try.
            if (inFile is KeyFile.Holds) {
                sealedFile.delete()
                log("the Android Keystore lost the sealed key, so the key in app.key is sealed in its place")
            } else if (opensOtherwise(File(keyFile.parentFile, ENGINE_KEY))) {
                sealedFile.delete()
                log("the Android Keystore lost the key, so the engine asks once for the password")
            } else {
                startOver(sealedFile, keyFile)
                inFile = KeyFile.Missing
                log("the Android Keystore lost the key, so its stores went to $LOST and the engine starts with a new one")
            }
        } catch (e: Exception) {
            log("the sealed key does not open (${e.javaClass.simpleName}), so the engine keeps to app.key")
            return null
        }
    }

    val key = when (inFile) {
        is KeyFile.Holds -> inFile.key
        KeyFile.Missing -> ByteArray(32).also { SecureRandom().nextBytes(it) }
        // The engine knows whether anything was made with a key the file
        // should have held, and refuses to start if so.
        KeyFile.Other -> return null
    }
    try {
        sealInto(sealedFile, key, sealer)
    } catch (e: Exception) {
        log("the key stays in app.key, since the Android Keystore did not keep it: ${e.javaClass.simpleName}")
        return null
    }
    if (inFile is KeyFile.Holds) {
        if (keyFile.delete()) {
            log("moved the key from app.key into the Android Keystore")
        } else {
            log("the key is sealed in the Android Keystore, but app.key could not be removed")
        }
    }
    return key
}

/**
 * Whether the engine opens its key without the Keystore: with the password it
 * is sealed to as well, or because it lies there in clear. The engine leaves
 * out the fields it has nothing for.
 */
private fun opensOtherwise(engineKey: File): Boolean {
    if (!engineKey.exists()) return false
    val text = engineKey.readText()
    return "\"passwords\":" in text || "\"key\":" in text
}

/**
 * Moves what the lost key sealed out of the engine's way, so it starts as a
 * new install, and leaves a marker saying the key is gone. A file that cannot
 * be moved is removed, since the engine would refuse to start beside it.
 */
private fun startOver(sealedFile: File, keyFile: File) {
    val home = keyFile.parentFile
    val aside = File(home, LOST).apply { mkdirs() }
    for (file in listOf(sealedFile, keyFile) + (KEYED + ENGINE_KEY).map { File(home, it) }) {
        if (file.exists() && !file.renameTo(File(aside, file.name))) file.delete()
    }
    File(aside, UNREAD).createNewFile()
}

private fun sealInto(file: File, key: ByteArray, sealer: KeySealer) {
    val next = File(file.parentFile, "${file.name}.new")
    try {
        FileOutputStream(next).use {
            it.write(sealer.seal(key))
            it.fd.sync()
        }
        if (!sealer.open(next.readBytes()).contentEquals(key)) {
            throw IOException("the sealed key opens to another key")
        }
        if (!next.renameTo(file)) throw IOException("could not put ${file.name} in place")
    } finally {
        next.delete()
    }
}

private sealed interface KeyFile {
    object Missing : KeyFile
    class Holds(val key: ByteArray) : KeyFile
    /** Unfinished or not a key at all. */
    object Other : KeyFile
}

private fun readKeyFile(file: File): KeyFile {
    if (!file.exists()) return KeyFile.Missing
    val text = file.readText().trim().lowercase()
    if (text.length != 64 || text.any { it !in "0123456789abcdef" }) return KeyFile.Other
    return KeyFile.Holds(ByteArray(32) { text.substring(2 * it, 2 * it + 2).toInt(16).toByte() })
}

/** AES-GCM under a key the Keystore makes and never hands out. */
private object KeystoreSealer : KeySealer {

    private const val ALIAS = "arrowloop-app-key"
    private const val IV_SIZE = 12
    private const val TAG_BITS = 128

    private fun keyStore() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    private fun existingKey(): SecretKey =
        keyStore().getKey(ALIAS, null) as? SecretKey ?: throw SealingKeyGone("no key under $ALIAS")

    private fun keyForSealing(): SecretKey {
        (keyStore().getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    override fun seal(plain: ByteArray): ByteArray {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, keyForSealing())
        return cipher.iv + cipher.doFinal(plain)
    }

    override fun open(sealed: ByteArray): ByteArray {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, existingKey(), GCMParameterSpec(TAG_BITS, sealed, 0, IV_SIZE))
        return try {
            cipher.doFinal(sealed, IV_SIZE, sealed.size - IV_SIZE)
        } catch (_: AEADBadTagException) {
            // Sealed under another key than the one under the alias.
            throw SealingKeyGone("the sealed key does not match the key under $ALIAS")
        }
    }
}
