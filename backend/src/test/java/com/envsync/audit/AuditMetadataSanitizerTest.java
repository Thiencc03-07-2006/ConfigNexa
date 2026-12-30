package com.envsync.audit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class AuditMetadataSanitizerTest {

    @Test
    void keepsCompleteCharactersAtMetadataBoundaries() {
        String pair = Character.toString(0x1F600);
        String ascii = "a".repeat(256);
        String endsWithPair = "a".repeat(254) + pair;
        String suffix = "... [TRUNCATED]";
        for (var fixture : Map.of(
                "a".repeat(255), "a".repeat(255),
                ascii, ascii,
                ascii + "a", ascii + suffix,
                endsWithPair, endsWithPair,
                endsWithPair + "a", endsWithPair + suffix,
                ascii + pair, ascii + suffix,
                pair + ascii, pair + "a".repeat(254) + suffix).entrySet()) {
            String input = fixture.getKey();
            String expected = fixture.getValue();
            assertThat(AuditMetadataSanitizer.sanitize(Map.of(input, input, "count", 2)))
                    .isEqualTo(Map.of(expected, expected, "count", 2));
        }
    }

    @Test
    void omitsCrossingSurrogatePairFromMetadataKeyAndValue() {
        String prefix = "a".repeat(255);
        String input = prefix + Character.toString(0x1F600);
        var entry = AuditMetadataSanitizer.sanitize(Map.of(input, input)).entrySet().iterator().next();
        for (String output : List.of(entry.getKey(), (String) entry.getValue())) {
            assertThat(output).hasSize(270).isEqualTo(prefix + "... [TRUNCATED]");
            assertThat(output.codePoints().anyMatch(cp -> cp >= 0xD800 && cp <= 0xDFFF)).isFalse();
        }
    }

    @Test
    void filtersCredentialNamesInAuditEventWithoutChangingOpaqueIds() {
        AuditEvent event = new AuditEvent(
                "evt-2", Instant.EPOCH, "usr-2", "READ", "RESOURCE", "res-2", "corr-2", "SUCCESS",
                Map.of("credential", "opaque-A", "credentials", "opaque-B", "region", "west"));

        assertThat(event.actorId()).isEqualTo("usr-2");
        assertThat(event.targetType()).isEqualTo("RESOURCE");
        assertThat(event.targetId()).isEqualTo("res-2");
        assertThat(event.correlationId()).isEqualTo("corr-2");
        assertThat(event.metadata()).isEqualTo(Map.of(
                "credential", "[REDACTED]", "credentials", "[REDACTED]", "region", "west"));
    }

    @Test
    void filtersNestedCredentialNamesIgnoringCase() {
        var nested = Map.of("CreDential", "opaque-C", "CREDENTIALS", List.of("opaque-D"), "count", 2);
        var result = AuditMetadataSanitizer.sanitize(Map.of("items", List.of(nested)));

        assertThat(result).isEqualTo(Map.of("items", List.of(Map.of(
                "CreDential", "[REDACTED]", "CREDENTIALS", "[REDACTED]", "count", 2))));
    }

    @Test
    void preservesCredentialLookalikesAndAuditOnlyRestrictions() {
        var result = AuditMetadataSanitizer.sanitize(Map.of(
                "credentialCount", 3, "credentials_enabled", true, "key-name", "A",
                "body", "B", "plaintext", "C", "value", "D"));
        assertThat(result).isEqualTo(Map.of(
                "credentialCount", 3, "credentials_enabled", true, "key-name", "[REDACTED]",
                "body", "[REDACTED]", "plaintext", "[REDACTED]", "value", "[REDACTED]"));
    }

    @Test
    void redactsApiKeySplitAtMetadataKeyBoundary() {
        String prefix = "x".repeat(256 - 3);
        var result = AuditMetadataSanitizer.sanitize(Map.of(prefix + "API-Key_diagnostic_field", "opaque-A"));

        String exported = result.keySet().iterator().next();
        assertThat(exported).hasSize(271).isEqualTo(prefix + "API... [TRUNCATED]");
        assertThat(result.get(exported)).isEqualTo("[REDACTED]");
    }

    @Test
    void redactsNestedRecoveryCodeBeyondExportedKey() {
        String prefix = "界".repeat(256);
        String key = prefix + "x".repeat(512 - prefix.length() - 5) + "Recovery-Code";
        var nested = Map.of(key, "opaque-B", "environment", "DEV");
        var result = AuditMetadataSanitizer.sanitize(Map.of("items", List.of(nested)));

        var items = (List<?>) result.get("items");
        var fields = (Map<?, ?>) items.get(0);
        assertThat(fields.get(prefix + "... [TRUNCATED]")).isEqualTo("[REDACTED]");
        assertThat(fields.get("environment")).isEqualTo("DEV");
        assertThat(fields).hasSize(2);
    }

    @Test
    void preservesLongBenignMetadataAndSensitivePrefixes() {
        String prefix = "p".repeat(256);
        String withinLimit = "q".repeat(256 - 7) + "api_key";
        var result = AuditMetadataSanitizer.sanitize(Map.of(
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
        for (int i = 0; i <= 32; i++) {
            many.put("k" + i, i);
        }
        var result = AuditMetadataSanitizer.sanitize(Map.of("map", many, "list", List.copyOf(many.values())));
        var map = (Map<?, ?>) result.get("map");
        var list = (List<?>) result.get("list");
        assertThat(map).hasSize(33);
        assertThat(map.get("_truncatedEntries")).isEqualTo("[entry limit reached]");
        assertThat(list).hasSize(33);
        assertThat(list.get(32)).isEqualTo("[entry limit reached]");
    }

    @Test
    void redactsSensitiveFieldsKeyNameAndRawBodiesDefensivelyInAuditEvent() {
        Map<String, Object> raw = new LinkedHashMap<>();
        raw.put("environment", "DEV");
        raw.put("key_name", "DATABASE_PASSWORD");
        raw.put("secretValue", "super-secret");
        raw.put("ciphertext", "cnx:v1:abc");
        raw.put("access_token", "tok_123");
        raw.put("request_body", "{\"password\":\"pw\"}");
        raw.put("note", "Authorization: Bearer inline-tok");

        AuditEvent event = new AuditEvent(
                "evt-1",
                Instant.parse("2026-12-28T02:00:00Z"),
                "usr-1",
                "PROTOTYPE_ACTION",
                "ENVIRONMENT",
                "env-1",
                "corr-1",
                "SUCCESS",
                raw);

        assertThat(event.metadata().get("environment")).isEqualTo("DEV");
        assertThat(event.metadata().get("key_name")).isEqualTo("[REDACTED]");
        assertThat(event.metadata().get("secretValue")).isEqualTo("[REDACTED]");
        assertThat(event.metadata().get("ciphertext")).isEqualTo("[REDACTED]");
        assertThat(event.metadata().get("access_token")).isEqualTo("[REDACTED]");
        assertThat(event.metadata().get("request_body")).isEqualTo("[REDACTED]");
        assertThat(event.metadata().get("note")).isEqualTo("Authorization: [REDACTED]");

        AuditEventPublisher publisher = published -> assertThat(published).isSameAs(event);
        publisher.publish(event);
    }

    @Test
    void handlesNullMalformedCyclicAndOversizedMetadataSafely() {
        assertThat(AuditMetadataSanitizer.sanitize(null)).isEmpty();
        assertThat(AuditMetadataSanitizer.sanitize(Map.of())).isEmpty();

        Map<String, Object> deep = new LinkedHashMap<>();
        deep.put("l1", Map.of("l2", Map.of("l3", Map.of("l4", "too-deep"))));
        deep.put("self", deep);
        deep.put("oversized", "v".repeat(400));
        deep.put("list", List.of("ok", "{\"password\":\"unclosed"));

        Map<String, Object> sanitized = AuditMetadataSanitizer.sanitize(deep);

        assertThat(sanitized.get("self")).isEqualTo(Map.of("_cyclic", "[cyclic reference]"));
        assertThat(String.valueOf(sanitized.get("oversized"))).endsWith("... [TRUNCATED]");

        @SuppressWarnings("unchecked")
        Map<String, Object> l1 = (Map<String, Object>) sanitized.get("l1");
        @SuppressWarnings("unchecked")
        Map<String, Object> l2 = (Map<String, Object>) l1.get("l2");
        assertThat(l2.get("l3")).isEqualTo(Map.of("_truncated", "[depth limit reached]"));

        assertThatThrownBy(() -> new AuditEvent(
                " ",
                Instant.now(),
                "usr-1",
                "ACT",
                "T",
                "1",
                "c",
                "SUCCESS",
                null)).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void boundsOversizedEntryCounts() {
        Map<String, Object> many = new LinkedHashMap<>();
        for (int i = 0; i < 40; i++) {
            many.put("k" + i, i);
        }

        Map<String, Object> sanitized = AuditMetadataSanitizer.sanitize(many);
        assertThat(sanitized).containsEntry("_truncatedEntries", "[entry limit reached]");
        assertThat(sanitized.size()).isEqualTo(AuditMetadataSanitizer.MAX_ENTRIES + 1);
    }

    @Test
    void redactsApiKeyAndRecoveryCodeKeyVariantsAndPreservesBenignKeys() {
        Map<String, Object> raw = new LinkedHashMap<>();
        raw.put("x-api-key", "k1");
        raw.put("x_api_key", "k2");
        raw.put("service_api_key", "k3");
        raw.put("apikey", "k4");
        raw.put("api_key", "k5");
        raw.put("project_recovery_code", "r1");
        raw.put("recovery-code", "r2");
        raw.put("recoveryCode", "r3");
        raw.put("max_tokens", 256);
        raw.put("apiVersion", "v1");
        raw.put("nested", Map.of("backup_recovery_code", "r4", "environment", "PROD"));

        Map<String, Object> sanitized = AuditMetadataSanitizer.sanitize(raw);

        for (String key : List.of(
                "x-api-key",
                "x_api_key",
                "service_api_key",
                "apikey",
                "api_key",
                "project_recovery_code",
                "recovery-code",
                "recoveryCode",
                "max_tokens")) {
            assertThat(sanitized.get(key)).isEqualTo("[REDACTED]");
        }
        assertThat(sanitized.get("apiVersion")).isEqualTo("v1");

        @SuppressWarnings("unchecked")
        Map<String, Object> nested = (Map<String, Object>) sanitized.get("nested");
        assertThat(nested.get("backup_recovery_code")).isEqualTo("[REDACTED]");
        assertThat(nested.get("environment")).isEqualTo("PROD");
    }
}
