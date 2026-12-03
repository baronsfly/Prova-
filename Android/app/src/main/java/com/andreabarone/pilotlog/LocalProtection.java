package com.andreabarone.pilotlog;

import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.security.KeyStore;
import java.security.KeyStoreException;
import java.security.SecureRandom;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name="NexaLocalProtection")
public class LocalProtection extends Plugin {
    private static final String ALIAS="nexa.universal.local.v1";

    @PluginMethod
    public synchronized void localDataKey(PluginCall call) {
        try {
            KeyStore store=KeyStore.getInstance("AndroidKeyStore");
            store.load(null);
            SharedPreferences prefs=getContext().getSharedPreferences(ALIAS,0);
            String encrypted=prefs.getString("wrapped",null);
            if (!store.containsAlias(ALIAS)) {
                if (encrypted!=null || !Boolean.TRUE.equals(call.getBoolean("create"))) throw new KeyStoreException();
                KeyGenerator generator=KeyGenerator.getInstance("AES","AndroidKeyStore");
                generator.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256).build());
                generator.generateKey();
            }
            SecretKey wrapper=(SecretKey)store.getKey(ALIAS,null);
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            byte[] data;
            if (encrypted==null) {
                if (!Boolean.TRUE.equals(call.getBoolean("create"))) throw new KeyStoreException();
                data=new byte[32]; new SecureRandom().nextBytes(data);
                cipher.init(Cipher.ENCRYPT_MODE,wrapper);
                boolean saved=prefs.edit().putString("wrapped",Base64.encodeToString(cipher.doFinal(data),Base64.NO_WRAP))
                    .putString("iv",Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)).commit();
                if (!saved) throw new KeyStoreException();
            } else {
                cipher.init(Cipher.DECRYPT_MODE,wrapper,new GCMParameterSpec(128,Base64.decode(prefs.getString("iv",""),Base64.DEFAULT)));
                data=cipher.doFinal(Base64.decode(encrypted,Base64.DEFAULT));
            }
            JSObject result=new JSObject();
            result.put("key",Base64.encodeToString(data,Base64.NO_WRAP));
            java.util.Arrays.fill(data,(byte)0);
            call.resolve(result);
        } catch(Exception error) {call.reject("Device key unavailable.",error);}
    }
}
