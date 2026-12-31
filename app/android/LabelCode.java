package kr.shelfcheck.example;

import java.util.regex.Pattern;

// Canonicalize only the two lowercase prefixes seen on labels. Keep the space
// until the caller has checked the distance between the two printed elements.
final class LabelCode {
    private static final Pattern PRINT = Pattern.compile("[EWMNwe] ?[0-9]{6}");

    static String prefix(String value) {
        if (value.startsWith("w")) return "W" + value.substring(1);
        if (value.startsWith("e")) return "E" + value.substring(1);
        return value;
    }

    static String printed(String value) {
        if (value == null || value.length() < 7 || value.length() > 8 || !PRINT.matcher(value).matches())
            return null;
        return prefix(value);
    }

    static String barcode(String raw) {
        return raw != null && raw.length() == 7 ? printed(raw) : null;
    }
}
