package com.envsync.common;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Comparator;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Pure utility for best-effort sanitization of sensitive values before application logging.
 *
 * <p>Scans within a bounded 32 KB window and clamps output strictly to original-input coordinates
 * up to {@value #MAX_INPUT_LENGTH} characters so redaction shrinkage never pulls unverified
 * trailing data into the log output. Does not automatically hook into global logging frameworks.
 */
public final class SensitiveLogSanitizer {

    static final String REDACTED = "[REDACTED]";
    static final String TRUNCATED_SUFFIX = "... [TRUNCATED]";
    static final int MAX_INPUT_LENGTH = 8192;
    // 32 KB bounded scan window provides 24,576+ chars of lookahead past exportLimit while capping CPU/memory.
    static final int MAX_SCAN_LENGTH = 32_768;
    static final int MAX_NESTING_DEPTH = 4;
    static final int MAX_COLLECTION_ENTRIES = 64;

    // The first unescaped quote or scan end bounds both complete and unfinished values.
    // DOTALL includes raw line breaks after a backslash. Possessive repetition keeps long
    // runs of escape pairs off the stack, and a final lone backslash belongs to the value.
    private static final String JSON_CONTENT = "[^\"\\\\]*(?:\\\\.[^\"\\\\]*)*+\\\\?";
    private static final Pattern JSON_SENSITIVE_FIELD = Pattern.compile(
            "(\"(?:proxy-authorization|authorization|x-api-key|x-auth-token|x-csrf-token|cookie|set-cookie|"
                    + "password|passwd|pwd|secret|client_secret|token|access_token|refresh_token|"
                    + "api_key|api-key|apikey|private_key|privatekey|passphrase|recovery_code|"
                    + "recoverycode|ciphertext)\"\\s*:\\s*\")(" + JSON_CONTENT + ")",
            Pattern.CASE_INSENSITIVE | Pattern.DOTALL);

    private static final Pattern JSON_HOST_PORT = Pattern.compile(
            "(?:[^:/\\s@?#]+|\\[[\\da-f:.]+\\]):[0-9]+(?:[?#]|\\\\[\"nrt]|$)", Pattern.CASE_INSENSITIVE);

    private static final Pattern PLAIN_AUTH_HEADER = Pattern.compile(
            "\\b((?:Proxy-)?Authorization\\s*:\\s*)((?:Bearer|Basic|Token|ApiKey|Digest)\\s+[^\\s\"',}\\r\\n]+|[^\\s\"',}\\r\\n]+)",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern PLAIN_COOKIE_HEADER = Pattern.compile(
            "\\b((?:Set-Cookie|Cookie)\\s*:\\s*)([^\\r\\n]+)",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern PLAIN_KEY_VALUE_SECRET = Pattern.compile(
            "\\b((?:x-api-key|x-auth-token|x-csrf-token|password|passwd|pwd|client_secret|secret|"
                    + "access_token|refresh_token|api_key|apikey|private_key|passphrase|"
                    + "recovery_code|token)\\s*[:=]\\s*)([^\\s\"',;}\\r\\n&]+)",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern URL_CREDENTIALS = Pattern.compile(
            "\\b([a-z][a-z0-9+.-]{1,15}://)([^/\\s@]+)@",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern URL_UNTERMINATED_CREDENTIALS_EOF = Pattern.compile(
            "\\b([a-z][a-z0-9+.-]{1,15}://)([^/\\s@:]+:(?![0-9]+$)[^/\\s@]*)$",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern SENSITIVE_QUERY_PARAM = Pattern.compile(
            "([?&](?:access_token|refresh_token|token|secret|password|code|api_key)=)([^&#\\s\"'\\],)}]+)",
            Pattern.CASE_INSENSITIVE);

    // A plain Cookie header owns its entire line, even when its value looks like JSON.
    // Otherwise isolate the string, leaving the closing quote for the next field's ": prefix.
    private static final Pattern JSON_STRING_OR_COOKIE = Pattern.compile(
            "(?:^|[{\\[,]|\"\\s*:)\\s*\"(" + JSON_CONTENT + ")|" + PLAIN_COOKIE_HEADER.pattern(),
            Pattern.CASE_INSENSITIVE | Pattern.DOTALL);

    private static final List<Pattern> TEXT_PATTERNS = List.of(
            URL_CREDENTIALS,
            URL_UNTERMINATED_CREDENTIALS_EOF,
            SENSITIVE_QUERY_PARAM,
            PLAIN_AUTH_HEADER,
            PLAIN_COOKIE_HEADER,
            PLAIN_KEY_VALUE_SECRET);

    private static final Set<String> SENSITIVE_KEY_TOKENS = Set.of(
            "password",
            "passwd",
            "pwd",
            "secret",
            "token",
            "apikey",
            "api_key",
            "authorization",
            "proxy-authorization",
            "cookie",
            "set-cookie",
            "private_key",
            "privatekey",
            "passphrase",
            "recovery_code",
            "recoverycode",
            "credential",
            "credentials",
            "ciphertext");

    // All substring markers are also in the token set. Keep enough overlap for a split marker.
    private static final int KEY_OVERLAP = SENSITIVE_KEY_TOKENS.stream()
            .mapToInt(String::length).max().orElseThrow() - 1;

    private SensitiveLogSanitizer() {}

    private static final class Span {
        final int start;
        int end;

        Span(int start, int end) {
            this.start = start;
            this.end = end;
        }
    }

    /**
     * Sanitizes sensitive headers, fields, URL credentials, and query parameters from text
     * within a bounded 32 KB scan window, clamping output to original-input coordinates <= {@value #MAX_INPUT_LENGTH}.
     * Null input returns an empty string.
     */
    public static String sanitize(String input) {
        return sanitize(input, List.of());
    }

    /**
     * Sanitizes sensitive headers, fields, URL credentials, query parameters, and explicit known secrets
     * within a bounded 32 KB scan window, clamping output to original-input coordinates <= {@value #MAX_INPUT_LENGTH}.
     * Null input returns an empty string.
     */
    public static String sanitize(String input, Iterable<String> knownSecrets) {
        if (input == null || input.isEmpty()) {
            return "";
        }

        boolean isTruncated = input.length() > MAX_INPUT_LENGTH;
        int maxBodyLength = MAX_INPUT_LENGTH - TRUNCATED_SUFFIX.length();
        int exportLimit = isTruncated ? maxBodyLength : input.length();
        boolean scanTruncated = input.length() > MAX_SCAN_LENGTH;
        String scanSlice = scanTruncated ? input.substring(0, MAX_SCAN_LENGTH) : input;

        List<Span> spans = new ArrayList<>();
        Matcher field = JSON_SENSITIVE_FIELD.matcher(scanSlice);
        while (field.find() && field.start(2) < exportLimit) {
            if (field.end(2) > field.start(2)) {
                spans.add(new Span(field.start(2), field.end(2)));
            }
        }

        // Match ordinary text and each JSON string separately, always in original coordinates.
        Matcher string = JSON_STRING_OR_COOKIE.matcher(scanSlice);
        int cursor = 0;
        while (cursor < exportLimit && string.find()) {
            if (string.start(1) < 0) {
                continue;
            }
            collectTextSpans(scanSlice, cursor, string.start(1) - 1, false, exportLimit, spans);
            collectTextSpans(scanSlice, string.start(1), string.end(1), true, exportLimit, spans);
            cursor = string.end(1) + 1;
        }
        collectTextSpans(scanSlice, cursor, scanSlice.length(), false, exportLimit, spans);
        collectKnownSecretSpans(scanSlice, exportLimit, scanTruncated, knownSecrets, spans);

        return renderClampedOutput(scanSlice, exportLimit, isTruncated, spans);
    }

    private static void collectTextSpans(
            String text, int from, int to, boolean quoted, int exportLimit, List<Span> spans) {
        if (from >= exportLimit || to <= from) {
            return;
        }
        for (Pattern pattern : TEXT_PATTERNS) {
            Matcher matcher = pattern.matcher(text).region(from, to);
            while (matcher.find() && matcher.start(2) < exportLimit) {
                int start = matcher.start(2);
                int end = matcher.end(2);
                // Include any @ in the check so user:123@host still counts as credentials.
                if (quoted && (pattern == URL_CREDENTIALS || pattern == URL_UNTERMINATED_CREDENTIALS_EOF)
                        && JSON_HOST_PORT.matcher(text).region(start, matcher.end()).lookingAt()) {
                    continue;
                }
                if (quoted && end < to && text.charAt(end) == '"') {
                    // A text rule can stop between the two characters of an escaped quote.
                    int i = end;
                    while (i > start && text.charAt(i - 1) == '\\') {
                        i--;
                    }
                    end -= (end - i) % 2;
                }
                if (end > start) {
                    spans.add(new Span(start, end));
                }
            }
        }
    }

    private static void collectFullMatches(String scanSlice, int exportLimit, String secret, List<Span> spans) {
        int first = scanSlice.indexOf(secret);
        if (first < 0 || first >= exportLimit) {
            return;
        }
        Span run = new Span(first, first + secret.length());
        spans.add(run);
        if (run.end >= exportLimit) {
            return;
        }

        // KMP keeps the longest matching prefix after each hit without rescanning the overlap.
        int[] prefix = new int[secret.length()];
        for (int i = 1, j = 0; i < secret.length(); i++) {
            while (j > 0 && secret.charAt(i) != secret.charAt(j)) {
                j = prefix[j - 1];
            }
            if (secret.charAt(i) == secret.charAt(j)) {
                j++;
            }
            prefix[i] = j;
        }

        int matched = prefix[secret.length() - 1];
        int scanEnd = Math.min(scanSlice.length(), exportLimit - 1 + secret.length());
        for (int i = run.end; i < scanEnd; i++) {
            while (matched > 0 && scanSlice.charAt(i) != secret.charAt(matched)) {
                matched = prefix[matched - 1];
            }
            if (scanSlice.charAt(i) == secret.charAt(matched)) {
                matched++;
            }
            if (matched == secret.length()) {
                int start = i + 1 - secret.length();
                if (start <= run.end) {
                    run.end = i + 1;
                } else {
                    run = new Span(start, i + 1);
                    spans.add(run);
                }
                matched = prefix[matched - 1];
            }
        }
    }

    private static void collectKnownSecretSpans(
            String scanSlice,
            int exportLimit,
            boolean scanTruncated,
            Iterable<String> knownSecrets,
            List<Span> spans) {
        if (knownSecrets == null || exportLimit <= 0) {
            return;
        }
        List<String> uniqueSecrets = new ArrayList<>();
        for (String s : knownSecrets) {
            if (s != null && !s.isEmpty() && !uniqueSecrets.contains(s)) {
                uniqueSecrets.add(s);
            }
        }
        uniqueSecrets.sort(Comparator.comparingInt(String::length).reversed());

        int minBoundaryOverlap = scanSlice.length() - exportLimit + 1;

        for (String secret : uniqueSecrets) {
            collectFullMatches(scanSlice, exportLimit, secret, spans);

            if (scanTruncated && secret.length() >= minBoundaryOverlap) {
                String anchor = secret.substring(0, minBoundaryOverlap);
                int boundaryFrom = 0;
                while (boundaryFrom < exportLimit) {
                    int idx = scanSlice.indexOf(anchor, boundaryFrom);
                    if (idx == -1 || idx >= exportLimit) {
                        break;
                    }
                    int remaining = scanSlice.length() - idx;
                    if (secret.length() > remaining
                            && scanSlice.regionMatches(idx, secret, 0, remaining)) {
                        spans.add(new Span(idx, exportLimit));
                        break;
                    }
                    boundaryFrom = idx + 1;
                }
            }
        }
    }

    private static String renderClampedOutput(
            String scanSlice, int exportLimit, boolean isTruncated, List<Span> rawSpans) {
        rawSpans.sort(Comparator.<Span>comparingInt(s -> s.start)
                .thenComparingInt(s -> -s.end));

        List<Span> merged = new ArrayList<>();
        for (Span span : rawSpans) {
            if (merged.isEmpty()) {
                merged.add(new Span(span.start, span.end));
                continue;
            }
            Span last = merged.get(merged.size() - 1);
            if (span.start <= last.end) {
                last.end = Math.max(last.end, span.end);
            } else {
                merged.add(new Span(span.start, span.end));
            }
        }

        StringBuilder sb = new StringBuilder(Math.min(exportLimit, MAX_INPUT_LENGTH));
        int cursor = 0;
        for (Span span : merged) {
            if (span.start > cursor) {
                sb.append(scanSlice, cursor, span.start);
            }
            sb.append(REDACTED);
            cursor = Math.min(span.end, exportLimit);
        }
        if (cursor < exportLimit) {
            sb.append(scanSlice, cursor, exportLimit);
        }

        String rendered = sb.toString();
        if (!isTruncated && rendered.length() <= MAX_INPUT_LENGTH) {
            return rendered;
        }

        int maxBodyLength = MAX_INPUT_LENGTH - TRUNCATED_SUFFIX.length();
        return safeUtf16Prefix(rendered, maxBodyLength) + TRUNCATED_SUFFIX;
    }

    private static String safeUtf16Prefix(String text, int maxLength) {
        // The original export boundary can split a pair even when redaction shortened the body.
        int end = Math.min(text.length(), maxLength);
        if (end > 0 && Character.isHighSurrogate(text.charAt(end - 1))) {
            end -= 1;
        }
        return text.substring(0, end);
    }

    /**
     * Returns a bounded, sanitized copy of nested metadata maps/collections for safe logging.
     */
    public static Map<String, Object> sanitizeMetadata(Map<String, ?> metadata) {
        if (metadata == null || metadata.isEmpty()) {
            return Map.of();
        }
        Set<Object> visited = Collections.newSetFromMap(new IdentityHashMap<>());
        return sanitizeMap(metadata, visited, 0);
    }

    private static Map<String, Object> sanitizeMap(
            Map<?, ?> source, Set<Object> visited, int depth) {
        if (depth >= MAX_NESTING_DEPTH) {
            return Map.of("_truncated", "[depth limit reached]");
        }
        if (!visited.add(source)) {
            return Map.of("_cyclic", "[cyclic reference]");
        }

        try {
            Map<String, Object> sanitized = new LinkedHashMap<>();
            int count = 0;
            for (Map.Entry<?, ?> entry : source.entrySet()) {
                if (count >= MAX_COLLECTION_ENTRIES) {
                    sanitized.put("_truncatedEntries", "[entry limit reached]");
                    break;
                }
                String originalKey = String.valueOf(entry.getKey());
                boolean sensitive = isSensitiveKey(originalKey);
                String key = sanitize(originalKey);
                if (sensitive) {
                    sanitized.put(key, REDACTED);
                } else {
                    sanitized.put(key, sanitizeValue(entry.getValue(), visited, depth + 1));
                }
                count++;
            }
            return Collections.unmodifiableMap(sanitized);
        } finally {
            visited.remove(source);
        }
    }

    private static Object sanitizeValue(Object value, Set<Object> visited, int depth) {
        if (value == null) {
            return null;
        }
        if (value instanceof String str) {
            return sanitize(str);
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
        return sanitize(String.valueOf(value));
    }

    private static List<Object> sanitizeCollection(
            Collection<?> source, Set<Object> visited, int depth) {
        if (depth >= MAX_NESTING_DEPTH) {
            return List.of("[depth limit reached]");
        }
        if (!visited.add(source)) {
            return List.of("[cyclic reference]");
        }

        try {
            List<Object> sanitized = new ArrayList<>();
            int count = 0;
            for (Object item : source) {
                if (count >= MAX_COLLECTION_ENTRIES) {
                    sanitized.add("[entry limit reached]");
                    break;
                }
                sanitized.add(sanitizeValue(item, visited, depth + 1));
                count++;
            }
            return Collections.unmodifiableList(sanitized);
        } finally {
            visited.remove(source);
        }
    }

    private static boolean isSensitiveKey(String key) {
        int start = 0;
        while (true) {
            int end = start + Math.min(MAX_INPUT_LENGTH, key.length() - start);
            String normalized = key.substring(start, end).toLowerCase(Locale.ROOT).replace('-', '_');
            boolean wholeKey = start == 0 && end == key.length();
            if ((wholeKey && SENSITIVE_KEY_TOKENS.contains(normalized)) || containsSensitiveMarker(normalized)) {
                return true;
            }
            if (end == key.length()) {
                return false;
            }
            start = end - KEY_OVERLAP;
        }
    }

    private static boolean containsSensitiveMarker(String normalized) {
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
                || normalized.contains("authorization")
                || normalized.contains("cookie");
    }
}
