package kr.shelfcheck.example;

import android.graphics.Color;
import android.graphics.Point;
import android.graphics.Rect;
import android.graphics.RectF;
import android.os.SystemClock;
import android.util.Size;
import android.view.Gravity;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.activity.ComponentActivity;
import androidx.camera.core.Camera;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.CameraState;
import androidx.camera.core.FocusMeteringAction;
import androidx.camera.core.ImageAnalysis;
import androidx.camera.core.ImageProxy;
import androidx.camera.core.MeteringPoint;
import androidx.camera.core.Preview;
import androidx.camera.core.UseCaseGroup;
import androidx.camera.core.ViewPort;
import androidx.camera.core.ZoomState;
import androidx.camera.core.resolutionselector.ResolutionSelector;
import androidx.camera.core.resolutionselector.ResolutionStrategy;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.core.content.ContextCompat;
import androidx.lifecycle.Observer;

import com.google.android.gms.tasks.Tasks;
import com.google.android.gms.tasks.Task;
import com.google.mlkit.vision.barcode.BarcodeScanner;
import com.google.mlkit.vision.barcode.BarcodeScannerOptions;
import com.google.mlkit.vision.barcode.BarcodeScanning;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.nio.ByteBuffer;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.Executor;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/** Rear-camera preview behind the WebView. Only whole registration numbers cross the bridge. */
public final class NativeScanner {
    private final ComponentActivity activity;
    private final FrameLayout root;
    private final WebView web;
    private final Executor ui;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private PreviewView view;
    private ProcessCameraProvider provider;
    private Camera camera;
    private Preview preview;
    private ImageAnalysis analysis;
    private Observer<CameraState> observer;
    private int session, boundWidth, boundHeight, boundRotation;
    private boolean paused, destroyed, torch;
    private float zoom = 1f;
    private long lastFocus;

    // Identity changes when the user moves the window, pauses, switches or stops.
    // A recognition already in flight can never update a later scan session.
    private volatile RectF visible;

    public NativeScanner(ComponentActivity activity, FrameLayout root, WebView web) {
        this.activity = activity;
        this.root = root;
        this.web = web;
        ui = ContextCompat.getMainExecutor(activity);
    }

    private void emit(String type, String key, Object value) {
        emit(type, key, value, null, false);
    }

    private void emit(String type, String key, Object value, String check, boolean lengthWarning) {
        if (destroyed || activity.isDestroyed()) return;
        try {
            JSONObject event = new JSONObject().put("session", session).put("type", type);
            if (key != null) event.put(key, value);
            if (check != null) event.put("check", check);
            if (lengthWarning) event.put("lengthWarning", true);
            web.evaluateJavascript("window.shelfScanEvent?.(" + event + ")", null);
        } catch (JSONException invalid) {
            throw new IllegalArgumentException(invalid);
        }
    }

    public void command(JSONObject request) {
        if (destroyed) return;
        String action = request.optString("action");
        int id = request.optInt("session");
        if ("start".equals(action)) {
            start(id, request.optJSONObject("rect"));
            return;
        }
        if (view == null || id != session) return;
        switch (action) {
            case "stop": stop(); break;
            case "layout": layout(request.optJSONObject("rect")); break;
            case "pause": paused = true; visible = null; break;
            case "resume": paused = false; updateVisibility(); break;
            case "zoom":
                zoom = (float) request.optDouble("value", 1);
                if (!Float.isFinite(zoom)) zoom = 1f;
                applyControls();
                updateVisibility();
                break;
            case "torch":
                torch = request.optBoolean("value");
                applyControls();
                break;
        }
    }

