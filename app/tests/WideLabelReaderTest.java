package kr.shelfcheck.example;

import java.util.Arrays;
import java.util.Objects;

// Pure JVM regression test. No camera, private catalog or real labels required.
// javac -d build/test android/WideLabelReader.java tests/WideLabelReaderTest.java
// java -cp build/test kr.shelfcheck.example.WideLabelReaderTest
public final class WideLabelReaderTest {
    private static final WideLabelReader reader = new WideLabelReader();
    private static final int WIDTH = 480, HEIGHT = 280;
    private static final String[] TYPE = {
        "###....##....### ..######.. #########. ..######..",
        "###...####...### .########. #########. .########.",
        ".##...####..###. ###....### ###....... ###....###",
        ".##...####..###. ###....### ###....... ###.......",
        ".###.##..##.##.. ###....### ########.. ########..",
        "..##.##..##.##.. ###....### #########. #########.",
        "..#####..#####.. ###....### .......### ###....###",
        "..#####..#####.. ###....### .......### ###....###",
        "...####..####... ###....### ###....### ###....###",
        "...###....###... ###....### ###....### ###....###",
        "...###....###... .########. .########. .########.",
        "...###....###... ..######.. ..######.. ..######.."
    };

    private static void print(byte[] y, String text, int left, int top) {
        for (char ch : text.toCharArray()) {
            for (int j = 0; j < TYPE.length; j++) {
                String row = TYPE[j].split(" ")["W056".indexOf(ch)];
                for (int i = 0; i < row.length(); i++) {
                    if (row.charAt(i) != '#') continue;
                    for (int k = 0; k < 2; k++) {
                        int at = (top + j * 2 + k) * WIDTH + left + i * 3;
                        Arrays.fill(y, at, at + 3, (byte) 30);
                    }
                }
            }
            left += ch == 'W' ? 54 : 35;
        }
    }

    private static void check(String expected, byte[] image, int height, int rotation, boolean reverse) {
        for (boolean retry : new boolean[]{false, true}) {
            String actual = reader.read(image, WIDTH, height, rotation,
                    reverse ? 440 : 40, 100, reverse ? 40 : 440, 100, retry);
            if (!Objects.equals(expected, actual)) throw new AssertionError(expected + " != " + actual);
        }
    }

    private static void checkFollowUp() {
        Object view = new Object();
        WideLabelReader.FollowUp f = new WideLabelReader.FollowUp();
        if (f.next(view, 0, 100, "W065506", 100, 90, 350)
                || !f.next(view, 0, 200, "W065506", 115, 115, 360)
                || f.next(view, 0, 300, "W065505", 115, 115, 360)
                || f.next(view, 0, 350, "W065505", 355, 115, 360)
                || f.next(view, 0, 400, "W065505", 355, 115, 180)
                || f.next(view, 0, 900, "W065505", 355, 115, 180)
                || f.next(view, 27, 970, "W065505", 355, 115, 180)
                || f.next(new Object(), 27, 1050, "W065505", 355, 115, 180)) {
            throw new AssertionError("Unexpected follow-up across labels, positions or views");
        }
        f.next(view, 0, 1100, "W065505", 355, 115, 180);
        f.reset();
        if (f.next(view, 0, 1150, "W065505", 355, 115, 180)) throw new AssertionError("Stale retry");
    }

    private static void checkTilt(byte[] image, double slope) {
        byte[] tilted = new byte[image.length];
        Arrays.fill(tilted, (byte) 220);
        for (int x = 0; x < WIDTH; x++) {
            int shift = (int) Math.round((x - WIDTH / 2) * slope);
            for (int y = 0; y < HEIGHT; y++) {
                if (y + shift >= 0 && y + shift < HEIGHT) {
                    tilted[(y + shift) * WIDTH + x] = image[y * WIDTH + x];
                }
            }
        }
        // Decoder reports a level scan line even when the label is tilted.
        check("W065506", tilted, HEIGHT, 0, false);
        check("W065506", tilted, HEIGHT, 0, true);
        for (int angle : new int[]{90, 270}) {
            byte[] raw = new byte[tilted.length];
            for (int y = 0; y < HEIGHT; y++) {
                for (int x = 0; x < WIDTH; x++) {
                    int index = angle == 90 ? (WIDTH - x - 1) * HEIGHT + y : x * HEIGHT + HEIGHT - y - 1;
                    raw[index] = tilted[y * WIDTH + x];
                }
            }
            String code = reader.read(raw, HEIGHT, WIDTH, angle, 40, 100, 440, 100);
            if (!"W065506".equals(code)) throw new AssertionError("Rotation " + angle + " at " + slope);
        }
    }

    public static void main(String[] args) {
        checkFollowUp();
        byte[] y = new byte[WIDTH * HEIGHT];
        Arrays.fill(y, (byte) 220);
        check(null, y, HEIGHT, 0, false);
        for (int x = 40; x < 440; x += 10) {
            for (int j = 54; j < 146; j++) Arrays.fill(y, j * WIDTH + x, j * WIDTH + x + 4, (byte) 25);
        }
        check(null, y, HEIGHT, 0, false); // bars alone
        print(y, "05", 92, 201); // unrelated call number
        print(y, "W06550", 110, 157);
        check(null, y, HEIGHT, 0, false);
        print(y, "6", 339, 157);
        check("W065506", y, HEIGHT, 0, false);
        check("W065506", y, HEIGHT, 0, true);
        check(null, y, 176, 0, false); // bottom cut off
        print(y, "06550", 176, 201); // second row overlaps the last digits in x
        check("W065506", y, HEIGHT, 0, false);
        checkTilt(y, .18);
        checkTilt(y, -.22);
        if (reader.read(y, WIDTH, HEIGHT, 0, 180, 100, 300, 100, true) != null)
            throw new AssertionError("Too small");
        byte[] rotated = new byte[y.length];
        for (int i = 0; i < y.length; i++) rotated[y.length - 1 - i] = y[i];
        check("W065506", rotated, HEIGHT, 180, false);
        print(y, "0", 374, 157);
        check(null, y, HEIGHT, 0, false); // longer code
        System.out.println("Wide W label checks passed");
    }
}
