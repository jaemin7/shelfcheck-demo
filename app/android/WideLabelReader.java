package kr.shelfcheck.example;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;

/**
 * Secondary print reader for wide W labels. The barcode supplies geometry only.
 * Read all seven disconnected glyphs independently, without the catalog or the
 * decoded barcode value. The caller must compare both readings before use.
 */
final class WideLabelReader {
    // Only schedules work. Never pass the bar value into digit classification
    // or reuse a print reading from a previous frame.
    static final class FollowUp {
        private Object session;
        private String last;
        private int view;
        private long time;
        private double x, y, width;

        boolean next(Object area, int orientation, long now, String code,
                     double cx, double cy, double span) {
            boolean same = area == session && orientation == view && code.equals(last)
                    && now > time && now - time <= 320
                    && span >= width * .75 && span <= width * 1.33
                    && Math.hypot(cx - x, cy - y) <= Math.min(width, span) * .35;
            session = area;
            last = code;
            view = orientation;
            time = now;
            x = cx;
            y = cy;
            width = span;
            return same;
        }

        void reset() {
            session = null;
            last = null;
        }
    }

    // Work in a small patch with a nominal barcode width of 400 pixels.
    private static final int WIDTH = 344, HEIGHT = 160;
    private final byte[] patch = new byte[WIDTH * HEIGHT];
    private final byte[] raw = new byte[WIDTH * HEIGHT];
    private final ArrayList<Glyph> row = new ArrayList<>(8);
    private final ArrayList<Glyph> letters = new ArrayList<>(21);
    private boolean uncertainRow;
    private final int[] queue = new int[WIDTH * HEIGHT];
    private final int[] histogram = new int[256];

    // Coarse silhouettes for the wide label typeface. Include every digit as
    // a competitor, especially the similar pairs 0/8, 5/6 and 3/9.
    private static final String FONT = "W0123456789";
    private static final String[] ROWS = {
        "###....##....### ..######.. ......#### ..######.. ..######.. .....####. #########. ..######.. .######### ..######.. ..######..",
        "###...###....### .########. ....###### .########. .########. ....#####. #########. .########. ########## .########. .########.",
        "###...####..###. ####..#### ########## ####..#### ####..#### ...######. ###....... ####..###. ......#### ####..#### ####..####",
        ".##...####..###. ###....### ########## ###....### ###...#### ..#######. ###....... ####...... .....####. ###....### ###....###",
        ".##...####..###. ###....### .....##### ......#### .....####. ..##.####. ########.. #########. .....###.. ####..#### ###....###",
        ".###.##.###.##.. ###....### .....##### .....####. ....#####. .###.####. ########## ########## ....####.. .########. ####..####",
        ".###.##..##.##.. ###....### .....##### ...#####.. ....#####. ###..####. ###...#### ####..#### ...####... .########. .#########",
        "..##.##..#####.. ###....### .....##### ..####.... .##....### ########## .......### ###....### ...####... ####..#### ..########",
        "..####...####... ###....### .....##### .####..... ###....### ########## ###....### ###....### ...###.... ###....### ......####",
        "..####...####... ####..#### .....##### #####..... ####..#### .....####. ####..#### ####..#### ..####.... ####..#### ###...####",
        "..####...####... .########. .....##### ########## .########. .....####. .########. .########. ..####.... .########. .########.",
        "..####...####... ..######.. .....##### ########## ..######.. .....####. ..######.. ..######.. ..####.... ..######.. ..######.."
    };
    private static final String[][] MASKS = new String[ROWS.length][];
    static {
        for (int i = 0; i < ROWS.length; i++) MASKS[i] = ROWS[i].split(" ");
    }

    // left/right are the midpoints of the short sides in the upright image.
    // Quarter-turn rotation is metadata, so sample the original Y plane directly.
    String read(byte[] y, int w, int h, int rotation, double leftX, double leftY,
                double rightX, double rightY) {
        return read(y, w, h, rotation, leftX, leftY, rightX, rightY, false);
    }

