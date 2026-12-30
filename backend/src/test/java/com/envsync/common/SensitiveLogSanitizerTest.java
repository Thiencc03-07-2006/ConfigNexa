package com.envsync.common;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import tools.jackson.databind.json.JsonMapper;

class SensitiveLogSanitizerTest {

    private static final int EXPORT_LIMIT =
            SensitiveLogSanitizer.MAX_INPUT_LENGTH - SensitiveLogSanitizer.TRUNCATED_SUFFIX.length();
    private static final String PAIR = "\uD83D\uDD11";

    @Test
    void preservesLogMetadataPolicyAndDepthLimit() {
        var nested = Map.of("credential", "opaque-A", "CREDENTIALS", "opaque-B", "body", "ok",
                "deeper", Map.of("l3", Map.of("l4", Map.of("outside", "hidden"))));
        var result = SensitiveLogSanitizer.sanitizeMetadata(Map.of("l1", nested));
        assertThat(result).isEqualTo(Map.of("l1", Map.of(
                "credential", "[REDACTED]", "CREDENTIALS", "[REDACTED]", "body", "ok",
                "deeper", Map.of("l3", Map.of("l4", Map.of("_truncated", "[depth limit reached]"))))));
    }

    @Test
    void redactsApiKeySplitAtMetadataKeyBoundary() {
        String prefix = "x".repeat(EXPORT_LIMIT - 3);
        var result = SensitiveLogSanitizer.sanitizeMetadata(Map.of(prefix + "API-Key_diagnostic_field", "opaque-A"));

        String exported = result.keySet().iterator().next();
        assertThat(exported).hasSize(8192).isEqualTo(prefix + "API... [TRUNCATED]");
        assertThat(result.get(exported)).isEqualTo("[REDACTED]");
    }

    @Test
    void redactsNestedRecoveryCodeBeyondExportedKey() {
        String prefix = "界".repeat(EXPORT_LIMIT);
        String key = prefix + "x".repeat(32_768 - prefix.length() - 5) + "Recovery-Code";
        var nested = Map.of(key, "opaque-B", "environment", "DEV");
        var result = SensitiveLogSanitizer.sanitizeMetadata(Map.of("items", List.of(nested)));

        var items = (List<?>) result.get("items");
        var fields = (Map<?, ?>) items.get(0);
        assertThat(fields.get(prefix + "... [TRUNCATED]")).isEqualTo("[REDACTED]");
        assertThat(fields.get("environment")).isEqualTo("DEV");
        assertThat(fields).hasSize(2);
    }

    @Test
    void preservesLongBenignMetadataAndSensitivePrefixes() {
        String prefix = "p".repeat(EXPORT_LIMIT);
        String withinLimit = "q".repeat(8192 - 7) + "api_key";
        var result = SensitiveLogSanitizer.sanitizeMetadata(Map.of(
                prefix + "apiVersion".repeat(4), "allowed",
                "token" + prefix + "x".repeat(20), "opaque-C",
                withinLimit, "opaque-D"));
        assertThat(result).isEqualTo(Map.of(
                prefix + "... [TRUNCATED]", "allowed",
                "token" + prefix.substring(5) + "... [TRUNCATED]", "[REDACTED]",
                withinLimit, "[REDACTED]"));
    }

    @Test
    void retainsMetadataCollectionAndEntryLimits() {
        Map<String, Object> many = new LinkedHashMap<>();
        for (int i = 0; i <= 64; i++) {
            many.put("k" + i, i);
        }
        var result = SensitiveLogSanitizer.sanitizeMetadata(Map.of("map", many, "list", List.copyOf(many.values())));
        var map = (Map<?, ?>) result.get("map");
        var list = (List<?>) result.get("list");
        assertThat(map).hasSize(65);
        assertThat(map.get("_truncatedEntries")).isEqualTo("[entry limit reached]");
        assertThat(list).hasSize(65);
        assertThat(list.get(64)).isEqualTo("[entry limit reached]");
    }

    @Test
    void sanitizesAuthorizationAndCookieHeadersInPlainAndJsonForms() {
        String plain = "Authorization: Bearer secret-jwt\n"
                + "Proxy-Authorization: Basic dXNlcjpwYXNz\n"
                + "Cookie: __Host-cnx_sid=abc\n"
                + "Set-Cookie: cnx_sid=xyz; HttpOnly";

        String sanitizedPlain = SensitiveLogSanitizer.sanitize(plain);
        assertThat(sanitizedPlain)
                .contains("Authorization: [REDACTED]")
                .contains("Proxy-Authorization: [REDACTED]")
                .contains("Cookie: [REDACTED]")
                .contains("Set-Cookie: [REDACTED]")
                .doesNotContain("secret-jwt", "dXNlcjpwYXNz", "abc", "xyz");

        String json = "{\"Authorization\":\"Bearer tok123\",\"Cookie\":\"sid=1\",\"status\":401}";
        assertThat(SensitiveLogSanitizer.sanitize(json))
                .isEqualTo("{\"Authorization\":\"[REDACTED]\",\"Cookie\":\"[REDACTED]\",\"status\":401}");
    }

