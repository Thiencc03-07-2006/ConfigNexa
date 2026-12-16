package com.envsync;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest(properties = {
    "spring.autoconfigure.exclude="
        + "org.springframework.boot.jdbc.autoconfigure.DataSourceAutoConfiguration,"
        + "org.springframework.boot.flyway.autoconfigure.FlywayAutoConfiguration,"
        + "org.springframework.boot.jdbc.autoconfigure.JdbcTemplateAutoConfiguration,"
        + "org.springframework.boot.jdbc.autoconfigure.DataSourceTransactionManagerAutoConfiguration",
    "management.health.db.enabled=false",
    "management.endpoint.health.group.readiness.include=readinessState"
})
@AutoConfigureMockMvc
@ExtendWith(OutputCaptureExtension.class)
class FoundationSecurityWebTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void healthProbeEndpointsArePublicWithoutDetails() throws Exception {
        mockMvc.perform(get("/actuator/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"))
                .andExpect(jsonPath("$.components").doesNotExist());

        mockMvc.perform(get("/actuator/health/liveness"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"))
                .andExpect(jsonPath("$.components").doesNotExist());

        mockMvc.perform(get("/actuator/health/readiness"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"))
                .andExpect(jsonPath("$.components").doesNotExist());
    }

    @Test
    void sensitiveActuatorAndUnknownRoutesAreDeniedWithoutLeakingInternals() throws Exception {
        List<String> paths = List.of(
                "/actuator/env",
                "/actuator/beans",
                "/actuator/heapdump",
                "/actuator/configprops",
                "/",
                "/random-unknown-path");

        for (String path : paths) {
            MvcResult result = mockMvc.perform(get(path)).andReturn();
            int status = result.getResponse().getStatus();
            String body = result.getResponse().getContentAsString();

            assertThat(status)
                    .as("Expected %s to be forbidden (403) by deny-by-default security", path)
                    .isEqualTo(403);
            assertThat(body)
                    .doesNotContain("Exception", "java.", "org.springframework", "jdbc:", "SELECT ");
        }
    }

    @Test
    void errorResponseUsesMinimalJsonWithoutWhitelabelOrStackTrace() throws Exception {
        MvcResult result = mockMvc.perform(get("/actuator/env")).andReturn();
        assertThat(result.getResponse().getStatus()).isEqualTo(403);
        assertThat(result.getResponse().getContentType()).startsWith("application/json");
        assertThat(result.getResponse().getContentAsString())
                .contains("\"status\":403")
                .contains("\"error\":\"Forbidden\"");
    }

    @Test
    void startupDoesNotEmitGeneratedSecurityPassword(CapturedOutput output) {
        assertThat(output.getOut() + output.getErr())
                .doesNotContain("Using generated security password");
    }
}
