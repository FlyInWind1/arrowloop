package arrowloop.halleluja.design

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class UnderwayTest {

    @Test
    fun `the share is what is done of the total`() {
        assertEquals(0.25, share(30, 120, guess = false)!!, 1e-9)
    }

    @Test
    fun `a share against the last run's count stops short of full`() {
        assertEquals(0.99, share(120, 120, guess = true)!!, 1e-9)
        assertEquals(1.0, share(130, 120, guess = false)!!, 1e-9)
    }

    @Test
    fun `there is no share once the count passes the last run's`() {
        assertNull(share(53_240, 4_101, guess = true))
    }

    @Test
    fun `there is no share without a total`() {
        assertNull(share(30, 0, guess = false))
    }

    @Test
    fun `a run's share is the engine's, which counts the files on their way`() {
        assertEquals(0.43, share(Work(job = "Photos", total = 1, share = 0.43))!!, 1e-9)
    }

    @Test
    fun `reading goes by the counts, since the engine sends no share for it`() {
        assertEquals(0.25, share(Work(job = "Photos", stage = "list", done = 30, total = 120))!!, 1e-9)
    }

    @Test
    fun `the notification names what is under way before what waits its turn`() {
        val waiting = Work(job = "Music", queued = true)
        val reading = Work(job = "Photos", preview = true, stage = "list")
        assertEquals(reading, shown(listOf(waiting, reading)))
        assertEquals(waiting, shown(listOf(waiting)))
        assertNull(shown(emptyList()))
    }

    @Test
    fun `the rate waits for a second of counts`() {
        val pace = Pace()
        assertNull(pace.add(at = 0, key = "Photos list left", done = 0))
        assertNull(pace.add(at = 500, key = "Photos list left", done = 50))
        assertEquals(100.0, pace.add(at = 1000, key = "Photos list left", done = 100)!!, 1e-9)
    }

    @Test
    fun `the rate looks back fifteen seconds`() {
        val pace = Pace()
        pace.add(at = 0, key = "Photos", done = 0)
        pace.add(at = 10_000, key = "Photos", done = 10)
        assertEquals(10.0, pace.add(at = 20_000, key = "Photos", done = 110)!!, 1e-9)
    }

    @Test
    fun `each stage is measured afresh`() {
        val pace = Pace()
        pace.add(at = 0, key = "Photos list left", done = 0)
        pace.add(at = 2000, key = "Photos list left", done = 2000)
        assertNull(pace.add(at = 3000, key = "Photos list right", done = 10))
    }

    @Test
    fun `a stalled count has no rate`() {
        val pace = Pace()
        pace.add(at = 0, key = "Photos", done = 5)
        assertNull(pace.add(at = 5000, key = "Photos", done = 5))
    }
}
