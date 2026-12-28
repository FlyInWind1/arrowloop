package arrowloop.halleluja.design

import java.io.IOException

/**
 * Writes what bytes returns into a file Android's save dialog has just made.
 * write returns the size the file has afterwards, or a negative number where
 * nobody can tell. The file goes again when it did not arrive whole, or is
 * emptied where it cannot be removed, since half of one would pass for a good
 * file.
 */
internal fun writeWhole(bytes: () -> ByteArray, write: (ByteArray) -> Long, remove: () -> Unit, empty: () -> Unit) {
    try {
        val body = bytes()
        val arrived = write(body)
        if (arrived >= 0 && arrived != body.size.toLong()) {
            throw IOException("the file has $arrived bytes instead of ${body.size}")
        }
    } catch (e: Exception) {
        try {
            remove()
        } catch (_: Exception) {
            try {
                empty()
            } catch (_: Exception) {
                // The app that keeps the file lets nobody at it any more.
            }
        }
        throw e
    }
}
