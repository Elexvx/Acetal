package com.acetal.platform.plugins;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.acetal.platform.common.AdministrationPort;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

class PluginMarketplaceServiceTest {
    private HttpServer server;

    @AfterEach
    void tearDown() {
        if (server != null) {
            server.stop(0);
            server = null;
        }
    }

    @Test
    void returnsUnconfiguredCatalogAndRejectsDownloadWhenRegistryUrlIsBlank() {
        PluginRuntime runtime = mock(PluginRuntime.class);
        AdministrationPort guard = mock(AdministrationPort.class);
        when(guard.hasGlobal(eq("admin"), anyString())).thenReturn(true);
        when(runtime.lifecycleBlockReason()).thenReturn(null);

        PluginMarketplaceService service =
                new PluginMarketplaceService(
                        runtime, guard, new ObjectMapper(), "", 5000, 60000, 60, false);

        var view = service.catalog("admin", false);
        assertFalse(view.configured());
        assertEquals("", view.registryUrl());
        assertNull(view.error());
        assertTrue(view.lifecycleChangesAllowed());
        assertTrue(view.plugins().isEmpty());

        ResponseStatusException error =
                assertThrows(
                        ResponseStatusException.class, () -> service.download("admin", "feedback"));
        assertEquals(HttpStatus.BAD_REQUEST, error.getStatusCode());
        assertEquals("marketplaceNotConfigured", error.getReason());
    }

    @Test
    void rejectsNonHttpsRemoteRegistryWhenInsecureHttpIsDisabled() {
        PluginRuntime runtime = mock(PluginRuntime.class);
        AdministrationPort guard = mock(AdministrationPort.class);
        when(runtime.lifecycleBlockReason()).thenReturn(null);

        String insecureRemote = "http" + "://192.0.2.1/catalog.json";
        PluginMarketplaceService service =
                new PluginMarketplaceService(
                        runtime, guard, new ObjectMapper(), insecureRemote, 5000, 60000, 60, false);

        var view = service.catalog("admin", false);
        assertTrue(view.configured());
        assertEquals("marketplaceHttpsRequired", view.error());
        assertTrue(view.plugins().isEmpty());
    }

    @Test
    void fetchesCachesAndRefreshesCatalogFromLoopbackServer() throws IOException {
        AtomicInteger requests = new AtomicInteger();
        byte[] pkgBytes = "fake-plugin-zip-payload".getBytes(StandardCharsets.UTF_8);
        String digest = PluginArchive.digest(pkgBytes);
        String catalogJson =
                """
                {
                  "formatVersion": 1,
                  "generatedAt": "2026-12-27T00:00:00Z",
                  "plugins": [
                    {
                      "id": "feedback",
                      "name": "Feedback",
                      "version": "1.0.0",
                      "description": "User feedback module",
                      "category": "optional",
                      "dependencies": [],
                      "downloadUrl": "packages/feedback-1.0.0.acetal-plugin.zip",
                      "sha256": "%s",
                      "sizeBytes": %d
                    }
                  ]
                }
                """
                        .formatted(digest, pkgBytes.length);

        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext(
                "/catalog.json",
                exchange -> {
                    requests.incrementAndGet();
                    byte[] body = catalogJson.getBytes(StandardCharsets.UTF_8);
                    exchange.getResponseHeaders().add("Content-Type", "application/json");
                    exchange.sendResponseHeaders(200, body.length);
                    exchange.getResponseBody().write(body);
                    exchange.close();
                });
        server.start();

        PluginRuntime runtime = mock(PluginRuntime.class);
        AdministrationPort guard = mock(AdministrationPort.class);
        when(runtime.lifecycleBlockReason()).thenReturn(null);
        when(runtime.views()).thenReturn(List.of());
        when(runtime.isCorePlugin(anyString())).thenReturn(false);

        String url = "http://127.0.0.1:" + server.getAddress().getPort() + "/catalog.json";
        PluginMarketplaceService service =
                new PluginMarketplaceService(
                        runtime, guard, new ObjectMapper(), url, 5000, 60000, 60, false);

        var first = service.catalog("admin", false);
        assertTrue(first.configured());
        assertNull(first.error());
        assertEquals(1, first.plugins().size());
        assertEquals("feedback", first.plugins().getFirst().id());
        assertFalse(first.plugins().getFirst().downloaded());
        assertEquals(1, requests.get());

        // Cached second call should not hit HTTP server
        service.catalog("admin", false);
        assertEquals(1, requests.get());

        // Refresh bypasses cache
        service.catalog("admin", true);
        assertEquals(2, requests.get());
    }