    @Test
    void sanitizesPasswordFieldsApiKeysTokensAndUrls() {
        String input = "login failed password=myPass123 api_key: ak_live_99 "
                + "url=https://alice:pw99@example.com/cb?token=t1&code=c2&env=dev";

        String result = SensitiveLogSanitizer.sanitize(input);

        assertThat(result)
                .contains("password=[REDACTED]")
                .contains("api_key: [REDACTED]")
                .contains("https://[REDACTED]@example.com/cb?token=[REDACTED]&code=[REDACTED]&env=dev")
                .doesNotContain("myPass123", "ak_live_99", "pw99", "t1", "c2");
    }

    @Test
    void redactsSecretsStraddlingTruncationBoundaryAcrossAllPatternTypes() {
        String pad = "a".repeat(8_140);
        String tail = " " + "b".repeat(50_000);

        String queryRes = SensitiveLogSanitizer.sanitize(
                pad + "?token=BOUNDARY_TOK_" + "Q".repeat(2_500) + "&env=dev" + tail);
        assertThat(queryRes.length()).isLessThanOrEqualTo(SensitiveLogSanitizer.MAX_INPUT_LENGTH);
        assertThat(queryRes).contains("?token=[REDACTED]").doesNotContain("BOUNDARY_TOK_", "QQQQQQ");

        String authRes = SensitiveLogSanitizer.sanitize(
                pad + " Authorization: Bearer BOUNDARY_AUTH_" + "A".repeat(2_500) + tail);
        assertThat(authRes.length()).isLessThanOrEqualTo(SensitiveLogSanitizer.MAX_INPUT_LENGTH);
        assertThat(authRes).contains("Authorization: [REDACTED]").doesNotContain("BOUNDARY_AUTH_", "AAAAAA");

        String jsonRes = SensitiveLogSanitizer.sanitize(
                pad + "{\"Authorization\":\"Bearer BOUNDARY_JSON_" + "J".repeat(2_500) + "\"}" + tail);
        assertThat(jsonRes.length()).isLessThanOrEqualTo(SensitiveLogSanitizer.MAX_INPUT_LENGTH);
        assertThat(jsonRes).contains("\"Authorization\":\"[REDACTED]").doesNotContain("BOUNDARY_JSON_", "JJJJJJ");

        String urlRes = SensitiveLogSanitizer.sanitize(
                pad + " https://user_b:BOUNDARY_PASS_" + "P".repeat(2_500) + "@example.com/x" + tail);
        assertThat(urlRes.length()).isLessThanOrEqualTo(SensitiveLogSanitizer.MAX_INPUT_LENGTH);
        assertThat(urlRes).contains("https://[REDACTED]").doesNotContain("user_b", "BOUNDARY_PASS_", "PPPPPP");
    }

    @Test
    void sanitizesNestedMetadataAndPreservesFailClosedTokenKeyMatching() {
        Map<String, Object> cyclic = new LinkedHashMap<>();
        cyclic.put("env", "DEV");
        cyclic.put("password", "raw-pw");
        cyclic.put("max_tokens", 1024);
        cyclic.put("nested", Map.of(
                "clientSecret", "sec-1",
                "details", List.of("ok", "Authorization: Bearer list-tok")));
        cyclic.put("self", cyclic);

        Map<String, Object> sanitized = SensitiveLogSanitizer.sanitizeMetadata(cyclic);

        assertThat(sanitized.get("env")).isEqualTo("DEV");
        assertThat(sanitized.get("password")).isEqualTo("[REDACTED]");
        assertThat(sanitized.get("max_tokens")).isEqualTo("[REDACTED]");
        assertThat(sanitized.get("self")).isEqualTo(Map.of("_cyclic", "[cyclic reference]"));

        @SuppressWarnings("unchecked")
        Map<String, Object> nested = (Map<String, Object>) sanitized.get("nested");
        assertThat(nested.get("clientSecret")).isEqualTo("[REDACTED]");
        assertThat(nested.get("details")).isEqualTo(List.of("ok", "Authorization: [REDACTED]"));
    }

    @Test
    void handlesNullEmptyMalformedAndOversizedInputsSafely() {
        assertThat(SensitiveLogSanitizer.sanitize(null)).isEmpty();
        assertThat(SensitiveLogSanitizer.sanitize("")).isEmpty();
        assertThat(SensitiveLogSanitizer.sanitizeMetadata(null)).isEmpty();

        String malformed = "{\"password\":\"unclosed-quote";
        assertThat(SensitiveLogSanitizer.sanitize(malformed)).isEqualTo("{\"password\":\"[REDACTED]");

        String oversized = "x".repeat(55_000);
        String bounded = SensitiveLogSanitizer.sanitize(oversized);
        assertThat(bounded).endsWith("... [TRUNCATED]");
        assertThat(bounded.length()).isEqualTo(SensitiveLogSanitizer.MAX_INPUT_LENGTH);
    }

    @Test
    void preservesNonSensitiveDiagnosticContext() {
        String safe = "Project lookup completed for projectId=p-123 env=STAGING status=200";
        assertThat(SensitiveLogSanitizer.sanitize(safe)).isEqualTo(safe);
    }

