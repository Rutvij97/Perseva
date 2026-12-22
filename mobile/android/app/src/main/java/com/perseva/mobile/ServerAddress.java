// Copyright (c) 2026 the Perseva authors.
package com.perseva.mobile;

import java.net.URI;
import java.util.Locale;

/**
 * Which addresses this app will pair with and open. Security invariant: plain HTTP is taken only for this device, a
 * private network or a tailnet, where nobody else is on the wire; everything else must be HTTPS. The page's own check
 * (www/pairing.js) is the same rule; this one is the one that is enforced.
 */
final class ServerAddress {

    private ServerAddress() {}

    /** A server's address as an origin (scheme, host, port), or null when this app must not use it. */
    static String origin(String address) {
        URI parsed = parse(address);
        if (parsed == null || parsed.getRawUserInfo() != null || parsed.getRawQuery() != null || parsed.getRawFragment() != null) return null;
        String path = parsed.getRawPath();
        if (path != null && !path.isEmpty() && !path.equals("/")) return null;
        return originOf(parsed);
    }

    /** The origin a page address belongs to, or null when this app must not load it. */
    static String pageOrigin(String address) {
        URI parsed = parse(address);
        return parsed == null || parsed.getRawUserInfo() != null ? null : originOf(parsed);
    }

    private static URI parse(String address) {
        if (address == null) return null;
        try {
            return new URI(address.trim());
        } catch (Exception unreadable) {
            return null;
        }
    }

    private static String originOf(URI address) {
        String scheme = address.getScheme() == null ? "" : address.getScheme().toLowerCase(Locale.ROOT);
        String host = address.getHost() == null ? "" : address.getHost().toLowerCase(Locale.ROOT);
        if (host.startsWith("[") && host.endsWith("]")) host = host.substring(1, host.length() - 1);
        if (host.isEmpty() || host.contains("..") || host.startsWith(".")) return null;
        if (scheme.equals("http")) {
            if (!privateHost(host)) return null;
        } else if (!scheme.equals("https")) {
            return null;
        }
        int port = address.getPort();
        boolean standard = port == -1 || (scheme.equals("https") && port == 443) || (scheme.equals("http") && port == 80);
        String authority = host.contains(":") ? "[" + host + "]" : host;
        return scheme + "://" + authority + (standard ? "" : ":" + port);
    }

    static boolean privateHost(String host) {
        if (host.equals("localhost") || host.equals("::1") || host.endsWith(".local") || host.endsWith(".ts.net")) return true;
        String[] parts = host.split("\\.");
        if (parts.length != 4) return false;
        int[] numbers = new int[4];
        for (int index = 0; index < 4; index++) {
            try {
                numbers[index] = Integer.parseInt(parts[index]);
            } catch (NumberFormatException notAnAddress) {
                return false;
            }
            if (numbers[index] < 0 || numbers[index] > 255) return false;
        }
        int a = numbers[0], b = numbers[1];
        return a == 10 || a == 127 || (a == 192 && b == 168) || (a == 172 && b >= 16 && b <= 31) || (a == 100 && b >= 64 && b <= 127) || (a == 169 && b == 254);
    }
}
