package app.clouddeck;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.io.BufferedInputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.Base64;
import java.util.function.BooleanSupplier;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/** Konto verschluesselt speichern; der Schluessel liegt im Android-Keystore und verlaesst das Geraet nicht. */
final class Store {
    private static final String KEY = "konto";
    private Store() { }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("clouddeck", Context.MODE_PRIVATE); }

    private static SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        SecretKey k = (SecretKey) ks.getKey(KEY, null);
        if (k != null) return k;
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).build());
        return g.generateKey();
    }

    static void save(Context c, Net.Account a) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        byte[] data = cipher.doFinal(String.join("\n", a.appleId, a.mail, a.name, a.password).getBytes(StandardCharsets.UTF_8));
        Base64.Encoder b = Base64.getEncoder();
        prefs(c).edit().putString(KEY, b.encodeToString(cipher.getIV()) + ":" + b.encodeToString(data)).apply();
    }

    static boolean has(Context c) { return prefs(c).contains(KEY); }

    /** null: kein Konto, oder der Keystore gibt den Schluessel gerade nicht her (dann ist has() trotzdem wahr). */
    static Net.Account load(Context c) {
        String s = prefs(c).getString(KEY, null);
        if (s == null) return null;
        for (int n = 0; n < 3; n++) {
            Net.Account a = open(s);
            if (a != null) return a;
            android.os.SystemClock.sleep(100); // nach dem Aufwachen antwortet der Keystore manchmal erst beim zweiten Mal
        }
        return null;
    }

    private static Net.Account open(String s) {
        try {
            String[] p = s.split(":");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.getDecoder().decode(p[0])));
            String[] f = new String(cipher.doFinal(Base64.getDecoder().decode(p[1])), StandardCharsets.UTF_8).split("\n", -1);
            return new Net.Account(f[0], f[1], f[2], f[3]);
        } catch (Exception e) {
            android.util.Log.w("CloudDeck", e);
            return null; // Schluessel verloren: neu verbinden
        }
    }

    static void clear(Context c) { prefs(c).edit().remove(KEY).apply(); }

    // ----- Zuletzt gesehene Listen, damit Ansichten sofort erscheinen -----
    // Der Keystore ist fuer grosse Mengen langsam: Er schuetzt nur den Schluessel jeder Datei, dieser die Daten.
    private static File stand(Context c, String key) {
        if (!key.matches("[a-z-]+")) throw new IllegalArgumentException("Ungültiger Name");
        return new File(new File(c.getNoBackupFilesDir(), "stand"), key);
    }

    static void saveStand(Context c, String key, String text, BooleanSupplier valid) throws Exception {
        File file = stand(c, key), fresh = new File(file.getPath() + ".neu");
        KeyGenerator g = KeyGenerator.getInstance("AES");
        g.init(256);
        SecretKey own = g.generateKey();
        Cipher outer = Cipher.getInstance("AES/GCM/NoPadding"), inner = Cipher.getInstance("AES/GCM/NoPadding");
        outer.init(Cipher.ENCRYPT_MODE, key());
        inner.init(Cipher.ENCRYPT_MODE, own);
        byte[] wrapped = outer.doFinal(own.getEncoded()), data = inner.doFinal(text.getBytes(StandardCharsets.UTF_8));
        synchronized (Store.class) {
            if (!valid.getAsBoolean()) return; // Konto inzwischen getrennt
            file.getParentFile().mkdirs();
            try (DataOutputStream o = new DataOutputStream(new FileOutputStream(fresh))) {
                for (byte[] b : new byte[][]{outer.getIV(), wrapped, inner.getIV(), data}) { o.writeInt(b.length); o.write(b); }
            }
            java.nio.file.Files.move(fresh.toPath(), file.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        }
    }

    static String loadStand(Context c, String key) throws Exception {
        File file = stand(c, key);
        byte[][] part = new byte[4][];
        synchronized (Store.class) {
            if (!file.exists()) return null;
            try (DataInputStream i = new DataInputStream(new BufferedInputStream(new FileInputStream(file)))) {
                for (int n = 0; n < 4; n++) {
                    int size = i.readInt();
                    if (size < 0 || size > file.length()) throw new java.io.EOFException();
                    part[n] = new byte[size];
                    i.readFully(part[n]);
                }
            } catch (java.io.IOException e) {
                file.delete(); // beschaedigt: neu laden
                return null;
            }
        }
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, part[0]));
            SecretKey own = new SecretKeySpec(cipher.doFinal(part[1]), "AES");
            cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, own, new GCMParameterSpec(128, part[2]));
            return new String(cipher.doFinal(part[3]), StandardCharsets.UTF_8);
        } catch (GeneralSecurityException e) {
            return null; // Schluessel verloren: neu laden
        }
    }

    /** Unverschluesselter Stand aus Version 1.6; vor dem Start der WebView entfernen. */
    static void dropOldStand(Context c) {
        File old = new File(c.getDataDir(), "app_webview/Default/IndexedDB/https_clouddeck.example_0.indexeddb.leveldb");
        File[] all = old.listFiles();
        if (all == null) return;
        for (File f : all) f.delete();
        old.delete();
    }

    static synchronized void clearStand(Context c) {
        File[] all = new File(c.getNoBackupFilesDir(), "stand").listFiles();
        if (all != null) for (File f : all) f.delete();
    }
}
