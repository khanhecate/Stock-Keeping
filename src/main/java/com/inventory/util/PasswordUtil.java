package com.inventory.util;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

/**
 * Hash password PBKDF2-HMAC-SHA256, format sama dengan versi Web:
 * {@code pbkdf2$iterasi$salt(base64)$hash(base64)}.
 * Password lama yang masih polos tetap bisa diverifikasi, lalu di-hash ulang saat login.
 */
public final class PasswordUtil {

    private static final String PREFIX = "pbkdf2$";
    private static final int ITERATIONS = 210_000;
    private static final int KEY_BYTES = 32;

    private PasswordUtil() { }

    public static boolean isHashed(String stored) {
        return stored != null && stored.startsWith(PREFIX);
    }

    public static String hash(String plain) {
        try {
            byte[] salt = new byte[16];
            new SecureRandom().nextBytes(salt);
            byte[] key = derive(plain, salt, ITERATIONS, KEY_BYTES);
            return PREFIX.substring(0, PREFIX.length() - 1) + "$" + ITERATIONS + "$"
                    + Base64.getEncoder().encodeToString(salt) + "$"
                    + Base64.getEncoder().encodeToString(key);
        } catch (Exception e) {
            throw new IllegalStateException("Gagal membuat hash password: " + e.getMessage(), e);
        }
    }

    public static boolean verify(String plain, String stored) {
        if (plain == null || stored == null || stored.isEmpty()) {
            return false;
        }
        if (!isHashed(stored)) {
            return MessageDigest.isEqual(plain.getBytes(StandardCharsets.UTF_8), stored.getBytes(StandardCharsets.UTF_8));
        }
        try {
            String[] parts = stored.split("\\$");
            int iterations = Integer.parseInt(parts[1]);
            byte[] salt = Base64.getDecoder().decode(parts[2]);
            byte[] expected = Base64.getDecoder().decode(parts[3]);
            return MessageDigest.isEqual(derive(plain, salt, iterations, expected.length), expected);
        } catch (Exception e) {
            System.err.println("Error verifikasi password: " + e.getMessage());
            return false;
        }
    }

    private static byte[] derive(String plain, byte[] salt, int iterations, int bytes) throws Exception {
        PBEKeySpec spec = new PBEKeySpec(plain.toCharArray(), salt, iterations, bytes * 8);
        return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
    }
}
