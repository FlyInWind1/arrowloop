package arrowloop.halleluja.design

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LockedFoldersTest {

    @Test
    fun `a folder is told locked once until it opens again`() {
        val folders = LockedFolders()
        assertTrue(folders.met("Vault"))
        assertFalse(folders.met("Vault"))
        assertTrue(folders.opened("Vault"))
        assertTrue(folders.met("Vault"))
    }

    @Test
    fun `a folder that was never locked has nothing to take down`() {
        assertFalse(LockedFolders().opened("Vault"))
    }
}
