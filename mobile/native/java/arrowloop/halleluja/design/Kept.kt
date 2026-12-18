package arrowloop.halleluja.design

/**
 * What the bridge keeps about one document: the time the engine asked for,
 * the size and time its provider reported then, and the bytes written into it
 * while the provider still reports the size from before. A provider such as
 * Cryptomator takes a file into its cache, uploads it later and reports the
 * old size until then, which the sync would read as a broken transfer.
 */
internal class Kept private constructor(
    val mtime: Long?,
    val modified: Long,
    val size: Long,
    val written: Long?,
) {
    fun dated(mtime: Long) = Kept(mtime, modified, size, written)

    fun landed(modified: Long, size: Long) = Kept(mtime, modified, size, null)

    fun encode() = listOf(mtime ?: "", modified, size, written ?: "").joinToString(":")

    companion object {
        fun written(written: Long, modified: Long, size: Long) = Kept(null, modified, size, written)

        fun dated(mtime: Long, modified: Long, size: Long) = Kept(mtime, modified, size, null)

        fun decode(text: String?): Kept? {
            val parts = text?.split(':') ?: return null
            if (parts.size < 3) return null
            val modified = parts[1].toLongOrNull() ?: return null
            val size = parts[2].toLongOrNull() ?: return null
            return Kept(parts[0].toLongOrNull(), modified, size, parts.getOrNull(3)?.toLongOrNull())
        }
    }
}

/** The size and time to report for a document, and what to keep about it from now on. */
internal class Shown(val size: Long, val mtime: Long, val kept: Kept?)

/**
 * The size and time to report for a document whose provider reports size and
 * modified. A write counts as waiting while the size is the one from before,
 * whatever happens to the time, since a provider may date the empty file it
 * created meanwhile. The first report of the written size is the upload
 * landing, which keeps the time asked for. Anything else is a change made
 * elsewhere.
 */
internal fun shown(kept: Kept?, modified: Long, size: Long): Shown {
    if (kept == null) return Shown(size, modified, null)
    val mtime = kept.mtime ?: modified
    if (kept.written != null) {
        if (size == kept.size) return Shown(kept.written, mtime, kept)
        if (size == kept.written) return Shown(size, mtime, kept.landed(modified, size))
        return Shown(size, modified, null)
    }
    if (modified == kept.modified && size == kept.size) return Shown(size, mtime, kept)
    return Shown(size, modified, null)
}
