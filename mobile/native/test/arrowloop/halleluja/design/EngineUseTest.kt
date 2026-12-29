package arrowloop.halleluja.design

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class EngineUseTest {

    private val use = EngineUse()

    @Test
    fun `whoever is through alone stops the engine it started`() {
        use.begin("check")
        use.started()
        assertTrue(use.end("check"))
    }

    @Test
    fun `the end of a check leaves the engine to the run under way`() {
        use.begin("check")
        use.started()
        use.begin("run")
        assertFalse(use.end("check"))
        assertTrue(use.end("run"))
    }

    @Test
    fun `the end of a run leaves the engine to the check under way`() {
        use.begin("run")
        use.started()
        use.begin("check")
        assertFalse(use.end("run"))
        assertTrue(use.end("check"))
    }

    @Test
    fun `an engine somebody else started is left running`() {
        use.begin("check")
        assertFalse(use.end("check"))
    }

    @Test
    fun `a check that was stopped does not take the engine from the next one`() {
        use.begin("first check")
        use.started()
        assertTrue(use.end("first check"))
        use.begin("second check")
        use.started()
        assertFalse(use.end("first check"))
        assertTrue(use.end("second check"))
    }

    @Test
    fun `a run cut short stops the engine whoever else works with it`() {
        use.begin("run")
        use.started()
        use.begin("check")
        assertTrue(use.cut())
        assertFalse(use.end("run"))
        assertFalse(use.end("check"))
    }
}