    @Test
    void redactsApiKeyAndRecoveryCodeVariantsInMetadataWithoutOverRedactingBenignKeys() {
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("x-api-key", "v1");
        meta.put("x_api_key", "v2");
        meta.put("service_api_key", "v3");
        meta.put("apikey", "v4");
        meta.put("api_key", "v5");
        meta.put("xApiKey", "v6");
        meta.put("project_recovery_code", "v7");
        meta.put("recovery-code", "v8");
        meta.put("recoveryCode", "v9");
        meta.put("max_tokens", 512);
        meta.put("nested", Map.of("tenant_api_key", "v10", "apiVersion", "v1"));
        meta.put("apiVersion", "v1");
        meta.put("keyCount", 3);

        Map<String, Object> sanitized = SensitiveLogSanitizer.sanitizeMetadata(meta);

        for (String sensitiveKey : List.of(
                "x-api-key",
                "x_api_key",
                "service_api_key",
                "apikey",
                "api_key",
                "xApiKey",
                "project_recovery_code",
                "recovery-code",
                "recoveryCode",
                "max_tokens")) {
            assertThat(sanitized.get(sensitiveKey)).isEqualTo("[REDACTED]");
        }
        assertThat(sanitized.get("apiVersion")).isEqualTo("v1");
        assertThat(sanitized.get("keyCount")).isEqualTo(3);

        @SuppressWarnings("unchecked")
        Map<String, Object> nested = (Map<String, Object>) sanitized.get("nested");
        assertThat(nested.get("tenant_api_key")).isEqualTo("[REDACTED]");
        assertThat(nested.get("apiVersion")).isEqualTo("v1");
    }

    // AUD-46E-01 — unfinished escapes and raw line breaks.
    private static Stream<Arguments> lineBreaks() {
        return Stream.of(
                Arguments.of("LF", "\n"), Arguments.of("CR", "\r"), Arguments.of("CRLF", "\r\n"),
                Arguments.of("LS", "\u2028"), Arguments.of("PS", "\u2029"), Arguments.of("NEL", "\u0085"));
    }

    @ParameterizedTest(name = "EOF {0}")
    @MethodSource("lineBreaks")
    void redactsEscapeBeforeFinalLineBreak(String name, String line) {
        assertThat(SensitiveLogSanitizer.sanitize("{\"password\":\"SYN\\" + line))
                .isEqualTo("{\"password\":\"[REDACTED]");
    }

    @ParameterizedTest(name = "continued {0}")
    @MethodSource("lineBreaks")
    void redactsUnfinishedContinuation(String name, String line) {
        String prefix = "{\"env\":\"dev\",\"Api_Key\" : \"";
        assertThat(SensitiveLogSanitizer.sanitize(prefix + PAIR + "\\" + line + "tail"))
                .isEqualTo(prefix + "[REDACTED]");
    }

    @ParameterizedTest(name = "closed {0}")
    @MethodSource("lineBreaks")
    void preservesSiblingAfterMalformedEscape(String name, String line) {
        String prefix = "{\"Authorization\":\"";
        String suffix = "\",\"ok\":true}";
        assertThat(SensitiveLogSanitizer.sanitize(prefix + "SYN\\" + line + "x\\\"y" + suffix))
                .isEqualTo(prefix + "[REDACTED]" + suffix);
    }

    @Test
    void redactsCrlfSplitAtScanLimit() {
        String prefix = "{\"token\":\"";
        int limit = SensitiveLogSanitizer.MAX_SCAN_LENGTH;
        String input = prefix + "x".repeat(limit - prefix.length() - 2) + "\\\r\ntail";
        assertThat(input.charAt(limit - 1)).isEqualTo('\r');
        String output = SensitiveLogSanitizer.sanitize(input);
        assertThat(output.length()).isEqualTo(prefix.length() + 10 + SensitiveLogSanitizer.TRUNCATED_SUFFIX.length());
        assertTruncated(output, prefix + "[REDACTED]");
    }

    @Test
    void keepsEscapeControls() {
        for (String tail : List.of("\\", "\\n", "\nmore", "\\\\")) {
            assertThat(SensitiveLogSanitizer.sanitize("{\"password\":\"SYN" + tail))
                    .isEqualTo("{\"password\":\"[REDACTED]");
        }
        String note = "{\"note\":\"SYN\\\nmore";
        assertThat(SensitiveLogSanitizer.sanitize(note)).isEqualTo(note);
    }

    // AUD-46E-02 — check both original delimiters and decoded values.
    private static final JsonMapper JSON = new JsonMapper();

    private static void assertJson(String actual, String expected) {
        assertThat(actual).isEqualTo(expected);
        assertThat(JSON.readTree(actual)).isEqualTo(JSON.readTree(expected));
    }

