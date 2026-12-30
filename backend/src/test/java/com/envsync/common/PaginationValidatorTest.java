package com.envsync.common;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.envsync.common.PaginationValidator.InvalidPaginationException;
import com.envsync.common.PaginationValidator.PageRequest;
import com.envsync.common.PaginationValidator.PaginationConfig;
import org.junit.jupiter.api.Test;

class PaginationValidatorTest {

    private static final PaginationConfig TEST_CONFIG = new PaginationConfig(0, 20, 100);

    @Test
    void usesConfiguredDefaultsWhenInputsAreNull() {
        PageRequest request = PaginationValidator.validate(null, null, TEST_CONFIG);

        assertThat(request.page()).isZero();
        assertThat(request.size()).isEqualTo(20);
        assertThat(request.offset()).isZero();
    }

    @Test
    void acceptsZeroPageAndMaximumAllowedSize() {
        PageRequest request = PaginationValidator.validate(0, 100, TEST_CONFIG);

        assertThat(request.page()).isZero();
        assertThat(request.size()).isEqualTo(100);
        assertThat(request.offset()).isZero();

        PageRequest pageTwo = PaginationValidator.validate(2, 50, TEST_CONFIG);
        assertThat(pageTwo.offset()).isEqualTo(100L);
    }

    @Test
    void rejectsNegativePageZeroSizeNegativeSizeAndExceedingMaxSize() {
        assertThatThrownBy(() -> PaginationValidator.validate(-1, 20, TEST_CONFIG))
                .isInstanceOf(InvalidPaginationException.class)
                .hasMessageContaining("page");

        assertThatThrownBy(() -> PaginationValidator.validate(0, 0, TEST_CONFIG))
                .isInstanceOf(InvalidPaginationException.class)
                .hasMessageContaining("size");

        assertThatThrownBy(() -> PaginationValidator.validate(0, -5, TEST_CONFIG))
                .isInstanceOf(InvalidPaginationException.class)
                .hasMessageContaining("size");

        assertThatThrownBy(() -> PaginationValidator.validate(0, 101, TEST_CONFIG))
                .isInstanceOf(InvalidPaginationException.class)
                .hasMessageContaining("maxSize");
    }

    @Test
    void rejectsMissingOrInvalidConfiguration() {
        assertThatThrownBy(() -> PaginationValidator.validate(0, 10, null))
                .isInstanceOf(InvalidPaginationException.class)
                .hasMessageContaining("PaginationConfig");

        assertThatThrownBy(() -> new PaginationConfig(-1, 10, 50))
                .isInstanceOf(InvalidPaginationException.class);

        assertThatThrownBy(() -> new PaginationConfig(0, 0, 50))
                .isInstanceOf(InvalidPaginationException.class);

        assertThatThrownBy(() -> new PaginationConfig(0, 25, 20))
                .isInstanceOf(InvalidPaginationException.class);
    }
}