    String read(byte[] y, int w, int h, int rotation, double leftX, double leftY,
                double rightX, double rightY, boolean retry) {
        double cx = (leftX + rightX) * .5, cy = (leftY + rightY) * .5;
        double dx = (rightX - leftX) / 400, dy = (rightY - leftY) / 400;
        if (Math.hypot(dx, dy) < .40) return null;
        for (int r = rotation; r > 0; r -= 90) {
            double t = cx;
            cx = cy;
            cy = (r % 180 == 0 ? w : h) - 1 - t;
            t = dx;
            dx = dy;
            dy = -t;
        }
        align(y, w, h, cx, cy, dx, dy);
        // A reversed pair of endpoints puts the print on the opposite side.
        for (int sign = 1; sign >= -1; sign -= 2) {
            uncertainRow = false;
            String code = sample(y, w, h, cx, cy, sign * alongX, sign * alongY,
                    sign * downX, sign * downY, retry);
            if (code != null) return code;
            // If rectification left an ambiguous digit in a complete row, keep
            // the original projection as a fallback. Never replace a full code.
            if (uncertainRow && (alongX != dx || alongY != dy || downX != -dy || downY != dx)) {
                code = sample(y, w, h, cx, cy, sign * dx, sign * dy, -sign * dy, sign * dx, false);
                if (code != null) return code;
            }
        }
        return null;
    }

    // A decoder may report one horizontal scan line even on a slanted label.
    // Fit the baseline through the centers of cells with parallel edges. Estimate
    // the direction of the bars separately, since perspective can shear the row.
    private double alongX, alongY, downX, downY;

    private void align(byte[] pixels, int w, int h, double cx, double cy, double dx, double dy) {
        alongX = dx;
        alongY = dy;
        downX = -dy;
        downY = dx;
        double mass = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, gx = 0, gy = 0;
        double scale = Math.hypot(dx, dy);
        int step = Math.max(1, (int) Math.round(scale * 2)), radius = step * 2;
        for (int v = -96; v <= 96; v += 12) {
            for (int u = -156; u <= 156; u += 12) {
                int x = (int) Math.round(cx + u * dx - v * dy);
                int y = (int) Math.round(cy + u * dy + v * dx);
                if (x <= radius || x >= w - 1 - radius || y <= radius || y >= h - 1 - radius) continue;
                int xx = 0, yy = 0, xy = 0;
                for (int j = -radius; j <= radius; j += step) {
                    for (int i = -radius; i <= radius; i += step) {
                        int p = x + i + (y + j) * w;
                        int a = (pixels[p + 1] & 255) - (pixels[p - 1] & 255);
                        int b = (pixels[p + w] & 255) - (pixels[p - w] & 255);
                        xx += a * a;
                        yy += b * b;
                        xy += a * b;
                    }
                }
                // Ignore flat cells, corners and edges across the bar direction.
                double trace = xx + yy, diff = xx - yy, cross = 2 * xy;
                if (trace < 24000 || diff * diff + cross * cross < trace * trace * .50) continue;
                if (diff * (dx * dx - dy * dy) + cross * 2 * dx * dy < .52 * trace * scale * scale) continue;
                double weight = Math.min(1, trace / 180000);
                mass += weight;
                sx += weight * u;
                sy += weight * v;
                sxx += weight * u * u;
                sxy += weight * u * v;
                gx += weight * diff / trace;
                gy += weight * cross / trace;
            }
        }
        // Keep the supplied geometry if the evidence is weak or tightly clustered.
        if (mass < 30 || sxx - sx * sx / mass < 4300 * mass) return;
        double slope = (sxy - sx * sy / mass) / (sxx - sx * sx / mass);
        if (Math.abs(slope) > .48) return;
        double theta = Math.atan2(gy, gx) * .5;
        double sin = Math.sin(theta), cos = Math.cos(theta);
        double sign = cos * dx + sin * dy < 0 ? -1 : 1;
        alongX = dx - dy * slope;
        alongY = dy + dx * slope;
        downX = -sin * scale * sign;
        downY = cos * scale * sign;
    }

