package com.threadshare.app;

import java.net.URI;

/** Validates and normalizes the dashboard server address the user types. */
final class ServerAddress {
    private ServerAddress() {
    }

    /**
     * Returns "scheme://host[:port]" for a usable address, or null when the text
     * is not a valid http(s) server address. A missing scheme defaults to http.
     */
    static String normalize(String value) {
        String text = value == null ? "" : value.trim();
        if (text.isEmpty()) return null;
        if (!text.matches("(?i)^https?://.*")) text = "http://" + text;
        while (text.endsWith("/")) text = text.substring(0, text.length() - 1);
        try {
            URI uri = new URI(text);
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
            String host = uri.getHost();
            if (!("http".equals(scheme) || "https".equals(scheme)) || host == null || host.isEmpty()) return null;
            String path = uri.getRawPath();
            if (path != null && !path.isEmpty() && !"/".equals(path)) return null;
            if (uri.getRawQuery() != null || uri.getRawFragment() != null) return null;
            int port = uri.getPort();
            if (port == 0 || port > 65535) return null;
            return scheme + "://" + host + (port > 0 ? ":" + port : "");
        } catch (Exception error) {
            return null;
        }
    }
}
