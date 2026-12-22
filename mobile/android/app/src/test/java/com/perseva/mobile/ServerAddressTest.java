// Copyright (c) 2026 the Perseva authors.
package com.perseva.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.junit.Test;

public class ServerAddressTest {

    @Test
    public void keepsAnHttpsAddressAsItsOrigin() {
        assertEquals("https://bots.example.com", ServerAddress.origin("https://bots.example.com"));
        assertEquals("https://bots.example.com", ServerAddress.origin(" https://Bots.Example.com/ "));
        assertEquals("https://bots.example.com", ServerAddress.origin("https://bots.example.com:443"));
        assertEquals("https://bots.example.com:8443", ServerAddress.origin("https://bots.example.com:8443"));
    }

    @Test
    public void takesPlainHttpOnlyWhereNobodyElseIsOnTheWire() {
        assertEquals("http://10.0.2.2:8799", ServerAddress.origin("http://10.0.2.2:8799"));
        assertEquals("http://192.168.1.20:8799", ServerAddress.origin("http://192.168.1.20:8799"));
        assertEquals("http://mac.tail1234.ts.net:8799", ServerAddress.origin("http://mac.tail1234.ts.net:8799"));
        assertEquals("http://localhost:8799", ServerAddress.origin("http://localhost:8799"));
        assertEquals("http://100.100.1.2", ServerAddress.origin("http://100.100.1.2:80"));
        assertNull(ServerAddress.origin("http://bots.example.com"));
        assertNull(ServerAddress.origin("http://8.8.8.8:8799"));
        assertNull(ServerAddress.origin("http://172.32.0.1"));
        assertNull(ServerAddress.origin("http://100.128.0.1"));
    }

    @Test
    public void refusesASignInAPathAQueryAFragmentAndOtherSchemes() {
        assertNull(ServerAddress.origin("https://user:pw@bots.example.com"));
        assertNull(ServerAddress.origin("https://bots.example.com/app"));
        assertNull(ServerAddress.origin("https://bots.example.com/?x=1"));
        assertNull(ServerAddress.origin("https://bots.example.com/#x"));
        assertNull(ServerAddress.origin("ftp://bots.example.com"));
        assertNull(ServerAddress.origin("javascript:alert(1)"));
        assertNull(ServerAddress.origin("https://bots..example.com"));
        assertNull(ServerAddress.origin("bots.example.com"));
        assertNull(ServerAddress.origin(""));
        assertNull(ServerAddress.origin(null));
    }

    @Test
    public void aPageBelongsToItsOriginWhateverItsPath() {
        assertEquals("https://bots.example.com", ServerAddress.pageOrigin("https://bots.example.com/chat/1?x=1#y"));
        assertEquals("https://localhost", ServerAddress.pageOrigin("https://localhost/index.html"));
        assertNull(ServerAddress.pageOrigin("https://user@bots.example.com/chat"));
        assertNull(ServerAddress.pageOrigin("http://evil.example.com/"));
    }

    @Test
    public void aLookAlikeHostIsAnotherOrigin() {
        assertEquals("https://bots.example.com.evil.test", ServerAddress.pageOrigin("https://bots.example.com.evil.test/"));
        assertEquals("https://bots.example.com", ServerAddress.pageOrigin("https://bots.example.com/"));
    }
}
