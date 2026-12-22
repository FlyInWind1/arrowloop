package arrowloop.halleluja.design

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class KeepAwakeTest {

    /** Behaves like a wake lock that does not count: releasing one not held throws. */
    private class FakeLock : Lock {
        override var isHeld = false
        val taken = mutableListOf<Long>()
        var released = 0

        override fun acquire(timeoutMs: Long) {
            taken += timeoutMs
            isHeld = true
        }

        override fun release() {
            check(isHeld) { "under-locked" }
            released++
            isHeld = false
        }
    }

    @Test
    fun `a run keeps the phone awake for six hours at most`() {
        val lock = FakeLock()
        KeepAwake(lock).hold(Holder.RUN)
        assertTrue(lock.isHeld)
        assertEquals(listOf(6L * 60 * 60 * 1000), lock.taken)
    }

    @Test
    fun `holding twice and dropping once lets the phone sleep`() {
        val lock = FakeLock()
        val awake = KeepAwake(lock)
        awake.hold(Holder.RUN)
        awake.hold(Holder.RUN)
        awake.drop(Holder.RUN)
        assertFalse(lock.isHeld)
        assertEquals(1, lock.taken.size)
    }

    @Test
    fun `the end of a wake-up leaves the phone awake for the run the screens started`() {
        val lock = FakeLock()
        val awake = KeepAwake(lock)
        awake.hold(Holder.SCREENS)
        awake.hold(Holder.RUN)
        awake.drop(Holder.RUN)
        assertTrue(lock.isHeld)
        awake.drop(Holder.SCREENS)
        assertFalse(lock.isHeld)
    }

    @Test
    fun `dropping a lock nobody holds does nothing`() {
        val lock = FakeLock()
        KeepAwake(lock).drop(Holder.RUN)
        assertEquals(0, lock.released)
    }

    @Test
    fun `a lock Android let go at the cap is not released again`() {
        val lock = FakeLock()
        val awake = KeepAwake(lock)
        awake.hold(Holder.RUN)
        lock.isHeld = false
        awake.drop(Holder.RUN)
        assertEquals(0, lock.released)
    }
}
