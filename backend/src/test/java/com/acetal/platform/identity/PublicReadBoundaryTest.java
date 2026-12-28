package com.acetal.platform.identity;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

import com.acetal.platform.common.AuditPort;
import com.acetal.platform.common.AuthenticationPolicyWriteLock;
import com.acetal.platform.identity.api.EffectiveAuthenticationPolicyPort;
import com.acetal.platform.identity.api.RequestAuthorizationContext;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

class PublicReadBoundaryTest {

    @Test
    void publicBrandingAssetsBypassAuthorityFilterAndRevisionHeader() {
        var filter =
                new CurrentAuthorityFilter(
                        mock(JdbcClient.class),
                        mock(EffectiveAuthenticationPolicyPort.class),
                        mock(AuthenticationPolicyWriteLock.class),
                        mock(TransactionTemplate.class),
                        mock(RolePreviewContextService.class));

        String assetPath = "/api/public/branding/assets/" + UUID.randomUUID();
        var getAsset = new MockHttpServletRequest("GET", assetPath);
        assertTrue(filter.shouldNotFilter(getAsset));

        var headAsset = new MockHttpServletRequest("HEAD", assetPath);
        assertTrue(filter.shouldNotFilter(headAsset));

        var postAsset = new MockHttpServletRequest("POST", assetPath);
        assertFalse(filter.shouldNotFilter(postAsset));

        var traversal =
                new MockHttpServletRequest("GET", "/api/public/branding/assets/../platform/users");
        assertFalse(filter.shouldNotFilter(traversal));

        var protectedApi = new MockHttpServletRequest("GET", "/api/platform/settings/branding");
        assertFalse(filter.shouldNotFilter(protectedApi));
    }

    @Test
    void enforceRequestBoundaryAllowsPublicBrandingAssetWithoutRevisionHeader() {
        var service =
                new RolePreviewContextService(mock(JdbcClient.class), mock(AuditPort.class));
        var context =
                new RequestAuthorizationContext(
                        "admin",
                        UUID.randomUUID(),
                        UUID.randomUUID().toString(),
                        Set.of(),
                        Set.of(),
                        Map.of(),
                        Set.of(),
                        Set.of(),
                        Map.of(),
                        UUID.randomUUID().toString(),
                        null,
                        true,
                        null);

        var assetRequest =
                new MockHttpServletRequest(
                        "GET", "/api/public/branding/assets/" + UUID.randomUUID());
        assertDoesNotThrow(() -> service.enforceRequestBoundary(assetRequest, context));

        var protectedRequest = new MockHttpServletRequest("GET", "/api/platform/settings/branding");
        ResponseStatusException rejected =
                assertThrows(
                        ResponseStatusException.class,
                        () -> service.enforceRequestBoundary(protectedRequest, context));
        assertEquals(409, rejected.getStatusCode().value());
        assertEquals("authorizationContextChanged", rejected.getReason());
    }
}