    @Test
    void downloadsTransitiveDependenciesInTopologicalOrderAndVerifiesDigest() throws Exception {
        byte[] corePkg = "payment-core-bytes".getBytes(StandardCharsets.UTF_8);
        byte[] alipayPkg = "alipay-pay-bytes".getBytes(StandardCharsets.UTF_8);
        String coreDigest = PluginArchive.digest(corePkg);
        String alipayDigest = PluginArchive.digest(alipayPkg);
        String catalogJson =
                """
                {
                  "formatVersion": 1,
                  "generatedAt": "2026-12-27T00:00:00Z",
                  "plugins": [
                    {
                      "id": "payment-core",
                      "name": "Payment Core",
                      "version": "1.0.0",
                      "description": "Payment core",
                      "category": "optional",
                      "dependencies": ["platform", "directory"],
                      "downloadUrl": "packages/payment-core-1.0.0.acetal-plugin.zip",
                      "sha256": "%s",
                      "sizeBytes": %d
                    },
                    {
                      "id": "alipay-pay",
                      "name": "Alipay",
                      "version": "1.0.0",
                      "description": "Alipay provider",
                      "category": "optional",
                      "dependencies": ["payment-core"],
                      "downloadUrl": "packages/alipay-pay-1.0.0.acetal-plugin.zip",
                      "sha256": "%s",
                      "sizeBytes": %d
                    }
                  ]
                }
                """
                        .formatted(coreDigest, corePkg.length, alipayDigest, alipayPkg.length);

        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext(
                "/catalog.json",
                exchange -> {
                    byte[] body = catalogJson.getBytes(StandardCharsets.UTF_8);
                    exchange.sendResponseHeaders(200, body.length);
                    exchange.getResponseBody().write(body);
                    exchange.close();
                });
        server.createContext(
                "/packages/payment-core-1.0.0.acetal-plugin.zip",
                exchange -> {
                    exchange.sendResponseHeaders(200, corePkg.length);
                    exchange.getResponseBody().write(corePkg);
                    exchange.close();
                });
        server.createContext(
                "/packages/alipay-pay-1.0.0.acetal-plugin.zip",
                exchange -> {
                    exchange.sendResponseHeaders(200, alipayPkg.length);
                    exchange.getResponseBody().write(alipayPkg);
                    exchange.close();
                });
        server.start();

        PluginRuntime runtime = mock(PluginRuntime.class);
        AdministrationPort guard = mock(AdministrationPort.class);
        when(guard.hasGlobal(eq("admin"), anyString())).thenReturn(true);
        when(runtime.views()).thenReturn(List.of());
        when(runtime.isCoreModule("platform")).thenReturn(true);
        when(runtime.isCoreModule("directory")).thenReturn(true);

        List<String> importedDigests = new ArrayList<>();
        when(runtime.importPackage(eq("admin"), any(byte[].class)))
                .thenAnswer(
                        invocation -> {
                            byte[] bytes = invocation.getArgument(1);
                            importedDigests.add(PluginArchive.digest(bytes));
                            return List.of();
                        });

        String url = "http://127.0.0.1:" + server.getAddress().getPort() + "/catalog.json";
        PluginMarketplaceService service =
                new PluginMarketplaceService(
                        runtime, guard, new ObjectMapper(), url, 5000, 60000, 60, false);

        var result = service.download("admin", "alipay-pay");
        assertEquals("alipay-pay", result.moduleId());
        assertEquals(List.of("payment-core", "alipay-pay"), result.downloaded());
        assertEquals(List.of(coreDigest, alipayDigest), importedDigests);
    }

