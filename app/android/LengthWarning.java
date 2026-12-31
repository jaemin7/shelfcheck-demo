package kr.shelfcheck.example;

import java.util.regex.Pattern;

// Worker-only advisory state. No candidate goes into the list of accepted codes.
final class LengthWarning {
    static final String BLOCKED = ""; // ambiguous or valid read, distinct from an empty frame
    private static final Pattern WRONG = Pattern.compile("[EWMNwe] ?(?:[0-9]{5}|[0-9]{7})");
    private Object area;
    private String previous;
    private int hits, gaps;
    private long first;

    static boolean matches(String value) {
        return value.length() >= 6 && value.length() <= 9 && WRONG.matcher(value).matches();
    }

    void reset() {
        area = null;
        previous = null;
        hits = gaps = 0;
    }

    boolean observe(Object current, long now, String sample) {
        // Every pause, restart or crop change replaces the visible area object.
        if (current != area || now - first > 1500 || BLOCKED.equals(sample)) reset();
        if (BLOCKED.equals(sample)) return false;
        if (sample == null) {
            if (++gaps > 2) reset();
            return false;
        }
        if (!sample.equals(previous)) {
            area = current;
            previous = sample;
            first = now;
            hits = 0;
        }
        gaps = 0;
        return ++hits >= 3;
    }
}
