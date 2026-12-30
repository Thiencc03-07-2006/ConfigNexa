package com.envsync.common;

/**
 * Pure validation helper for F02 pagination parameters.
 *
 * <p>Does not hardcode product-level pagination defaults or global maximums while OQ-5 remains OPEN;
 * callers must supply an explicit {@link PaginationConfig}.
 */
public final class PaginationValidator {

    private PaginationValidator() {}

    /**
     * Explicit caller-supplied pagination bounds (product-wide NFRs remain deferred to OQ-5).
     */
    public record PaginationConfig(int defaultPage, int defaultSize, int maxSize) {
        public PaginationConfig {
            if (defaultPage < 0) {
                throw new InvalidPaginationException("defaultPage must be >= 0");
            }
            if (defaultSize <= 0) {
                throw new InvalidPaginationException("defaultSize must be > 0");
            }
            if (maxSize < defaultSize) {
                throw new InvalidPaginationException("maxSize must be >= defaultSize");
            }
        }
    }

    /**
     * Validated pagination parameters with safe 64-bit SQL offset calculation.
     */
    public record PageRequest(int page, int size) {
        public long offset() {
            return (long) page * (long) size;
        }
    }

    /**
     * Deterministic validation failure for invalid pagination inputs or configuration.
     */
    public static final class InvalidPaginationException extends IllegalArgumentException {
        public InvalidPaginationException(String message) {
            super(message);
        }
    }

    /**
     * Validates nullable {@code page} and {@code size} against an explicit {@link PaginationConfig}.
     */
    public static PageRequest validate(Integer page, Integer size, PaginationConfig config) {
        if (config == null) {
            throw new InvalidPaginationException("PaginationConfig must not be null");
        }

        int resolvedPage = page == null ? config.defaultPage() : page;
        int resolvedSize = size == null ? config.defaultSize() : size;

        if (resolvedPage < 0) {
            throw new InvalidPaginationException("page must be >= 0");
        }
        if (resolvedSize <= 0) {
            throw new InvalidPaginationException("size must be > 0");
        }
        if (resolvedSize > config.maxSize()) {
            throw new InvalidPaginationException(
                    "size must be <= configured maxSize (" + config.maxSize() + ")");
        }

        return new PageRequest(resolvedPage, resolvedSize);
    }
}