    @Test
    void rejectsDownloadWhenSha256DoesNotMatchCatalog() throws Exception {
        byte[] tamperedPkg = "tampered-payload".getBytes(StandardCharsets.UTF_8);
        String expectedDigest = "a".repeat(64);
        String catalogJson =
                """
                {
                  "formatVersion": 1,
                  "generatedAt": "2026-12-27T00:00:00Z",
                  "plugins": [
                    {
                      "id": "feedback",
                      "name": "Feedback",
                      "version": "1.0.0",
                      "description": "Feedback",
                      "category": "optional",
                      "dependencies": [],
                      "downloadUrl": "packages/feedback-1.0.0.acetal-plugin.zip",
                      "sha256": "%s",
                      "sizeBytes": %d
                    }
                  ]
                }
                """
                        .formatted(expectedDigest, tamperedPkg.length);

        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext(
                "/catalog.json",
                exchange -> {
                    byte[] body = catalogJson.getBytes(StandardCharsets.UTF_8);
                    exchange.sendResponseHeaders(200, body.length);
                    exchange.getResponseBody().write(body);
                    exchange.close();
                });
        server.createContext(
                "/packages/feedback-1.0.0.acetal-plugin.zip",
                exchange -> {
                    exchange.sendResponseHeaders(200, tamperedPkg.length);
                    exchange.getResponseBody().write(tamperedPkg);
                    exchange.close();
                });
        server.start();

        PluginRuntime runtime = mock(PluginRuntime.class);
        AdministrationPort guard = mock(AdministrationPort.class);
        when(guard.hasGlobal(eq("admin"), anyString())).thenReturn(true);
        when(runtime.views()).thenReturn(List.of());

        String url = "http://127.0.0.1:" + server.getAddress().getPort() + "/catalog.json";
        PluginMarketplaceService service =
                new PluginMarketplaceService(
                        runtime, guard, new ObjectMapper(), url, 5000, 60000, 60, false);

        ResponseStatusException error =
                assertThrows(
                        ResponseStatusException.class, () -> service.download("admin", "feedback"));
        assertEquals(HttpStatus.BAD_GATEWAY, error.getStatusCode());
        assertEquals("marketplaceDigestMismatch", error.getReason());
        verify(runtime, never()).importPackage(anyString(), any(byte[].class));
    }

    @Test
    void resolvesGithubReleasesCatalogUrlWhenExplicitRegistryUrlIsBlank() throws Exception {
        String resolved =
                PluginMarketplaceService.resolveRegistryUrl(
                        "", "johntao2004/Acetal", "plugin-marketplace", "catalog.json");
        var uri = java.net.URI.create(resolved);
        assertEquals("https", uri.getScheme());
        assertEquals("github.com", uri.getHost());
        assertEquals(
                "/johntao2004/Acetal/releases/download/plugin-marketplace/catalog.json",
                uri.getPath());

        String explicit =
                new java.net.URI("http", null, "127.0.0.1", 8787, "/catalog.json", null, null)
                        .toString();
        assertEquals(
                explicit,
                PluginMarketplaceService.resolveRegistryUrl(
                        explicit, "johntao2004/Acetal", "plugin-marketplace", "catalog.json"));
        assertEquals(
                "",
                PluginMarketplaceService.resolveRegistryUrl(
                        "", "invalid/repo/extra", "plugin-marketplace", "catalog.json"));
    }

