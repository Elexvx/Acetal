package com.acetal.platform.moduleadmin;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

class SystemUpdateServiceTest {

    private final ObjectMapper objectMapper = new ObjectMapper();

    private SystemUpdateService newService() {
        return new SystemUpdateService(
                objectMapper,
                "Elexvx/Acetal",
                "main",
                "",
                "",
                "0.1.0-SNAPSHOT",
                "https://api.github.com",
                "",
                "",
                "",
                "",
                "origin",
                "",
                "");
    }

    @Test
    void isGitHubApiHostOnlyAllowsOfficialHost() {
        assertTrue(SystemUpdateService.isGitHubApiHost("https://api.github.com"));
        assertTrue(SystemUpdateService.isGitHubApiHost("https://API.GITHUB.COM/"));
        assertFalse(SystemUpdateService.isGitHubApiHost("https://mirror.example.com"));
        assertFalse(SystemUpdateService.isGitHubApiHost("https://api.github.com.evil.com"));
        assertFalse(SystemUpdateService.isGitHubApiHost(""));
        assertFalse(SystemUpdateService.isGitHubApiHost("not-a-uri"));
    }

    @Test
    void redactSecretsMasksTokenAndProxyCredentials() {
        String raw =
                "fatal: proxy http://user:secretpass@proxy.local:8080 failed with token ghp_123456";
        String redacted =
                SystemUpdateService.redactSecrets(
                        raw, "ghp_123456", "http://user:secretpass@proxy.local:8080");
        assertFalse(redacted.contains("secretpass"));
        assertFalse(redacted.contains("ghp_123456"));
        assertTrue(redacted.contains("http://***@proxy.local:8080"));
        assertTrue(redacted.contains("***"));
    }

    @Test
    void buildHttpClientWithStatusHandlesPortlessAndInvalidProxies() {
        SystemUpdateService.ProxyClientResult withDefaultPort =
                SystemUpdateService.buildHttpClientWithStatus("http://proxy.internal");
        assertTrue(withDefaultPort.proxyApplied());

        SystemUpdateService.ProxyClientResult invalid =
                SystemUpdateService.buildHttpClientWithStatus("://bad-proxy");
        assertFalse(invalid.proxyApplied());

        SystemUpdateService.ProxyClientResult empty =
                SystemUpdateService.buildHttpClientWithStatus("");
        assertFalse(empty.proxyApplied());
    }

    @Test
    void textOrNullHandlesJackson3NonScalarNodesSafely() {
        JsonNode root =
                objectMapper.readTree(
                        "{\"version\":\"1.2.3\",\"notes\":[\"a\",\"b\"],\"meta\":{\"k\":\"v\"},\"blank\":\"   \"}");
        assertEquals("1.2.3", SystemUpdateService.textOrNull(root, "version"));
        assertNull(SystemUpdateService.textOrNull(root, "notes"));
        assertNull(SystemUpdateService.textOrNull(root, "meta"));
        assertNull(SystemUpdateService.textOrNull(root, "blank"));
        assertNull(SystemUpdateService.textOrNull(root, "missing"));
    }

    @Test
    void compareSemverAndUpdateAvailableHandleAheadEqualBehindAndSnapshot() {
        SystemUpdateService service = newService();
        assertEquals(0, SystemUpdateService.compareSemver("1.2.0", "1.2.0"));
        assertTrue(SystemUpdateService.compareSemver("1.3.0", "1.2.0") > 0);
        assertTrue(SystemUpdateService.compareSemver("1.1.0", "1.2.0") < 0);
        assertTrue(SystemUpdateService.compareSemver("0.1.0-SNAPSHOT", "0.1.0") < 0);

        SystemUpdateService.RemoteInfo older =
                new SystemUpdateService.RemoteInfo(
                        "v0.1.0", "release", "ep", "t", null, null, null);
        assertFalse(service.isUpdateAvailable(null, "0.2.0", null, older));
        assertFalse(service.isUpdateAvailable(null, "0.1.0", null, older));
        assertTrue(service.isUpdateAvailable(null, "0.0.9", null, older));
        assertTrue(service.isUpdateAvailable(null, "0.1.0-SNAPSHOT", null, older));
        assertTrue(service.isUpdateAvailable(null, "dev", null, older));
    }

    @Test
    void isUpdateAvailableTreatsLocalCommitAheadOfRemoteAsUpToDate(@TempDir Path repo)
            throws Exception {
        runGit(repo, "init");
        runGit(repo, "config", "user.email", "test@example.com");
        runGit(repo, "config", "user.name", "Test User");

        Files.writeString(repo.resolve("a.txt"), "first");
        runGit(repo, "add", "a.txt");
        runGit(repo, "commit", "-m", "first");
        String firstShort = runGit(repo, "rev-parse", "--short=7", "HEAD");

        Files.writeString(repo.resolve("a.txt"), "second");
        runGit(repo, "add", "a.txt");
        runGit(repo, "commit", "-m", "second");
        String secondShort = runGit(repo, "rev-parse", "--short=7", "HEAD");

        SystemUpdateService service = newService();
        SystemUpdateService.RemoteInfo remoteFirst =
                new SystemUpdateService.RemoteInfo(
                        firstShort, "commit", "git:origin", "main", null, null, null);
        SystemUpdateService.RemoteInfo remoteSecond =
                new SystemUpdateService.RemoteInfo(
                        secondShort, "commit", "git:origin", "main", null, null, null);
        SystemUpdateService.RemoteInfo remoteUnknown =
                new SystemUpdateService.RemoteInfo(
                        "deadbeef", "commit", "git:origin", "main", null, null, null);

        assertFalse(service.isUpdateAvailable(repo, "0.1.0-SNAPSHOT", secondShort, remoteFirst));
        assertFalse(service.isUpdateAvailable(repo, "0.1.0-SNAPSHOT", secondShort, remoteSecond));
        assertTrue(service.isUpdateAvailable(repo, "0.1.0-SNAPSHOT", secondShort, remoteUnknown));
    }

    private static String runGit(Path repo, String... args)
            throws IOException, InterruptedException {
        ProcessBuilder pb = new ProcessBuilder();
        pb.command("git");
        pb.command().addAll(List.of(args));
        pb.directory(repo.toFile());
        pb.redirectErrorStream(true);
        Process proc = pb.start();
        String output = new String(proc.getInputStream().readAllBytes()).trim();
        assertTrue(proc.waitFor(10, TimeUnit.SECONDS));
        assertEquals(0, proc.exitValue(), output);
        return output;
    }
}
