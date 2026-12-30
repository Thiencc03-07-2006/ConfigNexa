package com.envsync.audit;

import java.time.Instant;
import java.util.Map;
import java.util.Objects;

/**
 * Minimal prototype DTO for F14 audit events.
 *
 * <p><strong>Prototype notice:</strong> Persistence schema, event taxonomy, retention, and
 * append-only/immutability guarantees remain undecided pending OQ-7 and OQ-15.
 *
 * <p><strong>Top-level identifier contract:</strong> {@code actorId}, {@code targetType},
 * {@code targetId}, and {@code correlationId} must be non-sensitive opaque identifiers (such as
 * UUIDs or internal resource IDs). They must never contain passwords, tokens, credentials,
 * secrets, or raw sensitive data. Callers are solely responsible for supplying non-sensitive
 * opaque identifiers; {@link AuditMetadataSanitizer} sanitizes {@code metadata} only and does
 * not substitute for this top-level identifier contract.
 *
 * @param eventId non-blank unique event identifier
 * @param occurredAt non-null UTC event timestamp
 * @param actorId opaque non-sensitive actor identifier (nullable for pre-auth events)
 * @param action non-blank action identifier
 * @param targetType opaque non-sensitive target type identifier
 * @param targetId opaque non-sensitive target identifier
 * @param correlationId opaque non-sensitive request/operation correlation identifier
 * @param outcome non-blank outcome label
 * @param metadata optional metadata map, defensively sanitized via {@link AuditMetadataSanitizer}
 */
public record AuditEvent(
        String eventId,
        Instant occurredAt,
        String actorId,
        String action,
        String targetType,
        String targetId,
        String correlationId,
        String outcome,
        Map<String, Object> metadata) {

    public AuditEvent {
        eventId = requireNonBlank(eventId, "eventId");
        occurredAt = Objects.requireNonNull(occurredAt, "occurredAt must not be null");
        action = requireNonBlank(action, "action");
        outcome = requireNonBlank(outcome, "outcome");
        metadata = AuditMetadataSanitizer.sanitize(metadata);
    }

    private static String requireNonBlank(String value, String fieldName) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException(fieldName + " must not be blank");
        }
        return value;
    }
}
