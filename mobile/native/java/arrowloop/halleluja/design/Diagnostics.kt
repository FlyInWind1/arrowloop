package arrowloop.halleluja.design

import java.io.IOException
import java.net.HttpURLConnection

/** The bug report as the engine serves it, the zip the web's Bug report downloads. */
object Diagnostics {
    const val PATH = "/api/diagnostics"

    private val ERROR = Regex(""""error"\s*:\s*"((?:[^"\\]|\\.)*)"""")

    /** Reads the zip over call, opened on PATH. A refusal throws with the engine's own words. */
    fun read(call: HttpURLConnection): ByteArray {
        call.connectTimeout = 5000
        // The engine profiles itself for five seconds before it answers.
        call.readTimeout = 60000
        try {
            val code = call.responseCode
            if (code != HttpURLConnection.HTTP_OK) {
                val said = call.errorStream?.use { it.readBytes().toString(Charsets.UTF_8) }.orEmpty()
                val words = ERROR.find(said)?.groupValues?.get(1)?.replace(Regex("""\\(.)"""), "$1")
                throw IOException(words ?: "the engine answered $code")
            }
            return call.inputStream.use { it.readBytes() }
        } finally {
            call.disconnect()
        }
    }
}