    @Test
    void verifiesEd25519CatalogSignatureAndRejectsTampering() throws Exception {
        KeyPair pair = KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        String publicKeyBase64 = Base64.getEncoder().encodeToString(pair.getPublic().getEncoded());

        byte[] pkgBytes = "signed-feedback-zip".getBytes(StandardCharsets.UTF_8);
        String digest = PluginArchive.digest(pkgBytes);
        byte[] catalogBytes =
                """
                {
                  "formatVersion": 1,
                  "generatedAt": "2026-12-27T00:00:00Z",
                  "plugins": [
                    {
                      "id": "feedback",
                      "name": "Feedback",
                      "version": "1.0.0",
                      "description": "Signed feedback",
                      "category": "workspace",
                      "dependencies": [],
                      "downloadUrl": "feedback-1.0.0.acetal-plugin.zip",
                      "sha256": "%s",
                      "sizeBytes": %d
                    }
                  ]
                }
                """
                        .formatted(digest, pkgBytes.length)
                        .getBytes(StandardCharsets.UTF_8);

        Signature signer = Signature.getInstance("Ed25519");
        signer.initSign(pair.getPrivate());
        signer.update(catalogBytes);
        byte[] sigBase64 =
                (Base64.getEncoder().encodeToString(signer.sign()) + "\n")
                        .getBytes(StandardCharsets.UTF_8);

        java.util.concurrent.atomic.AtomicReference<byte[]> servedCatalog =
                new java.util.concurrent.atomic.AtomicReference<>(catalogBytes);

        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext(
                "/catalog.json",
                exchange -> {
                    byte[] body = servedCatalog.get();
                    exchange.sendResponseHeaders(200, body.length);
                    exchange.getResponseBody().write(body);
                    exchange.close();
                });
        server.createContext(
                "/catalog.json.sig",
                exchange -> {
                    exchange.sendResponseHeaders(200, sigBase64.length);
                    exchange.getResponseBody().write(sigBase64);
                    exchange.close();
                });
        server.start();

        PluginRuntime runtime = mock(PluginRuntime.class);
        AdministrationPort guard = mock(AdministrationPort.class);
        when(runtime.lifecycleBlockReason()).thenReturn(null);
        when(runtime.views()).thenReturn(List.of());
        when(runtime.isCorePlugin(anyString())).thenReturn(false);

        String url =
                new java.net.URI(
                                "http",
                                null,
                                "127.0.0.1",
                                server.getAddress().getPort(),
                                "/catalog.json",
                                null,
                                null)
                        .toString();
        PluginMarketplaceService service =
                new PluginMarketplaceService(
                        runtime,
                        guard,
                        new ObjectMapper(),
                        url,
                        publicKeyBase64,
                        true,
                        5000,
                        60000,
                        0,
                        false);

        var ok = service.catalog("admin", true);
        assertNull(ok.error());
        assertEquals(1, ok.plugins().size());
        assertEquals("feedback", ok.plugins().getFirst().id());

        // Tamper catalog payload without updating signature -> rejected
        servedCatalog.set(
                new String(catalogBytes, StandardCharsets.UTF_8)
                        .replace("Signed feedback", "Tampered feedback")
                        .getBytes(StandardCharsets.UTF_8));
        var tampered = service.catalog("admin", true);
        assertEquals("marketplaceSignatureInvalid", tampered.error());
        assertTrue(tampered.plugins().isEmpty());

        // Require signature with empty public key -> fails closed
        PluginMarketplaceService missingKeyService =
                new PluginMarketplaceService(
                        runtime, guard, new ObjectMapper(), url, "", true, 5000, 60000, 0, false);
        var missingKey = missingKeyService.catalog("admin", true);
        assertEquals("marketplaceSignatureRequired", missingKey.error());
    }

    @Test
    void blocksPrivateAndMetadataIpAddressesForSsrfProtection() throws Exception {
        PluginRuntime runtime = mock(PluginRuntime.class);
        AdministrationPort guard = mock(AdministrationPort.class);
        when(runtime.lifecycleBlockReason()).thenReturn(null);

        String metadataUrl =
                new java.net.URI("https", "169.254.169.254", "/latest/meta-data/", null).toString();
        PluginMarketplaceService metadataService =
                new PluginMarketplaceService(
                        runtime, guard, new ObjectMapper(), metadataUrl, 5000, 60000, 0, false);
        assertEquals("marketplaceHostBlocked", metadataService.catalog("admin", true).error());

        String privateLanUrl =
                new java.net.URI("https", "10.0.0.1", "/catalog.json", null).toString();
        PluginMarketplaceService privateService =
                new PluginMarketplaceService(
                        runtime, guard, new ObjectMapper(), privateLanUrl, 5000, 60000, 0, false);
        assertEquals("marketplaceHostBlocked", privateService.catalog("admin", true).error());
    }
}
