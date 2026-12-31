package kr.shelfcheck.example;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import androidx.activity.ComponentActivity;
import android.webkit.JavascriptInterface;
import android.graphics.Color;
import org.json.JSONObject;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;

/** Only the packaged HTML, JS, fonts, WASM and catalog are accessible. */
public final class MainActivity extends ComponentActivity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final Uri INPUT_SHEET = BuildConfig.SHEET_ID.isEmpty() ? null : Uri.parse(
            "https://docs.google.com/spreadsheets/d/" + BuildConfig.SHEET_ID + "/edit?usp=sharing");
    private static final String VIDEO = PermissionRequest.RESOURCE_VIDEO_CAPTURE;
    private static final int CAMERA_REQUEST = 1;
    private PermissionRequest pendingCamera;
    private NativeScanner scanner;
    private JSONObject pendingNative;
    private boolean started;
    private WebView web;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(245, 247, 246));
        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        root.addView(web);
        scanner = new NativeScanner(this, root, web);
        if (Build.VERSION.SDK_INT >= 35) {
            root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
                @Override public WindowInsets onApplyWindowInsets(View view, WindowInsets insets) {
                    int types = WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                            | WindowInsets.Type.ime();
                    android.graphics.Insets edge = insets.getInsets(types);
                    view.setPadding(edge.left, edge.top, edge.right, edge.bottom);
                    return WindowInsets.CONSUMED;
                }
            });
        }
        setContentView(root);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setGeolocationEnabled(false);
        web.setWebViewClient(new LocalContent());
        web.setWebChromeClient(new CameraAccess());
        web.addJavascriptInterface(new ScannerBridge(), "ShelfCamera");
        web.loadUrl("https://" + HOST + "/index.html");
    }

    private final class ScannerBridge {
        @JavascriptInterface public boolean hasRegistrationSheet() {
            return !BuildConfig.REGISTRATION_SHEET_URL.isEmpty();
        }

        @JavascriptInterface public void postMessage(String raw) {
            if (raw == null || raw.length() > 1024) return;
            runOnUiThread(() -> {
                if (!started || web.getUrl() == null || !trusted(Uri.parse(web.getUrl()))) return;
                JSONObject msg;
                try { msg = new JSONObject(raw); } catch (Exception ex) { return; }
                String action = msg.optString("action");
                if ("openSheet".equals(action)) {
                    openSheet(INPUT_SHEET, "입력");
                    return;
                }
                if ("openRegistrationSheet".equals(action)) {
                    if (hasRegistrationSheet()) {
                        openSheet(Uri.parse(BuildConfig.REGISTRATION_SHEET_URL), "등록");
                    }
                    return;
                }
                if ("stop".equals(action) && pendingNative != null
                        && pendingNative.optInt("session") == msg.optInt("session")) {
                    pendingNative = null;
                }
                if ("start".equals(action) && checkSelfPermission(Manifest.permission.CAMERA)
                        != PackageManager.PERMISSION_GRANTED) {
                    pendingNative = msg;
                    requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA_REQUEST);
                    return;
                }
                scanner.command(msg);
            });
        }
    }

    // Only fixed destinations can leave the offline WebView. Never forward a
    // caller-supplied URL, clipboard contents, or shelf data to the intent.
    private void openSheet(Uri destination, String label) {
        if (!hasWindowFocus()) return;
        if (destination == null) {
            Toast.makeText(this, "이 설치 파일에는 입력 시트가 설정되지 않았어요.", Toast.LENGTH_SHORT).show();
            return;
        }
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, destination)
                    .addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException | SecurityException unavailable) {
            Toast.makeText(this, label + " 시트를 열 수 없어요. Google Sheets 앱이나 브라우저를 확인해 주세요.",
                    Toast.LENGTH_LONG).show();
            return;
        }
        scanner.stop();
    }

    private static boolean trusted(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getHost())
                && uri.getUserInfo() == null && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    private static String mime(String name) {
        if (name.endsWith(".html")) return "text/html";
        if (name.endsWith(".js") || name.endsWith(".mjs")) return "text/javascript";
        if (name.endsWith(".css")) return "text/css";
        if (name.endsWith(".svg")) return "image/svg+xml";
        if (name.endsWith(".png")) return "image/png";
        if (name.endsWith(".webp")) return "image/webp";
        if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "image/jpeg";
        if (name.endsWith(".json")) return "application/json";
        if (name.endsWith(".webmanifest")) return "application/manifest+json";
        if (name.endsWith(".wasm")) return "application/wasm";
        if (name.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }

    private final class LocalContent extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !trusted(request.getUrl());
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String path = uri.getPath();
            if (trusted(uri) && "GET".equals(request.getMethod()) && path != null
                    && path.startsWith("/") && !path.contains("..") && !path.contains("\\")) {
                String name = path.equals("/") ? "index.html" : path.substring(1);
                try {
                    InputStream file = getAssets().open("web/" + name + (name.endsWith(".gz") ? ".bin" : ""));
                    String type = mime(name);
                    return new WebResourceResponse(type, type.startsWith("text/") ? "UTF-8" : null,
                            200, "OK", Collections.singletonMap("Cache-Control", "no-store"), file);
                } catch (IOException ignored) {
                    // Do not fall back to a network request.
                }
            }
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, null);
        }
    }

    private final class CameraAccess extends WebChromeClient {
        @Override public void onPermissionRequest(PermissionRequest request) {
            String[] resources = request.getResources();
            if (!trusted(request.getOrigin()) || resources.length != 1
                    || !VIDEO.equals(resources[0]) || pendingCamera != null) {
                request.deny();
            } else if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                request.grant(new String[]{VIDEO});
            } else {
                pendingCamera = request;
                requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA_REQUEST);
            }
        }

        @Override public void onPermissionRequestCanceled(PermissionRequest request) {
            if (pendingCamera == request) pendingCamera = null;
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] grants) {
        super.onRequestPermissionsResult(code, permissions, grants);
        if (code != CAMERA_REQUEST) return;
        if (pendingNative != null) {
            JSONObject msg = pendingNative;
            pendingNative = null;
            if (grants.length > 0 && grants[0] == PackageManager.PERMISSION_GRANTED) {
                scanner.command(msg);
            } else {
                web.evaluateJavascript("window.shelfScanEvent?.({session:" + msg.optInt("session")
                    + ",type:'error',message:'카메라 권한을 허용해 주세요.'})", null);
            }
            return;
        }
        if (pendingCamera == null) return;
        PermissionRequest request = pendingCamera;
        pendingCamera = null;
        if (grants.length == 1 && grants[0] == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[]{VIDEO});
        } else {
            request.deny();
        }
    }

    @Override protected void onStart() {
        super.onStart();
        started = true;
        web.onResume();
    }

    @Override protected void onStop() {
        started = false;
        pendingNative = null;
        scanner.stop();
        web.onPause();
        super.onStop();
    }

    @Override protected void onDestroy() {
        scanner.destroy();
        if (pendingCamera != null) pendingCamera.deny();
        ((ViewGroup) web.getParent()).removeView(web);
        web.destroy();
        super.onDestroy();
    }
}