    private String sample(byte[] y, int w, int h, double cx, double cy, double dx, double dy,
                          double ux, double uy, boolean retry) {
        Arrays.fill(histogram, 0);
        // Use the same fixed-point bilinear sampling as the camera rotation.
        int stepX = (int) Math.round(dx * 65536), stepY = (int) Math.round(dy * 65536);
        for (int j = 0, p = 0; j < HEIGHT; j++) {
            int u = (int) Math.round((cx - WIDTH * .5 * dx + j * ux) * 65536);
            int v = (int) Math.round((cy - WIDTH * .5 * dy + j * uy) * 65536);
            for (int i = 0; i < WIDTH; i++, u += stepX, v += stepY) {
                int value = 255;
                int x = u >> 16, row = v >> 16;
                if (x >= 0 && row >= 0 && x < w - 1 && row < h - 1) {
                    int a = row * w + x, fx = (u >> 8) & 255, fy = (v >> 8) & 255;
                    int top = (y[a] & 255) * (256 - fx) + (y[a + 1] & 255) * fx;
                    int bottom = (y[a + w] & 255) * (256 - fx) + (y[a + w + 1] & 255) * fx;
                    value = (top * (256 - fy) + bottom * fy) >> 16;
                    value = Math.min(254, value);  // reserve 255 for off-camera pixels
                    histogram[value]++;
                }
                raw[p++] = (byte) value;
            }
        }
        int dark = percentile(5), light = percentile(80);
        if (light - dark < 55) return null;
        String code = readLine(dark + (light - dark) * 45 / 100);
        // Reuse the rectified pixels for one lighter pass on a stationary label.
        return code != null || !retry ? code : readLine(dark + (light - dark) * 35 / 100);
    }

    private String readLine(int threshold) {
        for (int i = 0; i < patch.length; i++) {
            int v = raw[i] & 255;
            patch[i] = (byte) (v == 255 ? -1 : v <= threshold ? 1 : 0);
        }

        letters.clear();
        for (int i = 0; i < patch.length; i++) {
            if (patch[i] != 1) continue;
            Glyph g = component(i);
            if (g != null) letters.add(g);
            if (letters.size() > 20) return null;
        }
        letters.sort(Comparator.comparingInt(g -> g.left));
        String code = null;
        for (int i = 0; i + 7 <= letters.size(); i++) {
            Glyph first = letters.get(i);
            if (first.width < first.height * 1.5) continue;
            // Determine the row before picking digits. A call number on the
            // line below can be closer in x than the correct next digit.
            for (int last = i + 6; last < letters.size(); last++) {
                Glyph end = letters.get(last);
                double span = end.x() - first.x();
                if (span < 156 || span > 284) continue;
                double slope = (end.y() - first.y()) / span;
                if (Math.abs(slope) > .28) continue;
                row.clear();
                for (int j = i; j <= last; j++) {
                    Glyph g = letters.get(j);
                    double baseline = first.y() + slope * (g.x() - first.x());
                    if (Math.abs(g.y() - baseline) <= first.height * .24) row.add(g);
                }
                if (row.size() != 7) continue;
                String found = line(row, letters);
                if (found != null) {
                    if (code != null) return null;
                    code = found;
                }
            }
        }
        return code;
    }

    private int percentile(int percent) {
        int n = 0;
        for (int v : histogram) n += v;
        int target = n * percent / 100;
        for (int i = 0; i < histogram.length; i++) if ((target -= histogram[i]) < 0) return i;
        return 255;
    }

    private static final class Glyph {
        final int left, top, width, height;
        Glyph(int l, int t, int w, int h) { left = l; top = t; width = w; height = h; }
        double x() { return left + width * .5; }
        double y() { return top + height * .5; }
    }

    // Reject clipped characters, barcode strokes, and small flecks of ink.
    private Glyph component(int seed) {
        int l = WIDTH, t = HEIGHT, r = 0, b = 0, count = 1;
        boolean clipped = false;
        queue[0] = seed;
        patch[seed] = 2;
        for (int k = 0; k < count; k++) {
            int x = queue[k] % WIDTH, y = queue[k] / WIDTH;
            l = Math.min(l, x); r = Math.max(r, x);
            t = Math.min(t, y); b = Math.max(b, y);
            for (int j = Math.max(0, y - 1); j <= Math.min(HEIGHT - 1, y + 1); j++) {
                for (int i = Math.max(0, x - 1); i <= Math.min(WIDTH - 1, x + 1); i++) {
                    int p = j * WIDTH + i;
                    if (patch[p] < 0) clipped = true;
                    if (patch[p] != 1) continue;
                    patch[p] = 2;
                    queue[count++] = p;
                }
            }
        }
        int w = r - l + 1, h = b - t + 1;
        if (clipped || l < 2 || t < 2 || r >= WIDTH - 2 || b >= HEIGHT - 2 || w < 10 || w > 82
                || h < 14 || h > 51 || count < w * h * .25 || count > w * h * .89) return null;
        return new Glyph(l, t, w, h);
    }

