package io.churchscreens.player.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ServerUrlTest {
    @Test fun aPublicNameGetsHttps() {
        assertEquals("https://screens.example.org", ServerUrl.normalize("screens.example.org"))
        assertEquals("https://screens.example.org", ServerUrl.normalize("  https://screens.example.org/  "))
    }

    @Test fun aLanServerGetsHttp() {
        assertEquals("http://192.168.1.20:8080", ServerUrl.normalize("192.168.1.20:8080"))
        assertEquals("http://churchscreens.local", ServerUrl.normalize("churchscreens.local"))
        assertEquals("http://churchscreens:8080", ServerUrl.normalize("churchscreens:8080"))
    }

    @Test fun anExplicitSchemeIsKeptAndTrailingSlashesAreDropped() {
        assertEquals("http://10.0.2.2:8080", ServerUrl.normalize("http://10.0.2.2:8080/"))
        assertEquals("https://example.org/screens", ServerUrl.normalize("https://example.org/screens//"))
    }

    @Test fun rubbishIsRejected() {
        assertNull(ServerUrl.normalize(""))
        assertNull(ServerUrl.normalize("   "))
        assertNull(ServerUrl.normalize("ftp://example.org"))
        assertNull(ServerUrl.normalize("http://"))
    }
}
