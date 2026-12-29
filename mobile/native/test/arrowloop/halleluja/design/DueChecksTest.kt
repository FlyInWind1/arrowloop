package arrowloop.halleluja.design

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.ServerSocket
import java.net.URL
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

class DueChecksTest {

    private val did = mutableListOf<String>()

    private fun work(checks: DueChecks, due: () -> Boolean, busy: () -> Boolean = { false }) =
        checks.work(due, busy, make = { did += "check" }, rest = { did += "rest" })

    @Test
    fun `every job that is due is checked in one wake-up`() {
        var left = 3
        work(DueChecks(), due = { left-- > 0 })
        assertEquals(listOf("check", "check", "check"), did)
    }

    @Test
    fun `nothing is checked when no job is due`() {
        work(DueChecks(), due = { false })
        assertEquals(emptyList<String>(), did)
    }

    @Test
    fun `a check waits for the run that took its place and goes on after it`() {
        // While a run goes on the engine names no job.
        val due = mutableListOf(true, false, false, true, false)
        val busy = mutableListOf(true, true, false)
        work(DueChecks(), due = { due.removeAt(0) }, busy = { busy.removeAt(0) })
        assertEquals(listOf("check", "rest", "rest", "check"), did)
    }

    @Test
    fun `no further job is checked once Android has stopped the wake-up`() {
        val checks = DueChecks()
        checks.work(due = { true }, busy = { false }, make = { did += "check"; checks.stop() }, rest = {})
        assertEquals(listOf("check"), did)
    }

    /** What the engine got from a request that it leaves open until the caller closes it, or answers. */
    private class FakeEngine(private val answer: String?) : AutoCloseable {
        private val socket = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))
        val asked = CountDownLatch(1)
        val closed = CountDownLatch(1)
        var head = emptyList<String>()

        private val serving = thread {
            socket.accept().use { client ->
                val input = client.getInputStream().bufferedReader()
                head = generateSequence { input.readLine() }.takeWhile { it.isNotEmpty() }.toList()
                asked.countDown()
                if (answer != null) {
                    client.getOutputStream().write("HTTP/1.1 200 OK\r\nContent-Length: ${answer.length}\r\nConnection: close\r\n\r\n$answer".toByteArray())
                    return@use
                }
                try {
                    if (input.read() == -1) closed.countDown()
                } catch (_: java.io.IOException) {
                    closed.countDown()
                }
            }
        }

        fun call() = URL("http://127.0.0.1:${socket.localPort}/api/check-due").openConnection() as HttpURLConnection

        override fun close() {
            socket.close()
            serving.join()
        }
    }

    @Test
    fun `the check is asked for without a body, or the engine would not see the request close`() {
        FakeEngine("""{"finished":true}""").use { engine ->
            assertEquals("""{"finished":true}""", DueChecks().post(engine.call()))
            assertEquals("POST /api/check-due HTTP/1.1", engine.head.first())
            val headers = engine.head.map { it.lowercase() }
            assertTrue("$headers", "content-type: application/json" in headers)
            assertTrue("$headers", headers.none { it.startsWith("transfer-encoding") })
            assertTrue("$headers", headers.none { it.startsWith("content-length") && it != "content-length: 0" })
        }
    }

    @Test
    fun `stopping a check closes its request`() {
        FakeEngine(answer = null).use { engine ->
            val checks = DueChecks()
            var said: String? = "nothing yet"
            val asking = thread { said = checks.post(engine.call()) }
            assertTrue(engine.asked.await(5, TimeUnit.SECONDS))
            checks.stop()
            assertTrue(engine.closed.await(5, TimeUnit.SECONDS))
            asking.join(5000)
            assertNull(said)
        }
    }
}
