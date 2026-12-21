package arrowloop.halleluja.design

/**
 * What a wake-up for a change to the phone's media knows of it: the files the
 * media store could place, and whether there were some it could not, such as
 * a photo already deleted. The empty change knows nothing, and the engine
 * answers it by running every job that watches a folder.
 */
data class MediaChange(val paths: List<String> = emptyList(), val unresolved: Boolean = false)

/**
 * The body of a wake-up's call to /api/run-due. The engine was not up to watch
 * while the app was closed, so a wake-up for a change asks it to run the
 * watching jobs the change reached as well as the due ones.
 */
internal fun dueRequest(change: MediaChange?): String {
    if (change == null) return "{}"
    val out = StringBuilder("""{"changed":true""")
    if (change.paths.isNotEmpty()) {
        out.append(""","paths":[""").append(change.paths.joinToString(",") { quote(it) }).append(']')
    }
    if (change.unresolved) out.append(""","unresolved":true""")
    return out.append('}').toString()
}

/**
 * Where a media store row's file lies: the path the store keeps for it, else
 * its folder under the root of the phone's own storage. The root of a card is
 * not known here, so a file on one the store gives no path for is not placed.
 */
internal fun mediaPath(data: String?, volume: String?, relative: String?, name: String?, primary: String): String? = when {
    !data.isNullOrEmpty() -> data
    volume == "external_primary" && relative != null && !name.isNullOrEmpty() ->
        listOf(primary.trimEnd('/'), relative.trim('/'), name).filter { it.isNotEmpty() }.joinToString("/")
    else -> null
}
