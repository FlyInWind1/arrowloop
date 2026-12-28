package arrowloop.halleluja.design

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test
import java.util.Base64

class ServerSecretsTest {

    @Test
    fun everyServerGetsSecretsOfItsOwn() {
        val folders = ServerSecrets().environment("ARROWLOOP_DATA")
        val disk = ServerSecrets().environment("ARROWLOOP_ROOT")

        assertEquals(setOf("ARROWLOOP_DATA_PASS", "ARROWLOOP_DATA_HOSTKEY"), folders.keys)
        assertEquals(setOf("ARROWLOOP_ROOT_PASS", "ARROWLOOP_ROOT_HOSTKEY"), disk.keys)
        assertNotEquals(folders["ARROWLOOP_DATA_PASS"], disk["ARROWLOOP_ROOT_PASS"])
        assertNotEquals(folders["ARROWLOOP_DATA_HOSTKEY"], disk["ARROWLOOP_ROOT_HOSTKEY"])
    }

    @Test
    fun theEngineAndTheServerReadTheSameSecrets() {
        val secrets = ServerSecrets()

        assertEquals(
            secrets.environment("ARROWLOOP_DATA").values.toList(),
            secrets.environment("ARROWLOOP_ROOT").values.toList(),
        )
        assertEquals(32, Base64.getDecoder().decode(secrets.environment("X")["X_HOSTKEY"]).size)
    }
}
