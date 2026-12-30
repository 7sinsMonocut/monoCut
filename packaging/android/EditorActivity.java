package io.github.milfyfk.monocut;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Base64;
import android.view.Gravity;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.TextView;
import android.widget.Toast;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The WebView only serves the packaged editor. All file access uses system pickers. */
public final class EditorActivity extends Activity {
    private static final String HOME = "https://appassets.androidplatform.net/index.html";
    private static final String PEOPLE = "https://7sinsmonocut.github.io/monoCut/people-1.bin";
    private static final String RECORDINGS = "https://appassets.androidplatform.net/recordings/";
    private static final int OPEN = 1, SAVE = 2, SCREEN = 3, ALLOW_SCREEN = 4, ALLOW_PAGE = 5;
    private PermissionRequest asked;
    private String wish = "{}";
    private ValueCallback<Uri[]> picker;
    private WebView view;
    private final Writer writer = new Writer();
    /** How often the page ended shortly after another. Loading it for ever would only heat the phone. */
    private static int ends;
    private static long lastEnd;
    private final RecorderService.Listener ear = this::news;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        view = new WebView(this);
        view.setOnApplyWindowInsetsListener((v, insets) -> {
            v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        setContentView(view);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setSupportMultipleWindows(false);
        view.setWebViewClient(new WebViewClient() {
            /** Android ends the page when memory runs out. The autosaved project comes back with a new one. */
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
                long now = SystemClock.elapsedRealtime();
                ends = now - lastEnd < 60000 ? ends + 1 : 1;
                lastEnd = now;
                if (ends < 4) recreate(); else unable();
                return true;
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                if (HOME.equals(r.getUrl().toString())) {
                    try {
                        return new WebResourceResponse("text/html","utf-8",getAssets().open("index.html"));
                    } catch (IOException ignored) { }
                }
                String url = r.getUrl().toString();
                // The shapes of the realistic people are part of the app.
                if (PEOPLE.equals(url)) {
                    try {
                        return new WebResourceResponse("application/octet-stream",null,200,"OK",
                            java.util.Collections.singletonMap("Access-Control-Allow-Origin","*"),getAssets().open("people-1.bin"));
                    } catch (IOException ignored) { }
                }
                // Finished recordings of the screen, by their number only.
                if (url.startsWith(RECORDINGS)) {
                    File f = recording(url.substring(RECORDINGS.length()));
                    try {
                        if (f != null) return new WebResourceResponse("video/mp4",null,new FileInputStream(f));
                    } catch (IOException ignored) { }
                }
                return new WebResourceResponse("text/plain","utf-8",null);
            }
        });
        view.setWebChromeClient(new WebChromeClient() {
            /** The editor asks for the microphone or a camera. Android asks the person. */
            @Override public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    if (!HOME.startsWith(request.getOrigin().toString().replaceAll("/$",""))) { request.deny(); return; }
                    ArrayList<String> need = new ArrayList<>();
                    for (String r : request.getResources()) {
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) need.add(Manifest.permission.RECORD_AUDIO);
                        else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) need.add(Manifest.permission.CAMERA);
                        else { request.deny(); return; }
                    }
                    need.removeIf(p -> checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED);
                    if (need.isEmpty()) { request.grant(request.getResources()); return; }
                    if (asked != null) asked.deny();
                    asked = request;
                    requestPermissions(need.toArray(new String[0]),ALLOW_PAGE);
                });
            }
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback,
                                                       FileChooserParams params) {
                if (picker != null) picker.onReceiveValue(null);
                picker = callback;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE,
                        params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                startActivityForResult(i,OPEN);
                return true;
            }
        });
        view.addJavascriptInterface(writer,"MonoCutFiles");
        view.addJavascriptInterface(new Screen(),"MonoCutScreen");
        RecorderService.listener = ear;
        view.loadUrl(HOME);
    }

    private void unable() {
        view.destroy();
        view = null;
        ends = 0;
        TextView text = new TextView(this);
        text.setGravity(Gravity.CENTER);
        text.setPadding(60,60,60,60);
        text.setTextSize(18);
        text.setText("The editor was closed by Android several times. Close other apps, update “Android System WebView” in the Play Store, then tap here to try again.");
        text.setOnClickListener(v -> recreate());
        setContentView(text);
    }
    /** A finished recording. The name comes from the page, so nothing but digits is accepted. */
    private File recording(String name) {
        File f = name.matches("[0-9]{1,20}\\.mp4") ? new File(RecorderService.folder(this),name) : null;
        return f != null && f.isFile() ? f : null;
    }
    private void news(JSONObject what) {
        runOnUiThread(() -> { if (view != null) view.evaluateJavascript("window.monocutScreen&&monocutScreen(" + what + ")",null); });
    }
    private void failed(String text) {
        try { news(new JSONObject().put("t","failed").put("text",text)); } catch (JSONException ignored) { }
    }
    private void askForScreen() {
        startActivityForResult(((MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE)).createScreenCaptureIntent(),SCREEN);
    }
    @Override public void onRequestPermissionsResult(int code, String[] names, int[] answers) {
        super.onRequestPermissionsResult(code,names,answers);
        boolean all = answers.length > 0;
        for (int a : answers) all &= a == PackageManager.PERMISSION_GRANTED;
        if (code == ALLOW_PAGE && asked != null) {
            if (all) asked.grant(asked.getResources()); else asked.deny();
            asked = null;
        } else if (code == ALLOW_SCREEN) {
            // Without the microphone the picture can still be recorded.
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                try { wish = new JSONObject(wish).put("mic",false).put("inner",false).toString(); } catch (JSONException ignored) { }
            }
            askForScreen();
        }
    }
    /** What the editor may ask of the recorder. */
    public final class Screen {
        @JavascriptInterface public String can() {
            android.util.DisplayMetrics m = new android.util.DisplayMetrics();
            getWindowManager().getDefaultDisplay().getRealMetrics(m);
            try {
                return new JSONObject().put("width",m.widthPixels).put("height",m.heightPixels).put("fps",getWindowManager().getDefaultDisplay().getRefreshRate())
                    .put("inner",Build.VERSION.SDK_INT >= 29).put("busy",RecorderService.running != null).toString();
            } catch (JSONException e) { return "{}"; }
        }
        @JavascriptInterface public void start(String json) {
            runOnUiThread(() -> {
                if (RecorderService.running != null) return;
                wish = json;
                boolean sound = false;
                try { JSONObject o = new JSONObject(json); sound = o.optBoolean("mic") || o.optBoolean("inner"); } catch (JSONException e) { failed("These settings cannot be read."); return; }
                ArrayList<String> need = new ArrayList<>();
                if (sound) need.add(Manifest.permission.RECORD_AUDIO);
                if (Build.VERSION.SDK_INT >= 33) need.add(Manifest.permission.POST_NOTIFICATIONS);
                need.removeIf(p -> checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED);
                if (need.isEmpty()) askForScreen(); else requestPermissions(need.toArray(new String[0]),ALLOW_SCREEN);
            });
        }
        @JavascriptInterface public void stop() { order(RecorderService.STOP); }
        @JavascriptInterface public void pause() { order(RecorderService.PAUSE); }
        @JavascriptInterface public void mark() { order(RecorderService.MARK); }
        private void order(String what) {
            if (RecorderService.running != null) startService(new Intent(EditorActivity.this,RecorderService.class).setAction(what));
        }
        /** Finished recordings that the editor has not taken over yet. */
        @JavascriptInterface public String waiting() {
            JSONArray all = new JSONArray();
            File[] list = RecorderService.folder(EditorActivity.this).listFiles((d,n) -> n.endsWith(".mp4.json"));
            if (list != null) for (File f : list) {
                try { all.put(new JSONObject(new String(Files.readAllBytes(f.toPath()),StandardCharsets.UTF_8))); } catch (IOException | JSONException ignored) { }
            }
            return all.toString();
        }
        @JavascriptInterface public void taken(String name) {
            File f = recording(name);
            if (f == null) return;
            f.delete();
            new File(f.getPath() + ".json").delete();
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == SCREEN) {
            if (result != RESULT_OK || data == null) { failed("The screen was not allowed."); return; }
            Intent go = new Intent(this,RecorderService.class).setAction(RecorderService.START)
                .putExtra("result",result).putExtra("data",data).putExtra("wish",wish);
            startForegroundService(go);
            return;
        }
        boolean ok = result == RESULT_OK && data != null;
        if (request == OPEN && picker != null) {
            Uri[] uris = null;
            if (ok && data.getClipData() != null) {
                uris = new Uri[data.getClipData().getItemCount()];
                for (int i=0; i<uris.length; i++) uris[i] = data.getClipData().getItemAt(i).getUri();
            } else if (ok && data.getData() != null) {
                uris = new Uri[]{data.getData()};
            }
            picker.onReceiveValue(uris);
            picker = null;
        } else if (request == SAVE) {
            if (ok && data.getData() != null) writer.open(data.getData());
            else view.evaluateJavascript("delete window.writeMovie",null);
        }
    }

    public final class Writer {
        private OutputStream stream;
        @JavascriptInterface public void choose(String name, String mime) {
            runOnUiThread(() -> startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE,name),SAVE));
        }
        synchronized void open(Uri target) {
            try {
                stream = getContentResolver().openOutputStream(target);
                view.evaluateJavascript("window.writeMovie()",null);
            } catch (IOException e) { finish(false); }
        }
        /** The screen stays on while a video is made, because a sleeping phone stops the page. */
        @JavascriptInterface public void awake(boolean on) {
            runOnUiThread(() -> {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }
        @JavascriptInterface public synchronized boolean append(String data) {
            if (stream == null) return false;
            try {
                stream.write(Base64.decode(data,Base64.DEFAULT));
                return true;
            } catch (IOException e) { return false; }
        }
        @JavascriptInterface public synchronized void finish(boolean ok) {
            try { if (stream != null) stream.close(); }
            catch (IOException e) { ok = false; }
            stream = null;
            String message = ok ? "File saved" : "Unable to save file";
            runOnUiThread(() -> Toast.makeText(EditorActivity.this,message,Toast.LENGTH_LONG).show());
        }
    }
    @Override protected void onDestroy() {
        if (writer.stream != null) writer.finish(false);
        if (RecorderService.listener == ear) RecorderService.listener = null;
        if (view != null) view.destroy();
        view = null;
        super.onDestroy();
    }
}
