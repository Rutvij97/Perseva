// Copyright (c) 2026 the Perseva authors.
package com.perseva.mobile;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.webkit.CookieManager;
import android.webkit.WebView;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.WebViewListener;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The phone's side of pairing: it redeems a one-time code at the person's server, keeps the session the server answers
 * with in the web view's own cookie store, remembers which server that was, and opens it. Security invariant: only the
 * paired server's pages load inside the app; every other address is handed to the phone's browser.
 */
@CapacitorPlugin(name = "PersevaShell")
public class PersevaShellPlugin extends Plugin {

    private static final String STORE = "perseva_shell";
    private static final String KEY_ORIGIN = "origin";
    private static final String KEY_NAME = "name";
    /** How the server names its session cookie (server/request-auth.ts), before the port and the server's own id. */
    private static final String SESSION_COOKIE = "omb_session_";
    private static final int TIMEOUT_MS = 15_000;
    private static final int MAX_BODY_BYTES = 64 * 1024;

    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private boolean clearHistoryOnLoad = false;
    /** The address of the page in the web view, kept here because a plugin call does not arrive on the thread that may ask the web view. */
    private volatile String pageUrl;

    @Override
    public void load() {
        pageUrl = bridge.getLocalUrl();
        bridge.addWebViewListener(
            new WebViewListener() {
                @Override
                public void onPageStarted(WebView webView) {
                    pageUrl = webView.getUrl();
                }

                @Override
                public void onPageLoaded(WebView webView) {
                    pageUrl = webView.getUrl();
                    if (showsServer(getContext(), pageUrl)) webView.evaluateJavascript(Downloads.NAMES_SCRIPT, null);
                    if (!clearHistoryOnLoad) return;
                    clearHistoryOnLoad = false;
                    webView.clearHistory();
                }
            }
        );
    }

    @Override
    protected void handleOnDestroy() {
        network.shutdownNow();
    }

    /**
     * Only this app's own connect screen may pair, open or forget a server. Capacitor keeps other pages from calling a
     * plugin where the web view can tell it who is calling; on an older web view it cannot, and a frame inside the
     * server's page could. So every method asks: with the server's page showing, nothing here answers.
     */
    private boolean fromShell(PluginCall call) {
        String shell = ServerAddress.pageOrigin(bridge.getLocalUrl());
        if (shell != null && shell.equals(ServerAddress.pageOrigin(pageUrl))) return true;
        call.reject("Only this app's own screen can do that.");
        return false;
    }

    /** Whether this address is the app's own connect screen or a page of the paired server: the pages Back asks. */
    static boolean asksPage(Context context, String address, String localUrl) {
        String origin = ServerAddress.pageOrigin(address);
        return origin != null && (origin.equals(ServerAddress.pageOrigin(localUrl)) || showsServer(context, address));
    }

    /** Whether this address is a page of the paired server: the only page whose answers the shell acts on. */
    static boolean showsServer(Context context, String address) {
        String saved = context.getSharedPreferences(STORE, Context.MODE_PRIVATE).getString(KEY_ORIGIN, null);
        return saved != null && saved.equals(ServerAddress.pageOrigin(address));
    }

    private SharedPreferences store() {
        return getContext().getSharedPreferences(STORE, Context.MODE_PRIVATE);
    }

    private String savedOrigin() {
        return store().getString(KEY_ORIGIN, null);
    }

    @PluginMethod
    public void saved(PluginCall call) {
        if (!fromShell(call)) return;
        JSObject found = new JSObject();
        String origin = savedOrigin();
        if (origin != null) {
            found.put("origin", origin);
            found.put("name", store().getString(KEY_NAME, ""));
        }
        call.resolve(found);
    }

    @PluginMethod
    public void pair(PluginCall call) {
        if (!fromShell(call)) return;
        String origin = ServerAddress.origin(call.getString("origin"));
        String code = call.getString("code", "");
        String name = call.getString("name", "");
        // One name for the whole attempt, retries included: the server answers a retry of a code it already took only
        // to the attempt that took it, so a lost answer does not strand the code.
        String asked = call.getString("attemptId", "");
        String attemptId = asked != null && asked.matches("[A-Za-z0-9-]{8,64}") ? asked : UUID.randomUUID().toString();
        if (origin == null || code == null || code.isEmpty()) {
            call.resolve(refusal("That address or code can't be used.", 0));
            return;
        }
        network.execute(() -> {
            try {
                JSONObject body = new JSONObject();
                body.put("code", code);
                body.put("label", deviceLabel());
                body.put("cookie", true);
                body.put("attemptId", attemptId);
                HttpURLConnection connection = open(origin + "/api/auth/pair", "POST");
                connection.setRequestProperty("content-type", "application/json");
                connection.setDoOutput(true);
                try (OutputStream out = connection.getOutputStream()) {
                    out.write(body.toString().getBytes(StandardCharsets.UTF_8));
                }
                int status = connection.getResponseCode();
                if (status != 200) {
                    call.resolve(refusal(errorOf(read(connection.getErrorStream())), status));
                    return;
                }
                if (!keepCookies(origin, connection.getHeaderFields())) {
                    call.resolve(refusal("The server accepted the code but gave this phone no session.", status));
                    return;
                }
                String known = name == null || name.trim().isEmpty() ? serverNameOf(read(connection.getInputStream())) : name.trim();
                String before = savedOrigin();
                if (before != null && !before.equals(origin)) dropCookies(before);
                store().edit().putString(KEY_ORIGIN, origin).putString(KEY_NAME, known).apply();
                JSObject done = new JSObject();
                done.put("ok", true);
                call.resolve(done);
            } catch (IOException unreachable) {
                JSObject result = new JSObject();
                result.put("ok", false);
                result.put("unreachable", true);
                call.resolve(result);
            } catch (Exception other) {
                call.resolve(refusal("Pairing failed on this phone.", 0));
            }
        });
    }

