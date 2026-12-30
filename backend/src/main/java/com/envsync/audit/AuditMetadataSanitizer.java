package com.envsync.audit;

import com.envsync.common.SensitiveLogSanitizer;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Pure metadata sanitizer for F14 audit event prototypes.
 *
 * <p>Redacts credential-bearing fields, raw request bodies, ciphertext/plaintext values, and
 * {@code key_name} by default, and enforces deterministic depth, entry-count, and length bounds.
 */
public final class AuditMetadataSanitizer {

    static final String REDACTED = "[REDACTED]";
    static final int MAX_DEPTH = 3;
    static final int MAX_ENTRIES = 32;
    static final int MAX_VALUE_LENGTH = 256;

    private static final Set<String> FORBIDDEN_KEY_TOKENS = Set.of(
            "key_name",
            "keyname",
            "secret",
            "secret_value",
            "secretvalue",
            "value",
            "plaintext",
            "ciphertext",
            "raw_body",
            "rawbody",
            "request_body",
            "requestbody",
            "body",
            "password",
            "credential",
            "credentials",
            "passwd",
            "pwd",
            "token",
            "access_token",
            "refresh_token",
            "private_key",
            "privatekey",
            "passphrase",
            "recovery_code",
            "recoverycode",
            "authorization",
            "proxy_authorization",
            "cookie",
            "set_cookie",
            "api_key",
            "apikey");

    // All substring markers are also in the token set. Keep enough overlap for a split marker.
    private static final int KEY_OVERLAP = FORBIDDEN_KEY_TOKENS.stream()
            .mapToInt(String::length).max().orElseThrow() - 1;

    private AuditMetadataSanitizer() {}

    /**
     * Returns an unmodifiable, bounded, and sanitized metadata map.
     */
    public static Map<String, Object> sanitize(Map<String, ?> metadata) {
        if (metadata == null || metadata.isEmpty()) {
            return Map.of();
        }
        Set<Object> visited = Collections.newSetFromMap(new IdentityHashMap<>());
        return sanitizeMap(metadata, visited, 0);
    }

    private static Map<String, Object> sanitizeMap(
            Map<?, ?> source, Set<Object> visited, int depth) {
        if (depth >= MAX_DEPTH) {
            return Map.of("_truncated", "[depth limit reached]");
        }
        if (!visited.add(source)) {
            return Map.of("_cyclic", "[cyclic reference]");
        }

        try {
            Map<String, Object> result = new LinkedHashMap<>();
            int count = 0;
            for (Map.Entry<?, ?> entry : source.entrySet()) {
                if (count >= MAX_ENTRIES) {
                    result.put("_truncatedEntries", "[entry limit reached]");
                    break;
                }
                String originalKey = String.valueOf(entry.getKey());
                boolean forbidden = isForbiddenKey(originalKey);
                String key = boundAndSanitizeText(originalKey);
                if (forbidden) {
                    result.put(key, REDACTED);
                } else {
                    result.put(key, sanitizeValue(entry.getValue(), visited, depth + 1));
                }
                count++;
            }
            return Collections.unmodifiableMap(result);
        } finally {
            visited.remove(source);
        }
    }

    private static Object sanitizeValue(Object value, Set<Object> visited, int depth) {
        if (value == null) {
            return null;
        }
        if (value instanceof String str) {
            return boundAndSanitizeText(str);
        }
        if (value instanceof Number || value instanceof Boolean) {
            return value;
        }
        if (value instanceof Map<?, ?> nestedMap) {
            return sanitizeMap(nestedMap, visited, depth);
        }
        if (value instanceof Collection<?> collection) {
            return sanitizeCollection(collection, visited, depth);
        }
        return boundAndSanitizeText(String.valueOf(value));
    }

    private static List<Object> sanitizeCollection(
            Collection<?> source, Set<Object> visited, int depth) {
        if (depth >= MAX_DEPTH) {
            return List.of("[depth limit reached]");
        }
        if (!visited.add(source)) {
            return List.of("[cyclic reference]");
        }

        try {
            List<Object> result = new ArrayList<>();
            int count = 0;
            for (Object item : source) {
                if (count >= MAX_ENTRIES) {
                    result.add("[entry limit reached]");
                    break;
                }
                result.add(sanitizeValue(item, visited, depth + 1));
                count++;
            }
            return Collections.unmodifiableList(result);
        } finally {
            visited.remove(source);
        }
    }

    private static boolean isForbiddenKey(String key) {
        int start = 0;
        while (true) {
            int end = start + Math.min(MAX_VALUE_LENGTH, key.length() - start);
            String normalized = key.substring(start, end).toLowerCase(Locale.ROOT).replace('-', '_');
            boolean wholeKey = start == 0 && end == key.length();
            if ((wholeKey && FORBIDDEN_KEY_TOKENS.contains(normalized)) || containsForbiddenMarker(normalized)) {
                return true;
            }
            if (end == key.length()) {
                return false;
            }
            start = end - KEY_OVERLAP;
        }
    }

    private static boolean containsForbiddenMarker(String normalized) {
        return normalized.contains("secret")
                || normalized.contains("password")
                || normalized.contains("passwd")
                || normalized.contains("token")
                || normalized.contains("api_key")
                || normalized.contains("apikey")
                || normalized.contains("recovery_code")
                || normalized.contains("recoverycode")
                || normalized.contains("private_key")
                || normalized.contains("privatekey")
                || normalized.contains("passphrase")
                || normalized.contains("ciphertext")
                || normalized.contains("plaintext")
                || normalized.contains("authorization")
                || normalized.contains("cookie")
                || normalized.contains("key_name")
                || normalized.contains("keyname");
    }

    private static String boundAndSanitizeText(String text) {
        String sanitized = SensitiveLogSanitizer.sanitize(text);
        if (sanitized.length() <= MAX_VALUE_LENGTH) {
            return sanitized;
        }
        int end = MAX_VALUE_LENGTH;
        if (Character.isSurrogatePair(sanitized.charAt(end - 1), sanitized.charAt(end))) {
            end--;
        }
        return sanitized.substring(0, end) + "... [TRUNCATED]";
    }
}
