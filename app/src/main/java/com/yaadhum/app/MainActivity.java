package com.yaadhum.app;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.speech.RecognizerIntent;
import android.view.HapticFeedbackConstants;
import android.view.PixelCopy;
import android.view.View;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Thin shell around the web screens in assets/.
 * It does what a web page can't: copy the video picture, call Cloudflare directly when there is no AWS server,
 * listen for a spoken search, receive videos shared from YouTube, buzz, and keep the screen awake.
 */
public class MainActivity extends Activity {
    // YouTube's player wants the app's identity as its Referer. Pages load from this address, served out of assets/.
    private static final String HOME = "https://com.yaadhum.app/";

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService net = Executors.newFixedThreadPool(2);
    private WebView web;
    private WebMessagePort port;
    private boolean ready;
    private boolean lightBars;
    private String shared;
    private int listening;          // id of the waiting voice request, 0 when none
    private static final int VOICE = 7;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(0xFF101C18);
        // Draw through an offscreen layer so video frames land in the window, where PixelCopy can read them.
        web.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        setContentView(web);
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        web.setWebViewClient(new Client());
        web.loadUrl(HOME + "index.html");
        takeShared(getIntent());
        fitBars(getResources().getConfiguration());
    }

    private class Client extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!"com.yaadhum.app".equals(u.getHost())) return null;
            String name = u.getLastPathSegment() == null ? "index.html" : u.getLastPathSegment();
            String type = name.endsWith(".html") ? "text/html" : name.endsWith(".js") ? "text/javascript"
                    : name.endsWith(".css") ? "text/css" : name.endsWith(".woff2") ? "font/woff2" : "application/octet-stream";
            try {
                return new WebResourceResponse(type, type.startsWith("text") ? "utf-8" : null, getAssets().open(name));
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
            }
        }

        @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {
            if (url.startsWith(HOME)) return false;
            // A video tapped inside the YouTube player opens here; anything else goes to its own app.
            if (url.contains("youtube.com/watch") || url.contains("youtu.be/")) send("shared", url);
            else openOutside(url);
            return true;
        }

        @Override public void onPageStarted(WebView v, String url, Bitmap icon) { port = null; ready = false; }

        @Override public void onPageFinished(WebView v, String url) {
            if (!url.startsWith(HOME) || port != null) return;   // can fire more than once per page
            WebMessagePort[] pair = web.createWebMessageChannel();
            port = pair[0];
            port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                @Override public void onMessage(WebMessagePort p, WebMessage m) { handle(m.getData()); }
            }, main);
            // Only our own top page receives the port. The YouTube frame never does.
            web.postWebMessage(new WebMessage("yaadhum-port", new WebMessagePort[]{pair[1]}), Uri.parse(HOME));
        }
    }

    private void handle(String text) {
        try {
            final JSONObject m = new JSONObject(text);
            final int id = m.getInt("id");
            String op = m.getString("op");
            if ("capture".equals(op)) { capture(id, m); return; }
            if ("http".equals(op)) {
                net.execute(new Runnable() { @Override public void run() { http(id, m); } });
                return;
            }
            if ("listen".equals(op)) {
                Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                        .putExtra(RecognizerIntent.EXTRA_LANGUAGE, m.getString("lang"));
                try { startActivityForResult(i, VOICE); listening = id; } catch (Exception e) { fail(id, "none"); }
                return;
            }
            if ("ready".equals(op)) {
                ready = true;
                if (shared != null) { send("shared", shared); shared = null; }
            } else if ("awake".equals(op)) {
                web.setKeepScreenOn(m.optBoolean("on"));
            } else if ("buzz".equals(op)) {
                web.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
            } else if ("bars".equals(op)) {
                int c = Color.parseColor(m.getString("color"));
                boolean light = Color.red(c) * .299 + Color.green(c) * .587 + Color.blue(c) * .114 > 150;
                getWindow().setStatusBarColor(c);
                lightBars = light;
                fitBars(getResources().getConfiguration());
            } else if ("open".equals(op)) {
                openOutside(m.getString("url"));
            } else if ("exit".equals(op)) {
                finish();
            }
            reply(new JSONObject().put("id", id).put("ok", true));
        } catch (JSONException ignored) { }
    }

    /** Copies just the player's rectangle out of the window. Held in memory only, never written to storage. */
    private void capture(final int id, JSONObject m) throws JSONException {
        double d = m.getDouble("dpr");
        int[] at = new int[2];
        web.getLocationInWindow(at);
        Rect r = new Rect((int) (at[0] + m.getDouble("x") * d), (int) (at[1] + m.getDouble("y") * d),
                (int) (at[0] + (m.getDouble("x") + m.getDouble("w")) * d), (int) (at[1] + (m.getDouble("y") + m.getDouble("h")) * d));
        View root = getWindow().getDecorView();
        if (!r.intersect(0, 0, root.getWidth(), root.getHeight()) || r.width() < 2 || r.height() < 2) { fail(id, "empty"); return; }
        int w = Math.min(1280, r.width());
        final Bitmap b = Bitmap.createBitmap(w, Math.max(1, w * r.height() / r.width()), Bitmap.Config.ARGB_8888);
        try {
            PixelCopy.request(getWindow(), r, b, new PixelCopy.OnPixelCopyFinishedListener() {
                @Override public void onPixelCopyFinished(final int result) {
                    if (result != PixelCopy.SUCCESS) { fail(id, "copy " + result); return; }
                    net.execute(new Runnable() { @Override public void run() { pack(id, b); } });
                }
            }, main);
        } catch (IllegalArgumentException e) { fail(id, "surface"); }
    }

    private void pack(int id, Bitmap b) {
        boolean dark = true;
        for (int y = 1; y < 24 && dark; y++) for (int x = 1; x < 24; x++) {
            int p = b.getPixel(x * b.getWidth() / 24, y * b.getHeight() / 24);
            if (Math.max(Color.red(p), Math.max(Color.green(p), Color.blue(p))) > 14) { dark = false; break; }
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        b.compress(Bitmap.CompressFormat.JPEG, 88, out);
        b.recycle();
        try {
            reply(new JSONObject().put("id", id).put("ok", true).put("dark", dark)
                    .put("image", "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)));
        } catch (JSONException ignored) { }
    }

    private void http(int id, JSONObject m) {
        HttpURLConnection c = null;
        try {
            URL u = new URL(m.getString("url"));
            if (!"https".equals(u.getProtocol()) || !"api.cloudflare.com".equals(u.getHost())) { fail(id, "blocked"); return; }
            c = (HttpURLConnection) u.openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(90000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Authorization", "Bearer " + m.getString("token"));
            c.setRequestProperty("Content-Type", "application/json");
            c.getOutputStream().write(m.getString("body").getBytes("UTF-8"));
            int status = c.getResponseCode();
            InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            for (int n; in != null && (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            reply(new JSONObject().put("id", id).put("ok", true).put("status", status).put("body", out.toString("UTF-8")));
        } catch (Exception e) {
            fail(id, "network");
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private void fail(int id, String why) {
        try { reply(new JSONObject().put("id", id).put("ok", false).put("error", why)); } catch (JSONException ignored) { }
    }

    private void send(String event, String text) {
        try { reply(new JSONObject().put("event", event).put("text", text)); } catch (JSONException ignored) { }
    }

    private void reply(final JSONObject o) {
        main.post(new Runnable() { @Override public void run() {
            if (port != null && !isDestroyed()) port.postMessage(new WebMessage(o.toString()));
        } });
    }

    private void openOutside(String url) {
        if (!url.startsWith("https://") && !url.startsWith("http://")) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception ignored) { }
    }

    private void takeShared(Intent i) {
        if (i == null || !Intent.ACTION_SEND.equals(i.getAction())) return;
        String t = i.getStringExtra(Intent.EXTRA_TEXT);
        if (t == null) return;
        if (ready) send("shared", t); else shared = t;
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != VOICE || listening == 0) return;
        int id = listening;
        listening = 0;
        ArrayList<String> heard = data == null ? null : data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
        if (result != RESULT_OK || heard == null || heard.isEmpty()) { fail(id, "cancelled"); return; }
        try { reply(new JSONObject().put("id", id).put("ok", true).put("text", heard.get(0))); } catch (JSONException ignored) { }
    }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); takeShared(i); }

    @Override public void onBackPressed() { if (ready) send("back", ""); else super.onBackPressed(); }

    @Override public void onConfigurationChanged(Configuration c) { super.onConfigurationChanged(c); fitBars(c); }

    @Override public void onWindowFocusChanged(boolean has) {
        super.onWindowFocusChanged(has);
        if (has) fitBars(getResources().getConfiguration());
    }

    /** Sideways, the system bars step aside so the video gets the whole height. */
    private void fitBars(Configuration c) {
        boolean wide = c.orientation == Configuration.ORIENTATION_LANDSCAPE;
        getWindow().getDecorView().setSystemUiVisibility(wide
                ? View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                : lightBars ? View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR : View.SYSTEM_UI_FLAG_VISIBLE);
    }

    @Override protected void onPause() { super.onPause(); web.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onDestroy() { net.shutdownNow(); web.destroy(); super.onDestroy(); }
}
