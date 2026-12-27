package app.clouddeck;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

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

    static Net.Account load(Context c) {
        String s = prefs(c).getString(KEY, null);
        if (s == null) return null;
        try {
            String[] p = s.split(":");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.getDecoder().decode(p[0])));
            String[] f = new String(cipher.doFinal(Base64.getDecoder().decode(p[1])), StandardCharsets.UTF_8).split("\n", -1);
            return new Net.Account(f[0], f[1], f[2], f[3]);
        } catch (GeneralSecurityException e) {
            return null; // Schluessel verloren: neu verbinden
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    static void clear(Context c) { prefs(c).edit().remove(KEY).apply(); }
}
