package com.envsync.audit;

/**
 * Prototype port for publishing F14 audit events.
 *
 * <p><strong>Prototype notice:</strong> No database implementation, durability, retention,
 * or tamper-resistance guarantee is defined until OQ-7 and OQ-15 are resolved.
 */
@FunctionalInterface
public interface AuditEventPublisher {

    void publish(AuditEvent event);
}
