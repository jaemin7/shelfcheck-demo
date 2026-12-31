package kr.shelfcheck.example;

public final class LengthWarningTest {
    private static void expect(boolean ok) {
        if (!ok) throw new AssertionError();
    }

    public static void main(String[] args) {
        for (String prefix : new String[]{"W", "E", "N", "M", "w", "e"}) {
            String normal = prefix.toUpperCase(java.util.Locale.ROOT);
            expect((normal + "000001").equals(LabelCode.printed(prefix + "000001")));
            expect((normal + " 000001").equals(LabelCode.printed(prefix + " 000001")));
            expect((normal + "000001").equals(LabelCode.barcode(prefix + "000001")));
            expect(LabelCode.barcode(prefix + " 000001") == null);
        }
        expect(LabelCode.barcode(null) == null);
        expect(!LabelCode.printed("w000001").equals(LabelCode.barcode("W000002")));
        expect(!LabelCode.printed("e000001").equals(LabelCode.barcode("W000001")));
        for (String s : new String[]{"w00001", "e0000001", "n000001", "m000001", "A000001", "000001",
                "e  000001", "we000001", "e00O001", " e000001", "w000001.", "xxw000001"}) {
            expect(LabelCode.printed(s) == null);
            expect(LabelCode.barcode(s) == null);
        }
        expect(LabelCode.prefix("w00001").equals("W00001"));
        for (String s : new String[]{"E00001", "W 00002", "M0000003", "N 0000004", "w00001", "e 0000001"})
            expect(LengthWarning.matches(s));
        for (String s : new String[]{"E000001", "W 000002", "X00001", "M0000", "N00000000", "W0O001", "E00001."})
            expect(!LengthWarning.matches(s));
        LengthWarning warning = new LengthWarning();
        Object view = new Object();
        String a = "E00001", b = "W0000002";
        expect(!warning.observe(view, 0, a));
        expect(!warning.observe(view, 100, null));
        expect(!warning.observe(view, 200, a));
        expect(!warning.observe(view, 300, null));
        expect(!warning.observe(view, 400, null));
        expect(warning.observe(view, 500, a));
        expect(!warning.observe(view, 600, b));
        expect(!warning.observe(view, 700, b));
        expect(!warning.observe(view, 800, LengthWarning.BLOCKED));
        expect(!warning.observe(view, 900, b));
        expect(!warning.observe(view, 1000, b));
        view = new Object();
        expect(!warning.observe(view, 1100, b));
        expect(!warning.observe(view, 1200, b));
        expect(!warning.observe(view, 2700, b));
        expect(!warning.observe(view, 2800, b));
        for (int i = 0; i < 3; i++) expect(!warning.observe(view, 2900 + i * 100, null));
        expect(!warning.observe(view, 3200, b));
        expect(!warning.observe(view, 3300, b));
        expect(warning.observe(view, 3400, b));
        warning.reset();
        expect(!warning.observe(view, 3500, b));
        System.out.println("Length warning checks passed");
    }
}