    private void start(int id, JSONObject rect) {
        stop();
        session = id;
        paused = torch = false;
        zoom = 1f;
        PreviewView target = new PreviewView(activity);
        view = target;
        target.setImplementationMode(PreviewView.ImplementationMode.COMPATIBLE);
        target.setScaleType(PreviewView.ScaleType.FILL_CENTER);
        target.setBackgroundColor(Color.BLACK);
        target.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            if (view == target) bind();
        });
        root.addView(target, 0, new FrameLayout.LayoutParams(1, 1));
        if (!layout(rect)) {
            fail("카메라 표시 영역을 확인할 수 없습니다.");
            return;
        }
        ListenableFuture<ProcessCameraProvider> pending = ProcessCameraProvider.getInstance(activity);
        pending.addListener(() -> {
            if (view != target) return;
            try {
                provider = pending.get();
                bind();
            } catch (Exception failure) {
                fail("카메라를 시작할 수 없습니다. 카메라 권한을 확인해 주세요.");
            }
        }, ui);
    }

    private boolean layout(JSONObject rect) {
        if (rect == null) return false;
        double vw = rect.optDouble("viewportWidth"), vh = rect.optDouble("viewportHeight");
        double x = rect.optDouble("left") / vw, y = rect.optDouble("top") / vh;
        double w = rect.optDouble("width") / vw, h = rect.optDouble("height") / vh;
        if (!(vw > 0 && vh > 0 && w > 0 && h > 0 && w <= 4 && h <= 4)
                || !Double.isFinite(x) || !Double.isFinite(y)) return false;
        int width = (int) Math.round(w * web.getWidth());
        int height = (int) Math.round(h * web.getHeight());
        if (width < 2 || height < 2) return false;
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(width, height, Gravity.TOP | Gravity.LEFT);
        // FrameLayout applies its own window insets to both siblings.
        params.leftMargin = web.getLeft() - root.getPaddingLeft() + (int) Math.round(x * web.getWidth());
        params.topMargin = web.getTop() - root.getPaddingTop() + (int) Math.round(y * web.getHeight());
        FrameLayout.LayoutParams old = (FrameLayout.LayoutParams) view.getLayoutParams();
        if (old.width == width && old.height == height && old.topMargin == params.topMargin
                && old.leftMargin == params.leftMargin) {
            if (view.getDisplay() != null && boundRotation != view.getDisplay().getRotation()) bind();
            return true;
        }
        visible = null;
        view.setLayoutParams(params);
        return true;
    }

    private void updateVisibility() {
        Rect clip = new Rect();
        if (paused || camera == null || !view.getLocalVisibleRect(clip)) {
            visible = null;
            return;
        }
        float width = view.getWidth(), height = view.getHeight();
        visible = new RectF(clip.left / width, clip.top / height, clip.right / width, clip.bottom / height);
    }

    private void bind() {
        if (provider == null || view.getDisplay() == null || view.getWidth() <= 1 || view.getHeight() <= 1) return;
        int rotation = view.getDisplay().getRotation();
        if (camera != null && boundWidth == view.getWidth() && boundHeight == view.getHeight()
                && boundRotation == rotation) {
            updateVisibility();
            return;
        }
        ViewPort viewport = view.getViewPort(rotation);
        if (viewport == null) return;
        boolean opening = camera == null;
        unbind();
        try {
            boundWidth = view.getWidth();
            boundHeight = view.getHeight();
            boundRotation = rotation;
            preview = new Preview.Builder().setTargetRotation(rotation).build();
            preview.setSurfaceProvider(view.getSurfaceProvider());
            ResolutionSelector size = new ResolutionSelector.Builder().setResolutionStrategy(
                    new ResolutionStrategy(new Size(1600, 1200),
                            ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER)).build();
            ImageAnalysis stream = new ImageAnalysis.Builder()
                    .setTargetRotation(rotation)
                    .setResolutionSelector(size)
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build();
            analysis = stream;
            stream.setAnalyzer(worker, frame -> analyze(stream, frame));
            // The two streams may have different sensor resolutions. A shared
            // viewport makes ImageProxy.getCropRect() match the visible preview.
            UseCaseGroup group = new UseCaseGroup.Builder().setViewPort(viewport)
                    .addUseCase(preview).addUseCase(stream).build();
            Camera bound = provider.bindToLifecycle(activity, CameraSelector.DEFAULT_BACK_CAMERA, group);
            camera = bound;
            observer = state -> {
                if (camera == bound && state.getError() != null) {
                    fail("카메라에 연결할 수 없습니다. 다른 카메라 앱을 닫고 다시 시도해 주세요.");
                }
            };
            bound.getCameraInfo().getCameraState().observe(activity, observer);
            if (camera != bound) return;
            applyControls();
            updateVisibility();
            view.postDelayed(() -> { if (camera == bound) focus(); }, 450);
            if (opening) emit("ready", "torch", bound.getCameraInfo().hasFlashUnit());
        } catch (RuntimeException failure) {
            fail("후면 카메라를 열 수 없습니다. 직접 입력을 이용해 주세요.");
        }
    }

    private void applyControls() {
        if (camera == null) return;
        ZoomState state = camera.getCameraInfo().getZoomState().getValue();
        if (state != null) {
            float ratio = Math.max(state.getMinZoomRatio(), Math.min(state.getMaxZoomRatio(), zoom));
            camera.getCameraControl().setZoomRatio(ratio);
        }
        if (camera.getCameraInfo().hasFlashUnit()) camera.getCameraControl().enableTorch(torch);
    }

    private void focus() {
        if (visible == null) return;
        lastFocus = SystemClock.elapsedRealtime();
        MeteringPoint point = view.getMeteringPointFactory().createPoint(
                view.getWidth() * visible.centerX(), view.getHeight() * visible.centerY(), .35f);
        FocusMeteringAction action = new FocusMeteringAction.Builder(point,
                FocusMeteringAction.FLAG_AF | FocusMeteringAction.FLAG_AE)
                .setAutoCancelDuration(1, TimeUnit.SECONDS).build();
        if (camera.getCameraInfo().isFocusMeteringSupported(action)) {
            camera.getCameraControl().startFocusAndMetering(action);
        }
    }

    // One ML Kit pass per fresh frame. Every fallback is followed by upright
    // on a miss. Favor common hand-held tilts before trying sideways books.
    private TextRecognizer recognizer;
    private BarcodeScanner verifier;
    private boolean verifyEnabled = true;
    private WideLabelReader wideReader;
    private final LengthWarning lengthWarning = new LengthWarning();
    private final WideLabelReader.FollowUp wideFollowUp = new WideLabelReader.FollowUp();
    private byte[] nv21, tilted;
    private static final int TILT = 27;
    private static final double COS = Math.cos(Math.toRadians(TILT));
    private static final double SIN = Math.sin(Math.toRadians(TILT));
    private static final int[] TURNS = {0, TILT, 0, -TILT, 0, 90, 0, TILT, 0, -TILT, 0, 270, 0, 180};
    private int turn;
    private boolean matched;
    private int tiltedWidth, tiltedHeight, stepX, stepY;
    private final String[] nearest = new String[3];
    private final double[] distances = new double[3];

    // An independent reading can veto a misread of the printed number. It can
    // never add a book by itself. ISBNs and other product codes are ignored.
    private Task<List<Barcode>> verification(InputImage image) {
        if (!verifyEnabled) return null;
        try {
            if (verifier == null) verifier = BarcodeScanning.getClient(
                new BarcodeScannerOptions.Builder().setBarcodeFormats(
                    Barcode.FORMAT_CODE_39, Barcode.FORMAT_CODE_128, Barcode.FORMAT_CODE_93).build());
            return verifier.process(image);
        } catch (RuntimeException unavailable) {
            verifyEnabled = false;
            return null;
        }
    }

    private static String checkedCode(Task<List<Barcode>> task) {
        if (task == null || !task.isSuccessful()) return null;
        String check = null;
        for (Barcode item : task.getResult()) {
            String raw = LabelCode.barcode(item.getRawValue());
            if (raw == null) continue;
            if (check != null && !check.equals(raw)) return null;
            check = raw;
        }
        return check;
    }

    // Old W stickers use a very wide typeface, which ML Kit sometimes skips.
    // Only the barcode's location goes into the second print reader.
    private static Point[] wideCorners(Task<List<Barcode>> task, String check) {
        if (task == null || check == null || check.charAt(0) != 'W' || task.getResult().size() != 1) return null;
        Barcode item = task.getResult().get(0);
        if (item.getFormat() != Barcode.FORMAT_CODE_39) return null;
        Point[] p = item.getCornerPoints();
        return p != null && p.length == 4 ? p : null;
    }

    // Keep the current angle for just one more frame after a new W label
    // misses. A second miss resumes the normal camera rotation search.
    private boolean readWide(Point[] p, String check, byte[] pixels, int width, int height,
                             int rotation, RectF area, long start, JSONArray codes) {
        int i = distance(p[0], p[1]) >= distance(p[1], p[2]) ? 0 : 1;
        Point a = p[i], b = p[i + 1], c = p[i + 2], d = p[(i + 3) % 4];
        double x1 = (a.x + d.x) * .5, y1 = (a.y + d.y) * .5;
        double x2 = (b.x + c.x) * .5, y2 = (b.y + c.y) * .5;
        double span = Math.hypot(x2 - x1, y2 - y1);
        if (span < 160) {
            wideFollowUp.reset();
            return false;
        }
        boolean repeat = wideFollowUp.next(area, TURNS[turn], start, check,
                (x1 + x2) * .5, (y1 + y2) * .5, span);
        if (wideReader == null) wideReader = new WideLabelReader();
        String printed = wideReader.read(pixels, width, height, rotation, x1, y1, x2, y2, repeat);
        if (printed == null) return !repeat;
        if (check.equals(printed)) codes.put(printed);
        else wideFollowUp.reset();
        return false;
    }

    private void analyze(ImageAnalysis stream, ImageProxy frame) {
        RectF area = visible;
        long start = SystemClock.elapsedRealtime();
        try {
            if (area == null || stream != analysis) return;
            if (recognizer == null) recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
            int rotation = frame.getImageInfo().getRotationDegrees();
            Rect crop = crop(frame.getCropRect(), area, rotation);
            int w = crop.width(), h = crop.height();
            if (w < 48 || h < 48) return;
            copyLuma(frame.getPlanes()[0], crop);
            int correction = TURNS[turn];
            boolean deskew = Math.abs(correction) == TILT;
            if (deskew) rotateLuma(w, h, correction);
            int angle = deskew ? rotation : (rotation + correction) % 360;
            int iw = deskew ? tiltedWidth : w, ih = deskew ? tiltedHeight : h;
            byte[] pixels = deskew ? tilted : nv21;
            InputImage input = InputImage.fromByteArray(pixels, iw, ih, angle, InputImage.IMAGE_FORMAT_NV21);
            // Wait on the analyzer's dedicated worker, never the UI thread.
            // Keeping the proxy until completion lets CameraX discard old frames.
            Task<Text> reading = recognizer.process(input);
            Task<List<Barcode>> verification = verification(input);
            if (verification != null) Tasks.await(Tasks.whenAllComplete(reading, verification));
            Text text = Tasks.await(reading);
            if (area != visible) return;
            JSONArray codes = codes(text, w, h, angle, deskew);
            String bar = checkedCode(verification);
            Point[] wide = codes.length() == 0 ? wideCorners(verification, bar) : null;
            boolean keepAngle = false;
            if (wide != null) {
                keepAngle = readWide(wide, bar, pixels, iw, ih, angle, area, start, codes);
            } else {
                wideFollowUp.reset();
            }
            String check = codes.length() == 1 ? bar : null;
            // Keep a successful angle for the next consensus frame. After a
            // brief loss at that angle, retry it once after checking upright.
            if (!keepAngle && (codes.length() == 0 || (check != null && !check.equals(codes.optString(0))))) {
                turn = matched && correction != 0 ? turn - 1 : (turn + 1) % TURNS.length;
            } else if (correction == 0) {
                turn = 0;
            }
            matched = codes.length() != 0;
            boolean sawText = !text.getTextBlocks().isEmpty();
            String sample = codes.length() == 0 && bar == null
                    ? wrongLength(text, w, h, angle, deskew, verification) : LengthWarning.BLOCKED;
            boolean warn = lengthWarning.observe(area, start, sample);
            ui.execute(() -> {
                long now = SystemClock.elapsedRealtime();
                if (area != visible || stream != analysis || now - start > 1200) return;
                if (codes.length() > 0) lastFocus = now;
                else if (sawText && now - lastFocus > 4000) focus();
                emit("frame", "codes", codes, check, warn);
            });
        } catch (Exception failure) {
            ui.execute(() -> {
                if (area == visible && stream == analysis) fail("문자 인식기를 열 수 없습니다. 다시 시도해 주세요.");
            });
        } finally {
            frame.close();
        }
    }

    private static Rect crop(Rect roi, RectF clip, int rotation) {
        // Inverse display rotation maps a scrolled, partly clipped WebView
        // window into the camera's unrotated buffer.
        for (int i = 0; i < rotation; i += 90) {
            clip = new RectF(clip.top, 1 - clip.right, clip.bottom, 1 - clip.left);
        }
        int x = roi.left + Math.round(clip.left * roi.width());
        int y = roi.top + Math.round(clip.top * roi.height());
        int width = (roi.left + Math.round(clip.right * roi.width()) - x) & ~1;
        int height = (roi.top + Math.round(clip.bottom * roi.height()) - y) & ~1;
        return new Rect(x, y, x + width, y + height);
    }

    // YUV_420_888 has a tightly packed luma plane per row. Neutral chroma lets
    // ML Kit process just this visible crop without a Bitmap or JPEG conversion.
    private void copyLuma(ImageProxy.PlaneProxy luma, Rect crop) {
        int w = crop.width(), pixels = w * crop.height();
        if (nv21 == null || nv21.length != pixels * 3 / 2) {
            nv21 = new byte[pixels * 3 / 2];
            Arrays.fill(nv21, pixels, nv21.length, (byte) 128);
        }
        ByteBuffer src = luma.getBuffer().duplicate();
        for (int y = 0; y < crop.height(); y++) {
            src.position((crop.top + y) * luma.getRowStride() + crop.left);
            src.get(nv21, y * w, w);
        }
    }

    // Arbitrary correction cannot be sent as ML Kit's quarter-turn metadata.
    // Bilinear inverse sampling combines tilt and upscaling in one luma pass.
    // Both signs reuse the same buffer. Preserve a wide area on tall and wide
    // previews by accounting for the rotated central 70% on both axes.
    private void rotateLuma(int w, int h, int correction) {
        double scale = Math.max(1, Math.min(1.5, 1440.0 / Math.max(w, h)));
        tiltedWidth = (int) (scale * Math.max(.92 * w, .70 * (w * COS + h * SIN))) & ~1;
        tiltedHeight = (int) (scale * Math.max(.92 * h, .70 * (h * COS + w * SIN))) & ~1;
        int pixels = tiltedWidth * tiltedHeight;
        if (tilted == null || tilted.length != pixels * 3 / 2) {
            tilted = new byte[pixels * 3 / 2];
            Arrays.fill(tilted, pixels, tilted.length, (byte) 128);
        }
        // 16.16 coordinates, 8-bit fractions for interpolation.
        int dx = stepX = (int) Math.round(65536 * COS / scale);
        int dy = stepY = (int) Math.round(65536 * (correction > 0 ? -SIN : SIN) / scale);
        int left = (w << 15) - dx * (tiltedWidth / 2) + dy * (tiltedHeight / 2);
        int top = (h << 15) - dy * (tiltedWidth / 2) - dx * (tiltedHeight / 2);
        byte[] src = nv21, dst = tilted;
        int out = 0;
        for (int row = 0; row < tiltedHeight; row++, left -= dy, top += dx) {
            int u = left, v = top;
            for (int col = 0; col < tiltedWidth; col++, u += dx, v += dy) {
                int x = u >> 16, y = v >> 16;
                if (x < 0 || x >= w - 1 || y < 0 || y >= h - 1) {
                    dst[out++] = (byte) 235;
                    continue;
                }
                int p = y * w + x, fx = (u >> 8) & 255, fy = (v >> 8) & 255;
                int a = (src[p] & 255) * (256 - fx) + (src[p + 1] & 255) * fx;
                int b = (src[p + w] & 255) * (256 - fx) + (src[p + w + 1] & 255) * fx;
                dst[out++] = (byte) ((a * (256 - fy) + b * fy + 32768) >> 16);
            }
        }
    }

    private boolean insideSource(Point[] corners, int w, int h, int angle, int sourceW, int sourceH) {
        // A truncated number beside the white padding is still a partial read.
        for (Point point : corners) {
            int x = point.x - w / 2, y = point.y - h / 2;
            for (int i = 0; i < angle; i += 90) {
                int previousX = x;
                x = y;
                y = -previousX;
            }
            if (Math.abs(stepX * x - stepY * y) >= ((sourceW / 2 - 3) << 16)
                    || Math.abs(stepY * x + stepX * y) >= ((sourceH / 2 - 3) << 16)) return false;
        }
        return true;
    }

    private JSONArray codes(Text text, int sourceW, int sourceH, int angle, boolean deskew) {
        int width = deskew ? tiltedWidth : sourceW, height = deskew ? tiltedHeight : sourceH;
        int w = angle % 180 == 0 ? width : height, h = angle % 180 == 0 ? height : width;
        Arrays.fill(nearest, null);
        Arrays.fill(distances, Double.POSITIVE_INFINITY);
        for (Text.TextBlock block : text.getTextBlocks()) {
            for (Text.Line line : block.getLines()) {
                String value = LabelCode.printed(line.getText());
                if (value == null || !(line.getConfidence() >= .76f)) continue;
                Rect box = line.getBoundingBox();
                Point[] corners = line.getCornerPoints();
                if (box == null || box.left <= 2 || box.top <= 2 || box.right >= w - 2 || box.bottom >= h - 2
                        || corners == null || corners.length < 4) continue;
                if (deskew && !insideSource(corners, w, h, angle, sourceW, sourceH)) continue;
                double a = distance(corners[0], corners[1]), b = distance(corners[0], corners[3]);
                double length = Math.max(a, b), thickness = Math.min(a, b);
                if (thickness < 10 || length < 54 || length < 2.2 * thickness || length > 14 * thickness) continue;
                // The only allowed split is a nearby prefix and six complete
                // digits. Never join scattered title numbers or infer digits.
                if (value.length() == 8) {
                    List<Text.Element> parts = line.getElements();
                    if (parts.size() != 2 || line.getConfidence() < .84f) continue;
                    Point[] prefix = parts.get(0).getCornerPoints(), digits = parts.get(1).getCornerPoints();
                    if (prefix == null || digits == null || prefix.length < 2 || digits.length < 1
                            || distance(prefix[1], digits[0]) > thickness) continue;
                    value = value.replace(" ", "");
                }
                double d = Math.hypot(box.exactCenterX() / w - .5, box.exactCenterY() / h - .5);
                int end = nearest.length - 1;
                for (int i = 0; i < nearest.length; i++) {
                    if (value.equals(nearest[i])) { end = i; break; }
                }
                if (d >= distances[end]) continue;
                while (end > 0 && d < distances[end - 1]) {
                    distances[end] = distances[end - 1];
                    nearest[end] = nearest[end - 1];
                    end--;
                }
                nearest[end] = value;
                distances[end] = d;
            }
        }
        JSONArray result = new JSONArray();
        for (String code : nearest) if (code != null) result.put(code);
        return result;
    }

    // Only inspect the existing OCR result after both ordinary and wide reads miss.
    // A clipped edge or conflicting number must not be treated as a short label.
    private String wrongLength(Text text, int sourceW, int sourceH, int angle, boolean deskew,
                               Task<List<Barcode>> verification) {
        if (verification != null && verification.isSuccessful()) {
            for (Barcode item : verification.getResult()) {
                String raw = item.getRawValue();
                if (LabelCode.printed(raw) != null) return LengthWarning.BLOCKED;
            }
        }
        int width = deskew ? tiltedWidth : sourceW, height = deskew ? tiltedHeight : sourceH;
        int w = angle % 180 == 0 ? width : height, h = angle % 180 == 0 ? height : width;
        String sample = null;
        for (Text.TextBlock block : text.getTextBlocks()) {
            for (Text.Line line : block.getLines()) {
                String value = line.getText();
                if (LabelCode.printed(value) != null) return LengthWarning.BLOCKED;
                if (!LengthWarning.matches(value)) continue;
                value = LabelCode.prefix(value);
                Rect box = line.getBoundingBox();
                Point[] points = line.getCornerPoints();
                if (!(line.getConfidence() >= .90f) || box == null || points == null || points.length != 4)
                    return LengthWarning.BLOCKED;
                double a = distance(points[0], points[1]), b = distance(points[0], points[3]);
                double thickness = Math.min(a, b), length = Math.max(a, b);
                int margin = (int) Math.ceil(thickness);
                if (thickness < 12 || length < 54 || length < 2.2 * thickness || length > 14 * thickness
                        || box.left <= margin || box.top <= margin || box.right >= w - margin || box.bottom >= h - margin
                        || (deskew && !insideSource(points, w, h, angle, sourceW - 2 * margin, sourceH - 2 * margin)))
                    return LengthWarning.BLOCKED;
                if (value.indexOf(' ') >= 0) {
                    List<Text.Element> parts = line.getElements();
                    if (parts.size() != 2) return LengthWarning.BLOCKED;
                    Point[] prefix = parts.get(0).getCornerPoints(), digits = parts.get(1).getCornerPoints();
                    if (prefix == null || digits == null || prefix.length < 2 || digits.length < 1
                            || distance(prefix[1], digits[0]) > thickness) return LengthWarning.BLOCKED;
                    value = value.replace(" ", "");
                }
                if (sample != null && !sample.equals(value)) return LengthWarning.BLOCKED;
                sample = value;
            }
        }
        return sample;
    }

    private static double distance(Point p, Point q) {
        return Math.hypot(p.x - q.x, p.y - q.y);
    }

    private void unbind() {
        visible = null;
        if (camera != null) camera.getCameraInfo().getCameraState().removeObserver(observer);
        if (analysis != null) analysis.clearAnalyzer();
        if (provider != null && preview != null && analysis != null) provider.unbind(preview, analysis);
        camera = null;
        preview = null;
        analysis = null;
        observer = null;
    }

    private void release() {
        unbind();
        provider = null;
        root.removeView(view);
        view = null;
        worker.execute(() -> {
            turn = 0;
            matched = false;
            nv21 = tilted = null;
            wideReader = null;
            lengthWarning.reset();
            wideFollowUp.reset();
            Arrays.fill(nearest, null);
            if (recognizer != null) recognizer.close();
            if (verifier != null) verifier.close();
            verifier = null;
            verifyEnabled = true;
            recognizer = null;
        });
    }

    private void fail(String message) {
        if (view == null) return;
        release();
        emit("error", "message", message);
    }

    public void stop() {
        if (view == null) return;
        release();
        emit("stopped", null, null);
    }

    public void destroy() {
        destroyed = true;
        stop();
        worker.shutdown();
    }
}
