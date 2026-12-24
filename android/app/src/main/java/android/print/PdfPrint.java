package android.print;

import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import java.io.File;

/** Écrit une page web en PDF, sans la boîte d'impression. Ce paquet donne accès aux réponses de l'adaptateur d'Android. */
public final class PdfPrint {
    public interface Done { void end(String error); }

    public static void write(PrintDocumentAdapter a, File out, Done done) {
        PrintAttributes at = new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).setResolution(new PrintAttributes.Resolution("pdf", "pdf", 300, 300)).setMinMargins(PrintAttributes.Margins.NO_MARGINS).setColorMode(PrintAttributes.COLOR_MODE_COLOR).build();
        a.onStart();
        a.onLayout(null, at, new CancellationSignal(), new PrintDocumentAdapter.LayoutResultCallback() {
            @Override public void onLayoutFailed(CharSequence e) { done.end(e == null ? "mise en page impossible" : e.toString()); }
            @Override public void onLayoutFinished(PrintDocumentInfo i, boolean changed) {
                try {
                    ParcelFileDescriptor f = ParcelFileDescriptor.open(out, ParcelFileDescriptor.MODE_READ_WRITE | ParcelFileDescriptor.MODE_CREATE | ParcelFileDescriptor.MODE_TRUNCATE);
                    a.onWrite(new PageRange[] { PageRange.ALL_PAGES }, f, new CancellationSignal(), new PrintDocumentAdapter.WriteResultCallback() {
                        private void end(String e) { try { f.close(); } catch (Exception x) { /* déjà fermé */ } a.onFinish(); done.end(e); }
                        @Override public void onWriteFinished(PageRange[] p) { end(p == null || p.length == 0 ? "aucune page" : null); }
                        @Override public void onWriteFailed(CharSequence e) { end(e == null ? "écriture impossible" : e.toString()); }
                        @Override public void onWriteCancelled() { end("annulé"); }
                    });
                } catch (Exception e) { done.end(e.getMessage()); }
            }
        }, null);
    }
}
