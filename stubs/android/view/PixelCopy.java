package android.view;
/** Compile-only stand-in: Ubuntu's android.jar is API 23 and PixelCopy arrived later. Never packed into the APK. */
public final class PixelCopy {
    public static final int SUCCESS = 0;
    public interface OnPixelCopyFinishedListener { void onPixelCopyFinished(int copyResult); }
    public static void request(Window w, android.graphics.Rect r, android.graphics.Bitmap b, OnPixelCopyFinishedListener l, android.os.Handler h) { throw new RuntimeException("stub"); }
}