    @PluginMethod
    public void check(PluginCall call) {
        if (!fromShell(call)) return;
        String origin = ServerAddress.origin(call.getString("origin"));
        JSObject result = new JSObject();
        if (origin == null) {
            result.put("state", "signed-out");
            call.resolve(result);
            return;
        }
        network.execute(() -> {
            try {
                HttpURLConnection connection = open(origin + "/api/auth/session", "GET");
                String cookies = CookieManager.getInstance().getCookie(origin);
                if (cookies != null) connection.setRequestProperty("cookie", cookies);
                int status = connection.getResponseCode();
                if (status == 200) {
                    String kind = new JSONObject(read(connection.getInputStream())).optString("kind");
                    result.put("state", "session".equals(kind) ? "signed-in" : "signed-out");
                } else {
                    result.put("state", status == 401 || status == 403 ? "signed-out" : "unreachable");
                }
            } catch (Exception unreachable) {
                result.put("state", "unreachable");
            }
            call.resolve(result);
        });
    }

    @PluginMethod
    public void open(PluginCall call) {
        if (!fromShell(call)) return;
        String origin = ServerAddress.origin(call.getString("origin"));
        if (origin == null || !origin.equals(savedOrigin())) {
            call.reject("This phone is not paired with that server.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            clearHistoryOnLoad = true;
            bridge.getWebView().loadUrl(origin + "/");
            call.resolve();
        });
    }

    @PluginMethod
    public void forget(PluginCall call) {
        if (!fromShell(call)) return;
        String origin = savedOrigin();
        if (origin != null) dropCookies(origin);
        store().edit().clear().apply();
        call.resolve();
    }

    /** Signs this phone out of a server it is leaving, so its session does not stay behind in the web view. */
    private static void dropCookies(String origin) {
        CookieManager cookies = CookieManager.getInstance();
        String kept = cookies.getCookie(origin);
        if (kept == null) return;
        for (String pair : kept.split(";")) {
            String cookieName = pair.split("=", 2)[0].trim();
            if (!cookieName.isEmpty()) cookies.setCookie(origin, cookieName + "=; Max-Age=0; Path=/");
        }
        cookies.flush();
    }

    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        String scheme = url.getScheme();
        if (!"http".equals(scheme) && !"https".equals(scheme)) return null;
        String target = ServerAddress.pageOrigin(url.toString());
        if (target != null && (target.equals(ServerAddress.pageOrigin(bridge.getLocalUrl())) || target.equals(savedOrigin()))) return false;
        try {
            getContext().startActivity(new Intent(Intent.ACTION_VIEW, url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException noBrowser) {
            // Nothing on the phone opens web addresses: the link does nothing rather than load inside the app.
        }
        return true;
    }

    private static HttpURLConnection open(String address, String method) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        connection.setRequestMethod(method);
        connection.setConnectTimeout(TIMEOUT_MS);
        connection.setReadTimeout(TIMEOUT_MS);
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setRequestProperty("accept", "application/json");
        return connection;
    }

    /**
     * Puts the session the server set into the web view's cookie store. True only when the web view then holds a cookie
     * the server set: a proxy's own cookie on the answer, or a session cookie the web view turned down, is no session.
     */
    private static boolean keepCookies(String origin, Map<String, List<String>> headers) {
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        List<String> sessionNames = new java.util.ArrayList<>();
        for (Map.Entry<String, List<String>> header : headers.entrySet()) {
            if (header.getKey() == null || !header.getKey().equalsIgnoreCase("set-cookie")) continue;
            for (String value : header.getValue()) {
                cookies.setCookie(origin, value);
                String cookieName = value.split("=", 2)[0].trim();
                if (cookieName.startsWith(SESSION_COOKIE)) sessionNames.add(cookieName);
            }
        }
        cookies.flush();
        String held = cookies.getCookie(origin);
        if (held == null) return false;
        for (String pair : held.split(";")) {
            if (sessionNames.contains(pair.split("=", 2)[0].trim())) return true;
        }
        return false;
    }

    private static String read(InputStream stream) throws IOException {
        if (stream == null) return "";
        try (InputStream in = stream; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            int total = 0, count;
            while ((count = in.read(buffer)) != -1 && total < MAX_BODY_BYTES) {
                out.write(buffer, 0, Math.min(count, MAX_BODY_BYTES - total));
                total += count;
            }
            return out.toString(StandardCharsets.UTF_8.name());
        }
    }

    private static String errorOf(String body) {
        try {
            return new JSONObject(body).optString("error", "");
        } catch (Exception notJson) {
            return "";
        }
    }

    /** What the server calls itself in its answer to a pairing, or "" when it does not say. */
    private static String serverNameOf(String body) {
        try {
            JSONObject environment = new JSONObject(body).optJSONObject("environment");
            String label = environment == null ? "" : environment.optString("label", "").trim();
            return label.length() > 80 ? label.substring(0, 80) : label;
        } catch (Exception notJson) {
            return "";
        }
    }

    private static JSObject refusal(String error, int status) {
        JSObject result = new JSObject();
        result.put("ok", false);
        result.put("status", status);
        result.put("error", error);
        return result;
    }

    private static String deviceLabel() {
        String model = Build.MODEL == null ? "" : Build.MODEL.trim();
        return model.isEmpty() ? "Android phone" : model + " (Perseva app)";
    }
}
