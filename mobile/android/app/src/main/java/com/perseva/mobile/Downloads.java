// Copyright (c) 2026 the Perseva authors.
package com.perseva.mobile;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.URLUtil;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.Collections;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Saving a file from the server's page to the phone. A web view has no download manager of its own: without this a
 * pressed Download does nothing. A file the server serves is fetched by the phone's downloader with the session's
 * cookie; a file the page made itself (a code block, a table, a saved page) exists only in the page, so the page is
 * asked for its bytes. Security invariant: only the paired server's own page may save a file, and only what a download
 * that page started names. The interface the page answers through is visible to every frame, so each answer must carry
 * a token handed to the server's page for that one download; a frame that was not asked has none.
 */
final class Downloads implements DownloadListener {

    /** The most of a file the page made that is taken across the bridge; larger ones are refused, not cut. */
    static final int MAX_PAGE_BYTES = 48 * 1024 * 1024;
    private static final int MAX_WAITING = 8;
    private static final String BRIDGE = "PersevaDownload";

    /**
     * Remembers the name a page gave each download link: the web view tells the app the address of the file and not the
     * name on the link. It runs as each page starts where the web view can do that, and otherwise once the
     * page has loaded (PersevaShellPlugin); it only keeps names in the page itself, so it may run in any page.
     */
    static final String NAMES_SCRIPT =
        "(function(){if(window.__persevaNames)return;var m=window.__persevaNames={};"
            + "function note(a){try{if(a&&a.download&&a.href&&!/^data:/.test(a.href)){if(Object.keys(m).length>200)for(var k in m)delete m[k];m[a.href]=a.download}}catch(e){}}"
            + "document.addEventListener('click',function(e){note(e.target&&e.target.closest?e.target.closest('a[download]'):null)},true);"
            + "var c=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){note(this);return c.apply(this,arguments)}})()";

    private final Activity activity;
    private final WebView page;
    private final Map<String, Boolean> waiting = new ConcurrentHashMap<>();

    private Downloads(Activity activity, WebView page) {
        this.activity = activity;
        this.page = page;
    }

