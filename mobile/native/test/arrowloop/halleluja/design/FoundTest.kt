package arrowloop.halleluja.design

import org.junit.Assert.assertEquals
import org.junit.Test

class FoundTest {

    @Test
    fun `an unusual run is told as one`() {
        assertEquals(R.string.anomaly_unusual, foundSaid("unusual"))
    }

    @Test
    fun `an overdue job is told as overdue`() {
        assertEquals(R.string.anomaly_overdue, foundSaid("overdue"))
    }

    @Test
    fun `sides that still differ after a run are told as such`() {
        assertEquals(R.string.anomaly_differs, foundSaid("differs"))
    }

    @Test
    fun `damaged files are told as such`() {
        assertEquals(R.string.anomaly_damaged, foundSaid("damaged"))
    }
}
