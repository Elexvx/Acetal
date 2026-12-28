package com.acetal.platform.identity;

import static org.mockito.Mockito.mock;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import tools.jackson.databind.ObjectMapper;

class AccountLayoutSettingsControllerTest {
    private final AccountLayoutSettingsService service =
            new AccountLayoutSettingsService(
                    new AccountLayoutSettingsRepository(mock(JdbcClient.class)),
                    new ObjectMapper());
    private final MockMvc mvc =
            MockMvcBuilders.standaloneSetup(new AccountLayoutSettingsController(service)).build();

    @Test
    void nullArrayAndMalformedJsonBodiesAreRejectedAsBadRequests() throws Exception {
        for (String body : List.of("null", "[]", "not-json")) {
            mvc.perform(
                            put("/api/account/layout-settings")
                                    .principal(
                                            UsernamePasswordAuthenticationToken.authenticated(
                                                    "alice", "fixture", List.of()))
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(body))
                    .andExpect(status().isBadRequest());
        }
    }
}