    static void attach(Activity activity, WebView page) {
        Downloads downloads = new Downloads(activity, page);
        page.setDownloadListener(downloads);
        page.addJavascriptInterface(downloads.new Answers(), BRIDGE);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(page, NAMES_SCRIPT, Collections.singleton("*"));
        }
    }

    @Override
    public void onDownloadStart(String url, String userAgent, String contentDisposition, String mimeType, long contentLength) {
        if (!PersevaShellPlugin.showsServer(activity, page.getUrl())) return;
        if (url.startsWith("blob:") || url.startsWith("data:")) {
            askPage(url);
            return;
        }
        if (!PersevaShellPlugin.showsServer(activity, url)) return;
        // A file small enough to cross the bridge is fetched by the page, signed in as the page is. The phone's own
        // downloader signs in from a copied cookie, and against a real server that saved nothing where this did.
        if (viaPage(contentLength)) {
            askPage(url);
            return;
        }
        // The name the page put on the link, when it put one; else what the server or the address says.
        page.evaluateJavascript("(window.__persevaNames||{})[" + JSONObject.quote(url) + "]||''", raw -> {
            String asked = "";
            try {
                Object value = new JSONTokener(raw == null ? "\"\"" : raw).nextValue();
                if (value instanceof String) asked = (String) value;
            } catch (Exception error) {
                asked = "";
            }
            fetch(url, userAgent, mimeType, safeName(asked.isEmpty() ? URLUtil.guessFileName(url, contentDisposition, mimeType) : asked, mimeType));
        });
    }

    /** Whether a file of the server's, of this stated size, is fetched by the page and not the phone's downloader. */
    static boolean viaPage(long contentLength) {
        return contentLength > 0 && contentLength <= MAX_PAGE_BYTES;
    }

    /** Hands a file of the server's to the phone's downloader, signed in as the page is. */
    private void fetch(String url, String userAgent, String mimeType, String name) {
        try {
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
            String cookie = CookieManager.getInstance().getCookie(url);
            if (cookie != null) request.addRequestHeader("Cookie", cookie);
            if (userAgent != null) request.addRequestHeader("User-Agent", userAgent);
            if (mimeType != null && !mimeType.isEmpty()) request.setMimeType(mimeType);
            request.setTitle(name);
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            else request.setDestinationInExternalFilesDir(activity, Environment.DIRECTORY_DOWNLOADS, name);
            ((DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE)).enqueue(request);
            say("Saving " + name + " to Downloads");
        } catch (RuntimeException error) {
            say("That file could not be saved.");
        }
    }

    /** Asks the server's page for the bytes of a file it made, answered through {@link Answers} with this download's token. */
    private void askPage(String url) {
        if (waiting.size() >= MAX_WAITING) waiting.clear();
        String token = UUID.randomUUID().toString();
        waiting.put(token, Boolean.TRUE);
        String script =
            "(function(u,t){var b=window." + BRIDGE + ",n=(window.__persevaNames||{})[u]||'';"
                + "if(!n&&!/^(blob|data):/.test(u)){try{n=decodeURIComponent(u.split(/[?#]/)[0].split('/').pop()||'')}catch(e){}}"
                + "fetch(u).then(function(r){if(!r.ok)throw 0;return r.blob()}).then(function(f){"
                + "if(f.size>" + MAX_PAGE_BYTES + "){b.failed(t);return}"
                + "var r=new FileReader();r.onerror=function(){b.failed(t)};"
                + "r.onload=function(){b.take(t,n,f.type||'',String(r.result).split(',')[1]||'')};r.readAsDataURL(f)"
                + "}).catch(function(){b.failed(t)})})(" + JSONObject.quote(url) + "," + JSONObject.quote(token) + ")";
        page.evaluateJavascript(script, null);
    }

    /** What the page answers a download with. Every frame can reach these methods; only the page that was asked has a token. */
    final class Answers {

        @JavascriptInterface
        public void take(String token, String name, String mimeType, String base64) {
            if (token == null || waiting.remove(token) == null) return;
            try {
                byte[] bytes = Base64.decode(base64 == null ? "" : base64, Base64.DEFAULT);
                if (bytes.length > MAX_PAGE_BYTES) throw new IllegalArgumentException("too large");
                String saved = safeName(name, mimeType);
                write(saved, mimeType, bytes);
                say("Saved " + saved + " to Downloads");
            } catch (Exception error) {
                say("That file could not be saved.");
            }
        }

        @JavascriptInterface
        public void failed(String token) {
            if (token != null && waiting.remove(token) != null) say("That file could not be saved.");
        }
    }

    private void write(String name, String mimeType, byte[] bytes) throws Exception {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            if (mimeType != null && !mimeType.isEmpty()) values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            Uri uri = activity.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new IllegalStateException("no place to save");
            try (OutputStream out = activity.getContentResolver().openOutputStream(uri)) {
                if (out == null) throw new IllegalStateException("no place to save");
                out.write(bytes);
            }
            return;
        }
        File folder = activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (folder == null) throw new IllegalStateException("no place to save");
        try (OutputStream out = new FileOutputStream(new File(folder, name))) {
            out.write(bytes);
        }
    }

    private void say(String text) {
        activity.runOnUiThread(() -> Toast.makeText(activity, text, Toast.LENGTH_LONG).show());
    }

    /**
     * A file name that is one name and nothing else: no folders, nothing hidden, no control characters, of a sane
     * length, with an ending when the kind of file is known and the name has none.
     */
    static String safeName(String wanted, String mimeType) {
        String name = wanted == null ? "" : wanted.replace('\\', '/');
        name = name.substring(name.lastIndexOf('/') + 1).replaceAll("[\\p{Cntrl}:*?\"<>|]", " ").replaceAll("\\s+", " ").trim();
        while (name.startsWith(".")) name = name.substring(1).trim();
        if (name.length() > 120) {
            int dot = name.lastIndexOf('.');
            String ending = dot > 0 && name.length() - dot <= 12 ? name.substring(dot) : "";
            name = name.substring(0, 120 - ending.length()).trim() + ending;
        }
        if (name.isEmpty()) name = "download";
        if (name.indexOf('.') < 0 && mimeType != null) {
            String ending = endingFor(mimeType);
            if (ending != null) name = name + "." + ending;
        }
        return name;
    }

    private static String endingFor(String mimeType) {
        try {
            return MimeTypeMap.getSingleton().getExtensionFromMimeType(mimeType.split(";")[0].trim());
        } catch (RuntimeException error) {
            return null;
        }
    }
}