    private static Stream<Arguments> jsonStrings() {
        return Stream.of(
                Arguments.of("Cookie",
                        "{\"note\":\"Cookie: sid=demo\",\"status\":200}",
                        "{\"note\":\"Cookie: [REDACTED]\",\"status\":200}"),
                Arguments.of("Set-Cookie",
                        "{\"message\":\"Set-Cookie: sid=X; Secure\",\"token\":\"v\",\"env\":\"DEV\"}",
                        "{\"message\":\"Set-Cookie: [REDACTED]\",\"token\":\"[REDACTED]\",\"env\":\"DEV\"}"),
                Arguments.of("host port",
                        "{\"note\":\"https://example.test:8080\",\"status\":200}",
                        "{\"note\":\"https://example.test:8080\",\"status\":200}"),
                Arguments.of("at in sibling",
                        "{\"url\":\"https://example.test:8080\",\"mail\":\"id@host\"}",
                        "{\"url\":\"https://example.test:8080\",\"mail\":\"id@host\"}"),
                Arguments.of("port and query",
                        "{\"url\":\"https://example.test:8080?token=X&env=dev\",\"n\":3}",
                        "{\"url\":\"https://example.test:8080?token=[REDACTED]&env=dev\",\"n\":3}"),
                Arguments.of("sensitive header",
                        "{\"password\":\"Cookie: demo\",\"extra\":\"kept\"}",
                        "{\"password\":\"[REDACTED]\",\"extra\":\"kept\"}"),
                Arguments.of("sensitive URL",
                        "{\"password\":\"https://example.test:8080\",\"extra\":\"kept\"}",
                        "{\"password\":\"[REDACTED]\",\"extra\":\"kept\"}"),
                Arguments.of("nested escapes",
                        "{\"n\":[\"a\\\\\\\"b Cookie: sid=\\\"x\\\"\\\\\",\"Set-Cookie: v\",\"https://u:p@h/x?code=z\"],\"ok\":true}",
                        "{\"n\":[\"a\\\\\\\"b Cookie: [REDACTED]\",\"Set-Cookie: [REDACTED]\",\"https://[REDACTED]@h/x?code=[REDACTED]\"],\"ok\":true}"),
                Arguments.of("escaped delimiter",
                        "{\"msg\":\"Authorization: Bearer SYN\\\" end\",\"ok\":1}",
                        "{\"msg\":\"Authorization: [REDACTED]\\\" end\",\"ok\":1}"),
                Arguments.of("URL credentials",
                        "{\"n\":\"https://u:p@h/x?code=z&env=dev\",\"ok\":true}",
                        "{\"n\":\"https://[REDACTED]@h/x?code=[REDACTED]&env=dev\",\"ok\":true}"),
                Arguments.of("escaped port boundaries",
                        "{\"quote\":\"see \\\"https://sample.test:443\\\"\",\"lines\":[\"https://h:80\\nnext\",\"https://[::1]:9000\\tend\"],\"ok\":true}",
                        "{\"quote\":\"see \\\"https://sample.test:443\\\"\",\"lines\":[\"https://h:80\\nnext\",\"https://[::1]:9000\\tend\"],\"ok\":true}"),
                Arguments.of("numeric credentials",
                        "[\"https://u:123@h\",\"https://site.test:443#ref\",\"https://[::1]:8080\"]",
                        "[\"https://[REDACTED]@h\",\"https://site.test:443#ref\",\"https://[::1]:8080\"]"),
                Arguments.of("root string",
                        "\"Cookie: sid=X\"",
                        "\"Cookie: [REDACTED]\""));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("jsonStrings")
    void keepsJsonStructureAndRedactsCredentials(String name, String input, String expected) {
        assertJson(SensitiveLogSanitizer.sanitize(input), expected);
    }

    // JSON and ordinary text controls.
    @Test
    void controlsPlainJSON() {
        String input = "{\"env\":\"dev\",\"count\":42,\"n\":[\"a\\\\b\",\"cookie\"]}";
        assertJson(SensitiveLogSanitizer.sanitize(input), input);
    }

    @Test
    void controlsSensitiveJSON() {
        String input = "{\"Authorization\":\"Bearer X\",\"ok\":1}";
        assertJson(SensitiveLogSanitizer.sanitize(input),
                "{\"Authorization\":\"[REDACTED]\",\"ok\":1}");
    }

    @Test
    void controlsKnownOverlap() {
        String input = "{\"msg\":\"ababa\",\"status\":200}";
        assertJson(SensitiveLogSanitizer.sanitize(input, List.of("aba")),
                "{\"msg\":\"[REDACTED]\",\"status\":200}");
    }

    @Test
    void controlsQuotedCookies() {
        String input = "Cookie: a=\"one\"; b=two\r\nSet-Cookie: id=X; HttpOnly\nok";
        assertThat(SensitiveLogSanitizer.sanitize(input))
                .isEqualTo("Cookie: [REDACTED]\r\nSet-Cookie: [REDACTED]\nok");
    }

    @Test
    void keepsJsonLikeCookiesOnOneLine() {
        String input = "Cookie: ids=[\"one\",\"two\"]; sid=end\r\n"
                + "Set-Cookie: sid={\"id\":\"v\"}; Secure\nCookie: a, \"b\"; theme=dark\nok";
        assertThat(SensitiveLogSanitizer.sanitize(input))
                .isEqualTo("Cookie: [REDACTED]\r\nSet-Cookie: [REDACTED]\nCookie: [REDACTED]\nok");
    }

    @Test
    void keepsMixedJsonAndHeaders() {
        String input = "Cookie: a\nlog {\"note\":\"Cookie: sid=X\",\"status\":200}\nSet-Cookie: sid=Y";
        assertThat(SensitiveLogSanitizer.sanitize(input))
                .isEqualTo("Cookie: [REDACTED]\nlog {\"note\":\"Cookie: [REDACTED]\",\"status\":200}\nSet-Cookie: [REDACTED]");
    }

    @Test
    void controlsPlainURLs() {
        String input = "https://example.test:8080 https://example.test/x";
        assertThat(SensitiveLogSanitizer.sanitize(input)).isEqualTo(input);
    }

    @Test
    void controlsOrdinaryCredentials() {
        String input = "https://u:p@host/x https://user@h";
        assertThat(SensitiveLogSanitizer.sanitize(input))
                .isEqualTo("https://[REDACTED]@host/x https://[REDACTED]@h");
    }

    @Test
    void controlsMalformedURLs() {
        String input = "https://u:p@\nhttps://u:p";
        assertThat(SensitiveLogSanitizer.sanitize(input))
                .isEqualTo("https://[REDACTED]@\nhttps://[REDACTED]");
    }

    @Test
    void preservesJsonDelimitersAfterEscapedQuotesAndPairedBackslashes() {
        String input = "{\"password\":\"a\\\"b\\n\\\\\",\"note\":\"ok\"}";
        assertThat(SensitiveLogSanitizer.sanitize(input)).isEqualTo("{\"password\":\"[REDACTED]\",\"note\":\"ok\"}");
        assertThat(SensitiveLogSanitizer.sanitize("{\"password\":\"a\\\\")).isEqualTo("{\"password\":\"[REDACTED]");
    }

    @Test
    void leavesDanglingEscapeInUnrelatedFieldUntouched() {
        String input = "{\"token\":\"abc\",\"note\":\"keep\\";
        assertThat(SensitiveLogSanitizer.sanitize(input)).isEqualTo("{\"token\":\"[REDACTED]\",\"note\":\"keep\\");
    }

    @Test
    void redactsLoneBackslashInUnterminatedJsonValue() {
        assertThat(SensitiveLogSanitizer.sanitize("{\"password\":\"\\")).isEqualTo("{\"password\":\"[REDACTED]");
    }

    @Test
    void redactsDanglingEscapeAfterUnicodeAndCompleteEscapes() {
        String prefix = PAIR + " {\"env\":\"dev\",\"Api_Key\" : \"";
        String input = prefix + "界" + PAIR + "\\\"x\\\\\\";
        assertThat(SensitiveLogSanitizer.sanitize(input)).isEqualTo(prefix + "[REDACTED]");
    }

    @Test
    void redactsDanglingEscapeAfterRepeatedEscapePairs() {
        String prefix = "{\"token\":\"";
        String input = prefix + "\\\\".repeat(2048) + "\\";
        String output = SensitiveLogSanitizer.sanitize(input);
        assertThat(output.charAt(output.length() - 1)).isEqualTo(']');
        assertThat(output).isEqualTo(prefix + "[REDACTED]");
    }

    @Test
    void redactsEscapeSplitByScanLimitEvenInValidJson() {
        String prefix = "{\"password\":\"";
        int scanLimit = SensitiveLogSanitizer.MAX_SCAN_LENGTH;
        String input = prefix + "x".repeat(scanLimit - prefix.length() - 1) + "\\n\"}";
        assertThat(input.charAt(scanLimit - 1)).isEqualTo('\\');
        String output = SensitiveLogSanitizer.sanitize(input);
        assertThat(output.substring(prefix.length(), prefix.length() + 10)).isEqualTo("[REDACTED]");
        assertTruncated(output, prefix + "[REDACTED]");
    }

    @Test
    void clipsFallbackMarkerWhenValueStartsAtExportLimitMinusOne() {
        String field = "{\"password\":\"";
        String prefix = "p".repeat(EXPORT_LIMIT - 1 - field.length()) + field;
        String output = SensitiveLogSanitizer.sanitize(prefix + "x".repeat(32) + "\\");
        assertThat(output.length()).isEqualTo(SensitiveLogSanitizer.MAX_INPUT_LENGTH);
        assertThat(output.substring(EXPORT_LIMIT - 1)).isEqualTo("[" + SensitiveLogSanitizer.TRUNCATED_SUFFIX);
        assertTruncated(output, prefix + "[");
    }

    @Test
    void redactsOverlappingKnownValuesSeparatelyFromUnfinishedJsonField() {
        String input = "ababa | {\"token\":\"xyz\\";
        assertThat(SensitiveLogSanitizer.sanitize(input, List.of("aba")))
                .isEqualTo("[REDACTED] | {\"token\":\"[REDACTED]");
    }

    @Test
    void redactsShortMalformedJsonAndUrlInputsWithoutOverRedactingBenignInputs() {
        assertThat(SensitiveLogSanitizer.sanitize("{\"Authorization\":\"Bearer secret123"))
                .isEqualTo("{\"Authorization\":\"[REDACTED]");
        assertThat(SensitiveLogSanitizer.sanitize("{\"password\":\"sensitive-value"))
                .isEqualTo("{\"password\":\"[REDACTED]");
        assertThat(SensitiveLogSanitizer.sanitize("{\"api_key\"  :  \"k_live_abc"))
                .isEqualTo("{\"api_key\"  :  \"[REDACTED]");
        assertThat(SensitiveLogSanitizer.sanitize("{\"env\":\"DEV\",\"msg\":\"ok"))
                .isEqualTo("{\"env\":\"DEV\",\"msg\":\"ok");
        assertThat(SensitiveLogSanitizer.sanitize("{\"env\":\"DEV\",\"count\":42}"))
                .isEqualTo("{\"env\":\"DEV\",\"count\":42}");

        assertThat(SensitiveLogSanitizer.sanitize("https://user:secret123@"))
                .isEqualTo("https://[REDACTED]@");
        assertThat(SensitiveLogSanitizer.sanitize("https://user:secret123"))
                .isEqualTo("https://[REDACTED]");
        assertThat(SensitiveLogSanitizer.sanitize("https://token@host/path"))
                .isEqualTo("https://[REDACTED]@host/path");
        assertThat(SensitiveLogSanitizer.sanitize("https://127.0.0.1:8080"))
                .isEqualTo("https://127.0.0.1:8080");
        assertThat(SensitiveLogSanitizer.sanitize("https://example.com/health"))
                .isEqualTo("https://example.com/health");
    }

    @Test
    void preventsShrinkagePullInFromScanBoundaryAndHandlesExactLimits() {
        String firstHeader = "Authorization: Bearer " + "A".repeat(25_000) + "\n";
        String outsideMarker = "OUTSIDE_EXPORT_MARKER ";
        String secondUrl = "https://tok_pull_" + "Z".repeat(15_000) + "@host.example/cb";

        String shrinkageResult = SensitiveLogSanitizer.sanitize(firstHeader + outsideMarker + secondUrl);
        assertThat(shrinkageResult.length()).isLessThanOrEqualTo(SensitiveLogSanitizer.MAX_INPUT_LENGTH);
        assertThat(shrinkageResult).isEqualTo("Authorization: [REDACTED]... [TRUNCATED]");
        assertThat(shrinkageResult).doesNotContain("AAAAAA", "OUTSIDE_EXPORT_MARKER", "tok_pull_", "ZZZZZZ");

        // Consecutive secrets within normal bounds
        String multi = "Authorization: Bearer t1\nCookie: sid=t2\nhttps://u:p@h.test/?token=t3&env=dev | password=t4";
        String multiRes = SensitiveLogSanitizer.sanitize(multi);
        assertThat(multiRes)
                .doesNotContain("t1", "sid=t2", "u:p@", "t3", "t4")
                .contains("env=dev");

        // Exact limits (8_192, 8_193, 32_768, 32_769)
        String exactOutput = "k".repeat(8_192);
        assertThat(SensitiveLogSanitizer.sanitize(exactOutput)).isEqualTo(exactOutput);

        String overOutputByOne = "k".repeat(8_193);
        String overOutputRes = SensitiveLogSanitizer.sanitize(overOutputByOne);
        assertThat(overOutputRes.length()).isEqualTo(8_192);
        assertThat(overOutputRes).endsWith("... [TRUNCATED]");

        String exactScan = "m".repeat(32_768);
        assertThat(SensitiveLogSanitizer.sanitize(exactScan).length()).isEqualTo(8_192);

        String overScanByOne = "m".repeat(32_767) + "n?token=tail_tok";
        String overScanRes = SensitiveLogSanitizer.sanitize(overScanByOne);
        assertThat(overScanRes.length()).isEqualTo(8_192);
        assertThat(overScanRes).doesNotContain("tail_tok");
    }

    private static void assertTruncated(String output, String body) {
        assertThat(StandardCharsets.UTF_8.newEncoder().canEncode(output))
                .as("truncated output must contain no unpaired surrogate").isTrue();
        assertThat(output.length()).isLessThanOrEqualTo(SensitiveLogSanitizer.MAX_INPUT_LENGTH);
        assertThat(output).isEqualTo(body + SensitiveLogSanitizer.TRUNCATED_SUFFIX);
    }

    @Test
    void retainsCompletePairAtExportLimitMinusTwoAndBmpTextUpToExportLimit() {
        String inside = "u".repeat(EXPORT_LIMIT - 2) + PAIR;
        String bmp = "界".repeat(EXPORT_LIMIT);
        String tail = "v".repeat(100);
        assertTruncated(SensitiveLogSanitizer.sanitize(inside + tail), inside);
        assertTruncated(SensitiveLogSanitizer.sanitize(bmp + PAIR + tail), bmp);
        assertThat(SensitiveLogSanitizer.sanitize(bmp + PAIR)).isEqualTo(bmp + PAIR);
    }

    @Test
    void dropsEntirePairStartingAtExportLimitMinusOne() {
        String pad = "u".repeat(EXPORT_LIMIT - 1);
        assertTruncated(SensitiveLogSanitizer.sanitize(pad + PAIR + "v".repeat(100)), pad);
    }

    @Test
    void doesNotPullInLowSurrogateBeyondExportLimitAfterRedactionShrinksBody() {
        String secret = "Z".repeat(30);
        String pad = "u".repeat(EXPORT_LIMIT - 1 - secret.length());
        String input = secret + pad + PAIR + "v".repeat(100);
        assertTruncated(SensitiveLogSanitizer.sanitize(input, List.of(secret)), "[REDACTED]" + pad);
    }

    @Test
    void preservesUtf16AtFinalTruncationWhenMarkerExpandsBody() {
        String pad = "u".repeat(EXPORT_LIMIT - 1 - "[REDACTED]".length());
        String prefix = "Z" + pad + PAIR;
        String input = prefix + "v".repeat(SensitiveLogSanitizer.MAX_INPUT_LENGTH - prefix.length());
        assertTruncated(SensitiveLogSanitizer.sanitize(input, List.of("Z")), "[REDACTED]" + pad);
    }

    @Test
    void preservesGapsAndMergesAdjacentOrIntersectingKnownValues() {
        List<String> values = List.of("abc", "abc", "");
        assertThat(SensitiveLogSanitizer.sanitize("L|abc|R", values)).isEqualTo("L|[REDACTED]|R");
        assertThat(SensitiveLogSanitizer.sanitize("L|abc/abc|R", values)).isEqualTo("L|[REDACTED]/[REDACTED]|R");
        assertThat(SensitiveLogSanitizer.sanitize("L|abcabc|R", values)).isEqualTo("L|[REDACTED]|R");
        assertThat(SensitiveLogSanitizer.sanitize("L|abcde|R", List.of("cde", "abc"))).isEqualTo("L|[REDACTED]|R");
    }

    @Test
    void coversBothOverlappingOccurrencesOfOneValue() {
        assertThat(SensitiveLogSanitizer.sanitize("L|ababa|R", List.of("aba"))).isEqualTo("L|[REDACTED]|R");
    }

    @Test
    void joinsOverlapChainIntoOneMarker() {
        assertThat(SensitiveLogSanitizer.sanitize("L|abababa|R", List.of("aba", "aba")))
                .isEqualTo("L|[REDACTED]|R");
    }

    @Test
    void coversDenseOverlapsThroughLastUnit() {
        String value = "q".repeat(257);
        String input = "L|" + value.repeat(16) + "q|R";
        assertThat(SensitiveLogSanitizer.sanitize(input, List.of(value, value))).isEqualTo("L|[REDACTED]|R");
    }

    @Test
    void coversOverlapCrossingExportLimitWithoutPullingInTail() {
        String pad = "P".repeat(EXPORT_LIMIT - 5);
        // Shrink the pad so a missed unit at E - 1 would be visible before the suffix.
        String input = pad + "|ababa" + "v".repeat(100);
        assertTruncated(SensitiveLogSanitizer.sanitize(input, List.of(pad, "aba")), "[REDACTED]|[REDACTED]");
    }

    @Test
    void dropsSplitPairAtExportLimitMinusOneAfterMergingOverlaps() {
        String pad = "P".repeat(EXPORT_LIMIT - 8);
        String input = pad + "|ababa|" + PAIR + "v".repeat(100);
        assertTruncated(SensitiveLogSanitizer.sanitize(input, List.of(pad, "aba")), "[REDACTED]|[REDACTED]|");
    }

    private static void assertOverlapAtScanBoundary(int extra) {
        // The second "aba" bridges the first occurrence and the long value at index 6.
        String longValue = "a" + "Q".repeat(SensitiveLogSanitizer.MAX_SCAN_LENGTH - 7 + extra);
        String input = "L|abab" + longValue;
        assertThat(input.length()).isEqualTo(SensitiveLogSanitizer.MAX_SCAN_LENGTH + extra);
        assertTruncated(SensitiveLogSanitizer.sanitize(input, List.of("aba", longValue)), "L|[REDACTED]");
    }

    @Test
    void joinsOverlapsToValueEndingAtScanLimit() {
        assertOverlapAtScanBoundary(0);
    }

    @Test
    void joinsOverlapsToValueEndingOnePastScanLimit() {
        assertOverlapAtScanBoundary(1);
    }

    @Test
    void failsClosedWhenKnownSecretStartsInExportRegionAndExtendsPastScanBoundary() {
        // Case A: knownSecret starts at 0 and extends past MAX_SCAN_LENGTH (32,768)
        String hugeSecretA = "HUGE_A_" + "A".repeat(40_000) + "_END";
        String resA = SensitiveLogSanitizer.sanitize(hugeSecretA, List.of(hugeSecretA));
        assertThat(resA.length()).isLessThanOrEqualTo(SensitiveLogSanitizer.MAX_INPUT_LENGTH);
        assertThat(resA).isEqualTo("[REDACTED]... [TRUNCATED]").doesNotContain("HUGE_A_", "AAAAAA");

        // Case B: knownSecret starts inside the export region and extends past the scan window.
        String hugeSecretB = "BOUNDARY_B_" + "B".repeat(26_000) + "_END";
        String inputB = "p".repeat(8_160) + hugeSecretB;
        String resB = SensitiveLogSanitizer.sanitize(inputB, List.of(hugeSecretB));
        assertThat(resB.length()).isLessThanOrEqualTo(SensitiveLogSanitizer.MAX_INPUT_LENGTH);
        assertThat(resB).isEqualTo("p".repeat(8_160) + "[REDACTED]... [TRUNCATED]")
                .doesNotContain("BOUNDARY_B_", "BBBBBB");

        // Case C: knownSecret near MAX_SCAN_LENGTH (outside exportLimit)
        String hugeSecretC = "SCAN_EDGE_C_" + "C".repeat(5_000) + "_END";
        String inputC = "p".repeat(30_000) + hugeSecretC;
        String resC = SensitiveLogSanitizer.sanitize(inputC, List.of(hugeSecretC));
        assertThat(resC.length()).isLessThanOrEqualTo(SensitiveLogSanitizer.MAX_INPUT_LENGTH);
        assertThat(resC).doesNotContain("SCAN_EDGE_C_", "CCCCCC");

        // Case D: consecutive knownSecrets
        String firstD = "FIRST_D_" + "D".repeat(35_000) + "_END";
        String secondD = "SECOND_D_" + "E".repeat(10_000) + "_END";
        String resD = SensitiveLogSanitizer.sanitize(firstD + " " + secondD, List.of(firstD, secondD));
        assertThat(resD.length()).isLessThanOrEqualTo(SensitiveLogSanitizer.MAX_INPUT_LENGTH);
        assertThat(resD).isEqualTo("[REDACTED]... [TRUNCATED]")
                .doesNotContain("FIRST_D_", "SECOND_D_", "DDDDDD", "EEEEEE");

        // Case E: knownSecret starts after the export limit, with no pull-in.
        String afterExport = "AFTER_" + "F".repeat(100) + "_END";
        String resE = SensitiveLogSanitizer.sanitize("p".repeat(8_180) + afterExport, List.of(afterExport));
        assertThat(resE.length()).isEqualTo(SensitiveLogSanitizer.MAX_INPUT_LENGTH);
        assertThat(resE).doesNotContain("AFTER_", "FFFFFF");

        // Case F: long benign input without knownSecret
        String benign = "z".repeat(40_000);
        String resF = SensitiveLogSanitizer.sanitize(benign, List.of(hugeSecretA));
        assertThat(resF.length()).isEqualTo(SensitiveLogSanitizer.MAX_INPUT_LENGTH);
        assertThat(resF).doesNotContain("[REDACTED]").startsWith("z".repeat(100));

        // Exact scan-remaining boundary (idx = 8_160 < exportLimit, remaining = 24_608)
        String edgePad = "x".repeat(8_160);
        String exactFitSecret = "EXACT_FIT_\uD83D\uDD11/\"'\\_" + "E".repeat(24_591);
        assertThat(exactFitSecret.length()).isEqualTo(24_608);
        String exactFitRes = SensitiveLogSanitizer.sanitize(edgePad + exactFitSecret, List.of(exactFitSecret));
        assertThat(exactFitRes).isEqualTo(edgePad + "[REDACTED]... [TRUNCATED]");

        String overByOneSecret = exactFitSecret + "X";
        assertThat(overByOneSecret.length()).isEqualTo(24_609);
        String overByOneRes = SensitiveLogSanitizer.sanitize(edgePad + overByOneSecret, List.of(overByOneSecret));
        assertThat(overByOneRes).isEqualTo(edgePad + "[REDACTED]... [TRUNCATED]")
                .doesNotContain("EXACT_FIT_", "EEEEEE");
    }

    @Test
    void clipsKnownSecretMarkersAtExportLimitForExactScanFitsAndOneUnitOverruns() {
        record Boundary(int start, String fragment) {}
        int scanLimit = SensitiveLogSanitizer.MAX_SCAN_LENGTH;
        for (Boundary edge : List.of(
                new Boundary(EXPORT_LIMIT - 2, "[R"),
                new Boundary(EXPORT_LIMIT - 1, "["),
                new Boundary(EXPORT_LIMIT, ""),
                new Boundary(EXPORT_LIMIT + 1, ""),
                new Boundary(scanLimit - 1, ""))) {
            int remaining = scanLimit - edge.start();
            for (int extra : List.of(0, 1)) {
                String secret = "Z".repeat(remaining + extra);
                String input = "x".repeat(edge.start()) + secret;
                assertThat(input.indexOf(secret)).isEqualTo(edge.start());
                assertThat(secret.length()).isEqualTo(remaining + extra);
                assertThat(input.length()).isEqualTo(scanLimit + extra);

                String output = SensitiveLogSanitizer.sanitize(input, List.of(secret));
                String padding = "x".repeat(Math.min(edge.start(), EXPORT_LIMIT));
                assertThat(output).as("start=%d, extra=%d", edge.start(), extra)
                        .hasSize(SensitiveLogSanitizer.MAX_INPUT_LENGTH)
                        .endsWith(SensitiveLogSanitizer.TRUNCATED_SUFFIX)
                        .isEqualTo(padding + edge.fragment() + SensitiveLogSanitizer.TRUNCATED_SUFFIX);
            }
        }
    }
}
