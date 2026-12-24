package studio.agent.mobile;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.util.Log;
import android.webkit.MimeTypeMap;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;
import org.json.JSONObject;

/** Le noyau (Node) et les services d'Android qu'il demande. Un seul par application, même si l'écran est recréé. */
final class Engine {
    static { System.loadLibrary("node"); System.loadLibrary("moteur"); }
    static native int node(String[] args, String home, String tmp);
    private static Engine it;
    static synchronized Engine get(Context c) { if (it == null) { it = new Engine(c.getApplicationContext()); it.start(); } return it; }

    final Context c;
    final String token;
    final CompletableFuture<Integer> port = new CompletableFuture<>();
    final Handler ui = new Handler(Looper.getMainLooper());
    volatile MainActivity activity;
    private final ExecutorService pool = Executors.newCachedThreadPool(), mail = Executors.newSingleThreadExecutor();
    private volatile OutputStream out;
    private final Pages pages;

    private Engine(Context c) { this.c = c; byte[] b = new byte[32]; new SecureRandom().nextBytes(b); token = hex(b); pages = new Pages(this); }
    private static String hex(byte[] b) { StringBuilder s = new StringBuilder(); for (byte x : b) s.append(String.format("%02x", x)); return s.toString(); }

    private void start() {
        pool.execute(() -> {
            try {
                File dir = c.getFilesDir(), cache = c.getCacheDir(), core = new File(dir, "noyau/main.cjs"); core.getParentFile().mkdirs();
                File[] old = cache.listFiles((d, n) -> n.startsWith("t") && n.contains(".")); if (old != null) for (File f : old) f.delete();
                try (InputStream i = c.getAssets().open("noyau/main.cjs"); OutputStream o = new FileOutputStream(core)) { copy(i, o); }
                ServerSocket s = new ServerSocket(0, 4, InetAddress.getByName("127.0.0.1"));
                Thread t = new Thread(null, () -> { int r = node(new String[] { "node", core.getPath(), String.valueOf(s.getLocalPort()), token }, dir.getPath(), cache.getPath()); port.completeExceptionally(new Exception("arrêt " + r)); }, "noyau", 8 << 20); t.start();
                // Seul le noyau connaît le jeton : toute autre connexion est fermée.
                while (true) {
                    Socket k = s.accept(); k.setSoTimeout(5000); BufferedReader r = new BufferedReader(new InputStreamReader(k.getInputStream(), StandardCharsets.UTF_8)); JSONObject h;
                    try { h = new JSONObject(r.readLine()); } catch (Exception e) { k.close(); continue; }
                    if (!MessageDigest.isEqual(token.getBytes(), h.optString("token").getBytes())) { k.close(); continue; }
                    k.setSoTimeout(0); s.close(); out = k.getOutputStream();
                    JSONArray w = new JSONArray(); for (String n : new String[] { "libwhisper-rapide.so", "libwhisper.so" }) { File v = new File(c.getApplicationInfo().nativeLibraryDir, n); if (v.exists()) w.put(v.getPath()); }
                    String key = null; try { key = key(new File(dir, "cle.bin")); } catch (Exception e) { Log.e("AgentMKDD", "Coffre indisponible", e); }
                    write(new JSONObject().put("hello", new JSONObject().put("key", key == null ? JSONObject.NULL : key).put("data", dir + "/donnees").put("documents", dir + "/documents").put("cache", cache.getPath()).put("version", c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName).put("whisper", w)));
                    port.complete(h.getInt("port"));
                    for (String l; (l = r.readLine()) != null; ) { JSONObject m = new JSONObject(l); pool.execute(() -> answer(m)); }
                    return;
                }
            } catch (Throwable e) { Log.e("AgentMKDD", "Démarrage", e); port.completeExceptionally(e); }
        });
    }
    private void write(JSONObject o) { mail.execute(() -> { try { OutputStream s = out; if (s == null) return; s.write((o + "\n").getBytes(StandardCharsets.UTF_8)); s.flush(); } catch (Exception e) { Log.w("AgentMKDD", "Liaison", e); } }); }
    void tell(String event, Object v) { try { write(new JSONObject().put("on", event).put("v", v)); } catch (Exception e) { /* impossible */ } }
    private void answer(JSONObject m) {
        JSONObject r = new JSONObject();
        try { r.put("id", m.getInt("id")); Object v = run(m.getString("m"), m.getJSONObject("a")); r.put("v", v == null ? JSONObject.NULL : v); }
        catch (Throwable e) { Throwable x = e.getCause() != null && e instanceof java.util.concurrent.ExecutionException ? e.getCause() : e; Log.w("AgentMKDD", m.optString("m"), x); try { r.put("e", x instanceof Oops ? x.getMessage() : "Android a refusé cette action (" + x.getClass().getSimpleName() + ")."); } catch (Exception z) { /* impossible */ } }
        write(r);
    }
    static final class Oops extends Exception { Oops(String m) { super(m); } }

