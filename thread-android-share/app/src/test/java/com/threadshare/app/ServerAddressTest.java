package com.threadshare.app;

import org.junit.Test;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

public class ServerAddressTest {
    @Test
    public void keepsValidAddressAndStripsTrailingSlash() {
        assertEquals("http://100.74.184.62:3132", ServerAddress.normalize(" http://100.74.184.62:3132/ "));
        assertEquals("https://example.test", ServerAddress.normalize("https://example.test"));
    }

    @Test
    public void addsHttpWhenSchemeMissing() {
        assertEquals("http://192.168.0.10:3131", ServerAddress.normalize("192.168.0.10:3131"));
    }

    @Test
    public void rejectsInvalidAddresses() {
        assertNull(ServerAddress.normalize(""));
        assertNull(ServerAddress.normalize("ftp://host:21"));
        assertNull(ServerAddress.normalize("http://host:3131/api/discovery"));
        assertNull(ServerAddress.normalize("http://host:99999"));
        assertNull(ServerAddress.normalize("http:// bad host"));
    }
}