    private String line(ArrayList<Glyph> letters, ArrayList<Glyph> all) {
        Glyph first = letters.get(0), last = letters.get(6);
        double width = last.left + last.width - first.left;
        if (width < 190 || width > 318 || Math.abs((first.left + width / 2) - WIDTH / 2) > 37
                || width < 6.6 * first.height || width > 14 * first.height) return null;
        double slope = (last.y() - first.y()) / (last.x() - first.x());
        if (Math.abs(slope) > .28) return null;
        // Do not read a seven-character substring of a longer identifier.
        for (Glyph g : all) {
            if (!letters.contains(g) && g.height >= first.height * .65
                    && Math.abs(g.y() - first.y() - slope * (g.x() - first.x())) < first.height * .3) return null;
        }
        for (int j = 0; j < 7; j++) {
            Glyph g = letters.get(j);
            if (Math.abs(g.y() - first.y() - slope * (g.x() - first.x())) > first.height * .24
                    || g.height < first.height * .65 || g.height > first.height * 1.35) return null;
            if (j > 0) {
                double gap = g.x() - letters.get(j - 1).x();
                if (gap < .09 * width || gap > (j == 1 ? .25 : .18) * width) return null;
            }
        }
        StringBuilder code = new StringBuilder(7);
        for (int j = 0; j < 7; j++) {
            char symbol = classify(letters.get(j), slope);
            if (symbol == '?' && j > 0) uncertainRow = true;
            if (symbol == '?' || (j == 0) != (symbol == 'W')) return null;
            code.append(symbol);
        }
        return code.toString();
    }

    private int ink(double x, double y) {
        return x >= 0 && y >= 0 && x < WIDTH && y < HEIGHT && patch[(int) y * WIDTH + (int) x] > 0 ? 1 : 0;
    }

    // Check the narrowest stroke in two places where the masks look similar.
    // A 5 opens at lower left, a 6 at upper right, and an 8 closes both loops.
    private int thinnestStroke(Glyph g, boolean upperRight) {
        int minInk = g.width;
        int column = g.left + (upperRight ? g.width / 2 : 0);
        int top = upperRight ? g.height / 4 : g.height / 2;
        int bottom = upperRight ? g.height / 2 : g.height * 3 / 4;
        for (int j = top; j < bottom; j++) {
            int count = 0, start = (g.top + j) * WIDTH + column;
            for (int i = 0; i < g.width / 2; i++) if (patch[start + i] > 0) count++;
            minInk = Math.min(minInk, count);
        }
        return minInk;
    }

    // Require both a good fit and a clear lead over the next digit.
    private char classify(Glyph g, double slope) {
        boolean wide = g.width > g.height * 1.55;
        int cols = wide ? 16 : 10;
        int[] errors = new int[FONT.length()];
        for (int j = 0; j < MASKS.length; j++) {
            double v = ((j + .5) / MASKS.length - .5) * (g.height - .6 * Math.abs(slope) * g.width);
            for (int i = 0; i < cols; i++) {
                double u = ((i + .5) / cols - .5) * (g.width - .5 * Math.abs(slope) * g.height);
                double x = g.x() + u - slope * v, y = g.y() + v + slope * u;
                double sx = .25 * g.width / cols, sy = .25 * g.height / MASKS.length;
                int ink = ink(x - sx, y - sy) + ink(x - sx, y + sy)
                        + ink(x + sx, y - sy) + ink(x + sx, y + sy);
                for (int k = wide ? 0 : 1; k < (wide ? 1 : FONT.length()); k++) {
                    errors[k] += MASKS[j][k].charAt(i) == '#' ? 4 - ink : ink;
                }
            }
        }
        if (wide) return errors[0] <= 49 * 4 ? 'W' : '?';
        int lowerLeft = thinnestStroke(g, false), upperRight = thinnestStroke(g, true);
        if (lowerLeft >= g.width * .18) errors[FONT.indexOf('5')] += 16;
        if (lowerLeft == 0 || upperRight >= g.width * .18) errors[FONT.indexOf('6')] += 16;
        if (upperRight == 0) {
            errors[FONT.indexOf('0')] += 16;
            errors[FONT.indexOf('8')] += 16;
        }
        int best = 1, runnerUp = Integer.MAX_VALUE;
        for (int k = 2; k < errors.length; k++) {
            if (errors[k] < errors[best]) { runnerUp = errors[best]; best = k; }
            else runnerUp = Math.min(runnerUp, errors[k]);
        }
        return errors[best] <= 32 * 4 && runnerUp - errors[best] >= 4 * 4 ? FONT.charAt(best) : '?';
    }
}
