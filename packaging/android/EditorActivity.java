package io.github.milfyfk.monocut;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.webkit.*;
import android.widget.Toast;
import java.io.IOException;
import java.io.OutputStream;

/** The WebView only serves the packaged editor. All file access uses system pickers. */
public final class EditorActivity extends Activity {
    private static final String HOME = "https://appassets.androidplatform.net/index.html";
    private static final int OPEN = 1, SAVE = 2;
    private ValueCallback<Uri[]> picker;
    private WebView view;
    private final Writer writer = new Writer();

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
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                if (HOME.equals(r.getUrl().toString())) {
                    try {
                        return new WebResourceResponse("text/html","utf-8",getAssets().open("index.html"));
                    } catch (IOException ignored) { }
                }
                return new WebResourceResponse("text/plain","utf-8",null);
            }
        });
        view.setWebChromeClient(new WebChromeClient() {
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
        view.loadUrl(HOME);
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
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
        view.destroy();
        super.onDestroy();
    }
}
