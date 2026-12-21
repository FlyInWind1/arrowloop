package arrowloop.halleluja.design

import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.IOException
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.ServerSocket
import java.net.URL

/**
 * Diagnostics.read against a server that answers as the engine's
 * /api/diagnostics in internal/web/diagnostics.go does. A plain socket, since
 * the unit tests compile against Android's classes, which have no HTTP server.
 */
class DiagnosticsTest {

    @Volatile
    private var status = "200 OK"

    @Volatile
    private var body = ByteArray(0)

    private val socket = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))

    private val engine = Thread {
        try {
            while (true) socket.accept().use { client ->
                val input = client.getInputStream().bufferedReader()
                generateSequence { input.readLine() }.takeWhile { it.isNotEmpty() }.count()
                val head = "HTTP/1.1 $status\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n"
                client.getOutputStream().apply {
                    write(head.toByteArray())
                    write(body)
                    flush()
                }
            }
        } catch (_: Exception) {
            // The socket closed when the test ended.
        }
    }.apply { start() }

    @After
    fun stop() {
        socket.close()
        engine.join(1000)
    }

    private fun open() =
        URL("http://127.0.0.1:${socket.localPort}${Diagnostics.PATH}").openConnection() as HttpURLConnection

    @Test
    fun `the zip arrives byte for byte, zero bytes and all`() {
        body = byteArrayOf(0x50, 0x4b, 0x03, 0x04, 0x00, 0xff.toByte(), 0x00)
        assertArrayEquals(body, Diagnostics.read(open()))
    }

    @Test
    fun `a refusal says what the engine said`() {
        status = "500 Internal Server Error"
        body = """{"error":"build the bug report: no space left on device"}""".toByteArray()
        val refused = assertThrows(IOException::class.java) { Diagnostics.read(open()) }
        assertEquals("build the bug report: no space left on device", refused.message)
    }

    @Test
    fun `a refusal without the engine's words names the status`() {
        status = "502 Bad Gateway"
        body = "upstream gone".toByteArray()
        val refused = assertThrows(IOException::class.java) { Diagnostics.read(open()) }
        assertEquals("the engine answered 502", refused.message)
    }
}
