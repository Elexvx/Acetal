package com.acetal.platform.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

class AccountLayoutSettingsServiceTest {
    private final AccountLayoutSettingsRepository repository =
            mock(AccountLayoutSettingsRepository.class);
    private final ObjectMapper mapper = new ObjectMapper();
    private final AccountLayoutSettingsService service =
            new AccountLayoutSettingsService(repository, mapper);

    @Test
    void readReturnsNullWhenUserHasNoSavedLayoutSettings() {
        when(repository.find("alice"))
                .thenReturn(Optional.of(new AccountLayoutSettingsRepository.Stored(null)));

        var response = service.read("alice");

        assertThat(response.settings()).isNull();
    }

    @Test
    void saveNormalizesAndPersistsOnlyForCurrentActor() {
        when(repository.save(eq("alice"), any())).thenReturn(true);

        var input =
                new AccountLayoutSettingsService.LayoutSettingsPayload(
                        true, "mix", "Fixed", true, false, "group", true, "#722ED1", true, null,
                        false, null, false);

        var response = service.save("alice", input);

        assertThat(response.settings().dark()).isTrue();
        assertThat(response.settings().layout()).isEqualTo("mix");
        assertThat(response.settings().contentWidth()).isEqualTo("Fixed");
        assertThat(response.settings().splitMenus()).isTrue();
        assertThat(response.settings().colorPrimary()).isEqualTo("#722ED1");
        assertThat(response.settings().footerRender()).isFalse();
        assertThat(response.settings().menuHeaderRender()).isFalse();
        verify(repository).save(eq("alice"), any());
    }

    @Test
    void saveRejectsInvalidLayoutOrColorPrimary() {
        var invalidLayout =
                new AccountLayoutSettingsService.LayoutSettingsPayload(
                        false, "invalid", "Fluid", false, true, "sub", false, "#1677ff", false,
                        null, false, null, null);
        assertThatThrownBy(() -> service.save("alice", invalidLayout))
                .isInstanceOf(ResponseStatusException.class)
                .extracting(error -> ((ResponseStatusException) error).getStatusCode())
                .isEqualTo(HttpStatus.BAD_REQUEST);

        var invalidColor =
                new AccountLayoutSettingsService.LayoutSettingsPayload(
                        false, "side", "Fluid", false, true, "sub", false, "red", false, null,
                        false, null, null);
        assertThatThrownBy(() -> service.save("alice", invalidColor))
                .isInstanceOf(ResponseStatusException.class)
                .extracting(error -> ((ResponseStatusException) error).getStatusCode())
                .isEqualTo(HttpStatus.BAD_REQUEST);
    }

    @Test
    void resetClearsCurrentActorLayoutSettings() {
        when(repository.save("alice", null)).thenReturn(true);

        var response = service.reset("alice");

        assertThat(response.settings()).isNull();
        verify(repository).save("alice", null);
    }
}
