package studio.agent.mobile;

import android.annotation.SuppressLint;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.print.PdfPrint;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.ConsoleMessage;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.file.Files;
import java.util.concurrent.CompletableFuture;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

/** Pages cachées : documents en PDF, dessins en PNG, contrôle d'un site. Tout se passe sur le téléphone. */
final class Pages {
    private final Engine e;
    Pages(Engine e) { this.e = e; }

    /** Une page de `w` × `h` points web, vidée après usage. */
    @SuppressLint("SetJavaScriptEnabled")
    private final class Page {
        final WebView v; final float d; final JSONArray errors = new JSONArray(); final CompletableFuture<?> end; boolean loaded; Runnable then;
        Page(int w, int h, boolean net, CompletableFuture<?> end) {
            this.end = end; MainActivity a = e.activity; v = new WebView(a != null ? a : e.c); d = e.c.getResources().getDisplayMetrics().density; WebSettings s = v.getSettings();
            s.setJavaScriptEnabled(true); s.setAllowFileAccess(false); s.setAllowContentAccess(false); s.setBlockNetworkLoads(!net); s.setUseWideViewPort(false); s.setTextZoom(100); s.setDomStorageEnabled(net); s.setMediaPlaybackRequiresUserGesture(true);
            v.setBackgroundColor(Color.WHITE);
            v.setWebChromeClient(new WebChromeClient() { @Override public boolean onConsoleMessage(ConsoleMessage m) { if (m.messageLevel() == ConsoleMessage.MessageLevel.ERROR) errors.put(m.message()); return true; } });
            v.setWebViewClient(new WebViewClient() {
                @Override public void onPageFinished(WebView x, String u) { if (loaded) return; loaded = true; if (then != null) then.run(); }
                @Override public void onReceivedError(WebView x, WebResourceRequest q, WebResourceError r) { if (net) errors.put("Échec : " + q.getUrl()); }
                @Override public void onReceivedHttpError(WebView x, WebResourceRequest q, WebResourceResponse r) { if (net && !String.valueOf(q.getUrl()).endsWith("/favicon.ico")) errors.put("Échec " + r.getStatusCode() + " : " + q.getUrl()); }
                @Override public boolean onRenderProcessGone(WebView x, RenderProcessGoneDetail g) { end.completeExceptionally(new Engine.Oops("La page a été fermée par Android, faute de mémoire.")); return true; }
            });
            int pw = Math.round(w * d), ph = Math.round(h * d);
            // Derrière l'interface : Android ne dessine que ce qui est rattaché à l'écran.
            if (a != null) ((ViewGroup) a.findViewById(android.R.id.content)).addView(v, 0, new ViewGroup.LayoutParams(pw, ph));
            v.measure(View.MeasureSpec.makeMeasureSpec(pw, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(ph, View.MeasureSpec.EXACTLY)); v.layout(0, 0, pw, ph);
            end.whenComplete((r, x) -> e.ui.post(() -> { if (v.getParent() != null) ((ViewGroup) v.getParent()).removeView(v); v.destroy(); }));
        }
        /** Attend le résultat d'une promesse JavaScript, rendu en texte. */
        void js(String promise, java.util.function.Consumer<String> ok) {
            v.evaluateJavascript("window.__r=undefined;(async()=>(" + promise + "))().then(x=>{window.__r=[String(x)]},x=>{window.__r=[null,String(x)]});0", z -> poll(ok, 0));
        }
        private void poll(java.util.function.Consumer<String> ok, int n) {
            if (end.isDone()) return; if (n > 600) { end.completeExceptionally(new Engine.Oops("La page ne répond pas.")); return; }
            v.evaluateJavascript("window.__r?JSON.stringify(window.__r):''", z -> { try { String t = String.valueOf(new JSONTokener(z).nextValue()); if (t.isEmpty()) { e.ui.postDelayed(() -> poll(ok, n + 1), 50); return; } JSONArray r = new JSONArray(t); if (r.length() > 1) throw new Engine.Oops("Page : " + r.optString(1)); ok.accept(r.getString(0)); } catch (Exception x) { end.completeExceptionally(x); } });
        }
        void html(String t) { v.loadDataWithBaseURL("about:blank", t, "text/html", "utf-8", null); }
    }

    CompletableFuture<String> pdf(File html, File out, String overflow) throws Exception {
        CompletableFuture<String> r = new CompletableFuture<>(); String t = new String(Files.readAllBytes(html.toPath()), "UTF-8");
        e.ui.post(() -> { try {
            Page p = new Page(658, 1000, false, r);
            p.then = () -> p.js("document.fonts.ready.then(()=>JSON.stringify(" + overflow.trim().replaceAll(";$", "") + "))", o -> PdfPrint.write(p.v.createPrintDocumentAdapter("document"), out, x -> { if (x == null) r.complete(o); else r.completeExceptionally(new Engine.Oops("PDF impossible : " + x)); }));
            p.html(t);
        } catch (Throwable x) { r.completeExceptionally(x); } });
        return r;
    }
    CompletableFuture<String> png(String svg, int w, int h) {
        CompletableFuture<String> r = new CompletableFuture<>();
        e.ui.post(() -> { try {
            Page p = new Page(64, 64, false, r); String s = svg.contains("xmlns=\"http://www.w3.org/2000/svg\"") ? svg : svg.replaceFirst("<svg", "<svg xmlns=\"http://www.w3.org/2000/svg\"");
            p.then = () -> p.js("(async()=>{const s=new DOMParser().parseFromString(" + JSONObject.quote(s) + ",'image/svg+xml').documentElement;s.setAttribute('width'," + w + ");s.setAttribute('height'," + h + ");const i=new Image();i.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(s));await i.decode();const c=document.createElement('canvas');c.width=" + w + ";c.height=" + h + ";const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0," + w + "," + h + ");g.drawImage(i,0,0," + w + "," + h + ");return c.toDataURL('image/png').split(',')[1]})()", r::complete);
            p.html("<!doctype html><body></body>");
        } catch (Throwable x) { r.completeExceptionally(x); } });
        return r;
    }
    CompletableFuture<JSONObject> inspect(String url, int w, int h, File out) {
        CompletableFuture<JSONObject> r = new CompletableFuture<>();
        e.ui.post(() -> { try {
            Page p = new Page(w, h, true, r); Runnable look = () -> p.js("JSON.stringify({title:document.title,text:(document.body?document.body.innerText:'').slice(0,6000),overflowX:document.documentElement.scrollWidth>document.documentElement.clientWidth+1})", t -> { try {
                JSONObject o = new JSONObject(t).put("errors", p.errors);
                try { Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888); Canvas k = new Canvas(b); k.drawColor(Color.WHITE); k.scale(1 / p.d, 1 / p.d); p.v.draw(k); try (FileOutputStream f = new FileOutputStream(out)) { b.compress(Bitmap.CompressFormat.JPEG, 72, f); } b.recycle(); } catch (Exception x) { out.delete(); }
                r.complete(o);
            } catch (Exception x) { r.completeExceptionally(x); } });
            boolean[] done = { false }; p.then = () -> { if (!done[0]) { done[0] = true; e.ui.postDelayed(look, 900); } }; e.ui.postDelayed(p.then, 20_000); p.v.loadUrl(url);
        } catch (Throwable x) { r.completeExceptionally(x); } });
        return r;
    }
}
