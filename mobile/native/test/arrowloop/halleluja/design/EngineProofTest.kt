package arrowloop.halleluja.design

import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.FutureTask
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class EngineProofTest {

    /** Answers one request with the proof made from its challenge, and hands over what it was sent. */
    private class Listener(prove: (String) -> String?) {
        private val server = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))
        val address = "127.0.0.1:${server.localPort}"
        val heard = FutureTask {
            server.use {
                it.accept().use { conn ->
                    val lines = conn.getInputStream().bufferedReader().lineSequence().takeWhile { line -> line.isNotEmpty() }.toList()
                    val challenge = lines.first { line -> line.startsWith("X-ArrowLoop-Challenge: ") }.substringAfter(": ")
                    val proof = prove(challenge)?.let { p -> "X-ArrowLoop-Proof: $p\r\n" } ?: ""
                    conn.getOutputStream().write("HTTP/1.1 401 Unauthorized\r\n${proof}Content-Length: 0\r\nConnection: close\r\n\r\n".toByteArray())
                    lines.joinToString("\n")
                }
            }
        }.also { Thread(it).start() }
    }

    @Test
    fun `an engine that knows the key proves itself`() {
        assertTrue(proves(Listener { proofOf("the key", it) }.address, "the key", 2000))
    }

    @Test
    fun `a listener that knows only the token proves nothing`() {
        assertFalse(proves(Listener { proofOf("the token", it) }.address, "the key", 2000))
        assertFalse(proves(Listener { null }.address, "the key", 2000))
    }

    @Test
    fun `asking for the proof gives nothing away`() {
        val listener = Listener { null }
        proves(listener.address, "the key", 2000)
        val heard = listener.heard.get()
        assertFalse(heard, "the key" in heard || "X-ArrowLoop-Token" in heard)
    }

    @Test
    fun `nobody listening is no proof`() {
        val free = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { it.localPort }
        assertFalse(proves("127.0.0.1:$free", "the key", 2000))
    }
}