    private Object run(String m, JSONObject a) throws Exception {
        switch (m) {
            case "pdf": return pages.pdf(new File(a.getString("html")), new File(a.getString("out")), a.getString("js")).get(90, TimeUnit.SECONDS);
            case "png": return pages.png(a.getString("svg"), a.getInt("w"), a.getInt("h")).get(40, TimeUnit.SECONDS);
            case "inspect": return pages.inspect(a.getString("url"), a.getInt("w"), a.getInt("h"), new File(a.getString("out"))).get(45, TimeUnit.SECONDS);
            case "open": case "share": { send(new File(a.getString("path")), m.equals("share")); return null; }
            case "web": { Uri u = Uri.parse(a.getString("url")); if (!"https".equals(u.getScheme()) && !"http".equals(u.getScheme())) throw new Oops("Adresse refusée."); go(new Intent(Intent.ACTION_VIEW, u)); return null; }
            case "pick": { Uri u = choose(x -> x.open.launch(new String[] { a.optString("mime", "*/*") })); JSONArray l = new JSONArray(); if (u != null) { File f = new File(c.getCacheDir(), "t" + System.nanoTime() + ".choisi"); try (InputStream i = c.getContentResolver().openInputStream(u); OutputStream o = new FileOutputStream(f)) { copy(i, o); } l.put(f.getPath()); } return l; }
            case "save": { Uri u = choose(x -> x.save.launch(a.optString("name"))); if (u == null) return false; try (InputStream i = new FileInputStream(a.getString("path")); OutputStream o = c.getContentResolver().openOutputStream(u, "w")) { copy(i, o); } return true; }
            case "media": return c.checkSelfPermission(a.getString("kind").equals("camera") ? Manifest.permission.CAMERA : Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED ? "granted" : "";
            case "settings": go(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", c.getPackageName(), null))); return null;
            case "notify": Notices.show(c, a.getInt("id"), a.getString("title"), a.getString("body")); return null;
            case "unnotify": Notices.hide(c, a.getInt("id")); return null;
            case "busy": { Intent i = new Intent(c, WorkService.class); if (!a.getBoolean("on")) { c.stopService(i); return null; } MainActivity x = activity; if (x != null) ui.post(x::askNotices); try { ContextCompat.startForegroundService(c, i); } catch (RuntimeException e) { Log.w("AgentMKDD", "Travail en arrière-plan refusé", e); } return null; }
            case "theme": { MainActivity x = activity; int bg = Color.parseColor(a.getString("bg")); boolean dark = a.getBoolean("dark"); if (x != null) ui.post(() -> { x.getWindow().getDecorView().setBackgroundColor(bg); ((android.view.View) x.getBridge().getWebView().getParent()).setBackgroundColor(bg); WindowInsetsControllerCompat w = WindowCompat.getInsetsController(x.getWindow(), x.getWindow().getDecorView()); w.setAppearanceLightStatusBars(!dark); w.setAppearanceLightNavigationBars(!dark); }); return null; }
            default: throw new Oops("Action inconnue.");
        }
    }
    static void copy(InputStream i, OutputStream o) throws Exception { byte[] b = new byte[65536]; for (int n; (n = i.read(b)) > 0; ) o.write(b, 0, n); }
    private void go(Intent i) throws Oops { try { c.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (ActivityNotFoundException e) { throw new Oops("Aucune application de ce téléphone ne peut l’ouvrir."); } }
    private void send(File f, boolean share) throws Exception {
        if (!f.isFile()) throw new Oops("Android ne permet pas d’ouvrir un dossier de l’application."); String n = f.getName(), t = MimeTypeMap.getSingleton().getMimeTypeFromExtension(n.substring(n.lastIndexOf('.') + 1).toLowerCase()); if (t == null) t = "application/octet-stream";
        Uri u = FileProvider.getUriForFile(c, c.getPackageName() + ".fichiers", f); Intent i = share ? new Intent(Intent.ACTION_SEND).setType(t).putExtra(Intent.EXTRA_STREAM, u) : new Intent(Intent.ACTION_VIEW).setDataAndType(u, t);
        i.setClipData(android.content.ClipData.newRawUri(n, u)); i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION); go(share ? Intent.createChooser(i, "Partager « " + n + " »").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION) : i);
    }
    private Uri choose(Consumer<MainActivity> f) throws Exception { MainActivity x = activity; if (x == null) throw new Oops("Ouvrez d’abord l’application."); CompletableFuture<Uri> r = new CompletableFuture<>(); ui.post(() -> { if (x.chosen != null) x.chosen.accept(null); x.chosen = r::complete; try { f.accept(x); } catch (RuntimeException e) { x.chosen = null; r.completeExceptionally(new Oops("Aucune application de fichiers sur ce téléphone.")); } }); return r.get(15, TimeUnit.MINUTES); }

    /** Clé de chiffrement des clés API : tirée au hasard, elle-même chiffrée par le coffre matériel d'Android, d'où elle ne peut pas sortir. */
    private static String key(File f) throws Exception {
        KeyStore s = KeyStore.getInstance("AndroidKeyStore"); s.load(null); Exception last = null;
        for (int n = 0; n < 3; n++) try {
            SecretKey k = (SecretKey) s.getKey("agent-mkdd", null);
            if (k == null) { KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore"); g.init(new KeyGenParameterSpec.Builder("agent-mkdd", KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build()); k = g.generateKey(); if (f.exists()) Files.move(f.toPath(), new File(f.getPath() + ".ancien").toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING); }
            Cipher x = Cipher.getInstance("AES/GCM/NoPadding");
            if (f.exists()) { byte[] b = Files.readAllBytes(f.toPath()); x.init(Cipher.DECRYPT_MODE, k, new GCMParameterSpec(128, b, 0, 12)); return Base64.encodeToString(x.doFinal(b, 12, b.length - 12), Base64.NO_WRAP); }
            byte[] v = new byte[32]; new SecureRandom().nextBytes(v); x.init(Cipher.ENCRYPT_MODE, k); byte[] e = x.doFinal(v); File t = new File(f.getPath() + ".tmp"); try (FileOutputStream o = new FileOutputStream(t)) { o.write(x.getIV()); o.write(e); o.getFD().sync(); } if (!t.renameTo(f)) throw new Exception("écriture impossible"); return Base64.encodeToString(v, Base64.NO_WRAP);
        } catch (Exception e) { last = e; Thread.sleep(400); }
        throw last;
    }
}
