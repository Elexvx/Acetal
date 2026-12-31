/**
 * 基座平台版本检查与单基座原地更新服务，支持国内网络友好的多源回退（自定义 JSON 清单/镜像 API）、 HTTP/HTTPS 代理、可选 API Token（规避共享出口 IP 限流）、多
 * Git 远端回退与受控更新命令， 不新增数据库表，保持 53 项核心权限与模块边界不变。 Base platform update checker and single-base
 * in-place updater supporting domestic-network-friendly multi-source fallback (custom JSON
 * manifest/mirror APIs), HTTP/HTTPS proxy, optional API token, multi-remote Git fallback, and
 * managed update commands without adding database tables or changing core permissions.
 */
package com.acetal.platform.moduleadmin;

import jakarta.annotation.PreDestroy;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.InetSocketAddress;
import java.net.ProxySelector;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** 单基座平台更新状态查询、多源远端检测与受控异步更新执行器。 Single-base platform update checker and guarded async runner. */
@Service
public class SystemUpdateService {
    private static final int MAX_LOG_LINES = 120;
    private static final int MAX_NOTES_LENGTH = 1200;
    private static final int COMMAND_TIMEOUT_SECONDS = 300;
    private static final int GIT_PROBE_TIMEOUT_SECONDS = 10;
    private static final Duration HTTP_CONNECT_TIMEOUT = Duration.ofSeconds(6);
    private static final Duration HTTP_REQUEST_TIMEOUT = Duration.ofSeconds(10);

    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;
    private final String repository;
    private final String branch;
    private final String configuredCommand;
    private final String configuredWorkDir;
    private final String configuredVersion;
    private final String configuredManualCommand;
    private final String manifestUrl;
    private final List<String> apiBases;
    private final String proxyUrl;
    private final boolean effectiveProxyConfigured;
    private final String apiToken;
    private final List<String> gitRemotes;
    private final String gitStrategy;
    private final ExecutorService executor;
    private final AtomicBoolean running = new AtomicBoolean(false);
    private final Object lock = new Object();

    private String latestVersion;
    private String latestSource;
    private String latestEndpoint;
    private String latestTitle;
    private String latestNotes;
    private String latestUrl;
    private String publishedAt;
    private boolean updateAvailable;
    private String lastCheckedAt;
    private String checkError;

    private String jobState = "idle";
    private String jobStartedAt;
    private String jobFinishedAt;
    private String jobMessage;
    private String jobActor;
    private Integer jobExitCode;
    private final Deque<String> logTail = new ArrayDeque<>();

    public SystemUpdateService(
            ObjectMapper objectMapper,
            @Value("${acetal.update.repo:${ACETAL_UPDATE_REPO:Elexvx/Acetal}}") String repository,
            @Value("${acetal.update.branch:${ACETAL_UPDATE_BRANCH:main}}") String branch,
            @Value("${acetal.update.command:${ACETAL_UPDATE_COMMAND:}}") String configuredCommand,
            @Value("${acetal.update.working-dir:${ACETAL_UPDATE_WORKDIR:}}")
                    String configuredWorkDir,
            @Value("${acetal.platform.version:${ACETAL_PLATFORM_VERSION:}}")
                    String configuredVersion,
            @Value("${acetal.update.api-base:${ACETAL_UPDATE_API_BASE:https://api.github.com}}")
                    String apiBase,
            @Value("${acetal.update.api-bases:${ACETAL_UPDATE_API_BASES:}}") String apiBasesRaw,
            @Value("${acetal.update.manifest-url:${ACETAL_UPDATE_MANIFEST_URL:}}")
                    String manifestUrl,
            @Value("${acetal.update.proxy:${ACETAL_UPDATE_PROXY:}}") String configuredProxy,
            @Value("${acetal.update.token:${ACETAL_UPDATE_TOKEN:}}") String apiToken,
            @Value("${acetal.update.git-remote:${ACETAL_UPDATE_GIT_REMOTE:origin}}")
                    String gitRemote,
            @Value("${acetal.update.git-remotes:${ACETAL_UPDATE_GIT_REMOTES:}}")
                    String gitRemotesRaw,
            @Value("${acetal.update.manual-command:${ACETAL_UPDATE_MANUAL_COMMAND:}}")
                    String configuredManualCommand,
            @Value("${acetal.update.strategy:${ACETAL_UPDATE_STRATEGY:ff-only}}")
                    String configuredStrategy) {
        this.objectMapper = objectMapper;
        this.repository = normalizeRepo(repository);
        this.branch = isBlank(branch) ? "main" : branch.trim();
        this.configuredCommand = trimToEmpty(configuredCommand);
        this.configuredWorkDir = trimToEmpty(configuredWorkDir);
        this.configuredVersion = trimToEmpty(configuredVersion);
        this.configuredManualCommand = trimToEmpty(configuredManualCommand);
        this.manifestUrl = trimToEmpty(manifestUrl);
        this.apiBases = resolveApiBases(apiBasesRaw, apiBase);
        this.proxyUrl = resolveProxyUrl(configuredProxy);
        this.apiToken = trimToEmpty(apiToken);
        this.gitRemotes = resolveGitRemotes(gitRemotesRaw, gitRemote);
        this.gitStrategy = normalizeStrategy(configuredStrategy);
        ProxyClientResult proxyClient = buildHttpClientWithStatus(this.proxyUrl);
        this.httpClient = proxyClient.client();
        this.effectiveProxyConfigured = proxyClient.proxyApplied();
        this.executor =
                Executors.newSingleThreadExecutor(
                        runnable -> {
                            Thread thread = new Thread(runnable, "acetal-system-update");
                            thread.setDaemon(true);
                            return thread;
                        });
    }

    /** 返回当前基座版本、远端检测结果、网络策略摘要与后台更新任务快照。 Returns version, check, network, and job snapshot. */
    public Status status() {
        return buildStatus();
    }

    /**
     * 按优先级检测自定义国内清单、镜像 API 与 GitHub Release（无 Release 时回退分支提交）。 Checks manifest, mirror APIs, and
     * GitHub.
     */
    public Status check() {
        Path repoRoot = resolveRepoRoot();
        String currentCommit = readGitShortCommit(repoRoot);
        String currentVersion = resolveCurrentVersion(currentCommit);
        String checkedAt = Instant.now().toString();

        try {
            RemoteInfo remote = fetchWithFallback(repoRoot);
            synchronized (lock) {
                this.latestVersion = remote.version();
                this.latestSource = remote.source();
                this.latestEndpoint = remote.endpoint();
                this.latestTitle = remote.title();
                this.latestNotes = remote.notes();
                this.latestUrl = remote.url();
                this.publishedAt = remote.publishedAt();
                this.updateAvailable =
                        isUpdateAvailable(repoRoot, currentVersion, currentCommit, remote);
                this.lastCheckedAt = checkedAt;
                this.checkError = null;
            }
        } catch (Exception ex) {
            synchronized (lock) {
                this.lastCheckedAt = checkedAt;
                this.checkError = sanitizeMessage(ex.getMessage(), "Failed to reach update source");
            }
        }
        return buildStatus();
    }

    /**
     * 启动受控异步系统更新任务；支持多 Git 远端回退与可选代理。 Starts a guarded async system update job with remote
     * fallback.
     */
    public Status apply(String actor, boolean confirmDirty) {
        Path repoRoot = resolveRepoRoot();
        String mode = detectMode(repoRoot);
        if ("manual-image".equals(mode)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "manualUpdateRequired");
        }
        if ("git-local".equals(mode) && !confirmDirty && isGitDirty(repoRoot)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "workingTreeDirty");
        }
        if (!running.compareAndSet(false, true)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "systemUpdateRunning");
        }

        synchronized (lock) {
            this.jobState = "running";
            this.jobStartedAt = Instant.now().toString();
            this.jobFinishedAt = null;
            this.jobMessage =
                    "managed-command".equals(mode)
                            ? "Executing configured update command"
                            : ("merge".equals(gitStrategy)
                                    ? "Merging upstream update for branch " + branch
                                    : "Pulling fast-forward update for branch " + branch);
            this.jobActor = actor;
            this.jobExitCode = null;
            this.logTail.clear();
            appendLog(
                    "[info] mode="
                            + mode
                            + " strategy="
                            + gitStrategy
                            + " repo="
                            + repository
                            + " branch="
                            + branch
                            + (proxyUrl.isEmpty() ? "" : " proxy=configured"));
        }

        executor.submit(() -> executeUpdate(mode, repoRoot));
        return buildStatus();
    }

    private void executeUpdate(String mode, Path repoRoot) {
        int exitCode = -1;
        String finalMessage = "Update execution did not finish";
        try {
            if ("managed-command".equals(mode)) {
                Path workDir =
                        repoRoot != null ? repoRoot : Path.of(System.getProperty("user.dir"));
                exitCode = runCommand(List.of("/bin/sh", "-c", configuredCommand), workDir);
            } else {
                exitCode = executeGitFallbackPull(repoRoot);
            }
            if (exitCode == 0) {
                finalMessage =
                        "Update completed. Restart the backend/service to load the new system version.";
                synchronized (lock) {
                    this.updateAvailable = false;
                }
            } else {
                finalMessage = "Update command exited with code " + exitCode;
            }
        } catch (Exception ex) {
            finalMessage = sanitizeMessage(ex.getMessage(), "Update execution failed");
            appendLog("[error] " + finalMessage);
        } finally {
            synchronized (lock) {
                this.jobExitCode = exitCode;
                this.jobState = exitCode == 0 ? "succeeded" : "failed";
                this.jobFinishedAt = Instant.now().toString();
                this.jobMessage = finalMessage;
            }
            running.set(false);
        }
    }

    private int executeGitFallbackPull(Path repoRoot) throws IOException, InterruptedException {
        int lastExitCode = -1;
        for (String remote : gitRemotes) {
            List<String> fetchCmd = buildGitCommand("fetch", "--tags", remote, branch);
            appendLog("[info] git fetch --tags " + remote + " " + branch);
            int fetchExit = runCommand(fetchCmd, repoRoot);
            if (fetchExit != 0) {
                appendLog(
                        "[warn] fetch failed on remote '" + remote + "' (code " + fetchExit + ")");
                lastExitCode = fetchExit;
                continue;
            }
            if ("merge".equals(gitStrategy)) {
                List<String> mergeCmd = buildGitCommand("merge", "--no-edit", "FETCH_HEAD");
                appendLog("[info] git merge --no-edit FETCH_HEAD");
                int mergeExit = runCommand(mergeCmd, repoRoot);
                if (mergeExit == 0) {
                    return 0;
                }
                String conflicts =
                        runProbe(
                                List.of("git", "--no-optional-locks", "diff", "--name-only", "--diff-filter=U"),
                                repoRoot);
                if (!isBlank(conflicts)) {
                    appendLog(
                            "[error] Merge conflicts detected; aborting merge to keep working tree clean:");
                    conflicts.lines().forEach(file -> appendLog("[conflict] " + file));
                }
                runCommand(buildGitCommand("merge", "--abort"), repoRoot);
                appendLog("[warn] merge failed on remote '" + remote + "' (code " + mergeExit + ")");
                lastExitCode = mergeExit;
                continue;
            }
            List<String> pullCmd = buildGitCommand("pull", "--ff-only", remote, branch);
            appendLog("[info] git pull --ff-only " + remote + " " + branch);
            int pullExit = runCommand(pullCmd, repoRoot);
            if (pullExit == 0) {
                return 0;
            }
            appendLog("[warn] pull failed on remote '" + remote + "' (code " + pullExit + ")");
            lastExitCode = pullExit;
        }
        return lastExitCode;
    }

    private List<String> buildGitCommand(String... args) {
        List<String> command = new ArrayList<>();
        command.add("git");
        command.add("-c");
        command.add("http.lowSpeedLimit=1024");
        command.add("-c");
        command.add("http.lowSpeedTime=20");
        if (!proxyUrl.isEmpty()) {
            command.add("-c");
            command.add("http.proxy=" + proxyUrl);
            command.add("-c");
            command.add("https.proxy=" + proxyUrl);
        }
        command.addAll(List.of(args));
        return command;
    }

    private int runCommand(List<String> command, Path workDir)
            throws IOException, InterruptedException {
        ProcessBuilder builder = new ProcessBuilder(command);
        if (workDir != null && Files.isDirectory(workDir)) {
            builder.directory(workDir.toFile());
        }
        if (!proxyUrl.isEmpty()) {
            builder.environment().putIfAbsent("HTTP_PROXY", proxyUrl);
            builder.environment().putIfAbsent("HTTPS_PROXY", proxyUrl);
            builder.environment().putIfAbsent("http_proxy", proxyUrl);
            builder.environment().putIfAbsent("https_proxy", proxyUrl);
        }
        builder.redirectErrorStream(true);
        Process process = builder.start();
        Thread readerThread =
                new Thread(
                        () -> {
                            try (BufferedReader reader =
                                    new BufferedReader(
                                            new InputStreamReader(
                                                    process.getInputStream(),
                                                    StandardCharsets.UTF_8))) {
                                String line;
                                while ((line = reader.readLine()) != null) {
                                    appendLog(line);
                                }
                            } catch (IOException ignored) {
                                // Stream closes naturally when process exits or is destroyed.
                            }
                        },
                        "acetal-update-log-reader");
        readerThread.setDaemon(true);
        readerThread.start();
        boolean finished = process.waitFor(COMMAND_TIMEOUT_SECONDS, TimeUnit.SECONDS);
        if (!finished) {
            process.descendants().forEach(ProcessHandle::destroyForcibly);
            process.destroyForcibly();
            readerThread.join(1000);
            appendLog("[error] Command timed out after " + COMMAND_TIMEOUT_SECONDS + "s");
            return 124;
        }
        readerThread.join(2000);
        return process.exitValue();
    }

    private RemoteInfo fetchWithFallback(Path repoRoot) throws IOException {
        List<String> errors = new ArrayList<>();

        if (!manifestUrl.isEmpty()) {
            try {
                return fetchManifest(manifestUrl);
            } catch (Exception ex) {
                errors.add("manifest: " + sanitizeMessage(ex.getMessage(), "request failed"));
            }
        }

        for (String base : apiBases) {
            try {
                return fetchLatestReleaseOrCommit(base);
            } catch (Exception ex) {
                errors.add(base + ": " + sanitizeMessage(ex.getMessage(), "request failed"));
            }
        }

        if (isGitAvailable()) {
            try {
                return fetchViaGitLsRemote(repoRoot);
            } catch (Exception ex) {
                errors.add("git: " + sanitizeMessage(ex.getMessage(), "ls-remote failed"));
            }
        }

        throw new IOException(
                errors.isEmpty() ? "No update endpoints configured" : String.join(" | ", errors));
    }

    private RemoteInfo fetchViaGitLsRemote(Path repoRoot) throws IOException {
        List<String> candidates = new ArrayList<>();
        if (repoRoot != null) {
            candidates.addAll(gitRemotes);
        } else {
            candidates.add("https://github.com/" + repository + ".git");
        }
        String ref = "refs/heads/" + branch;
        String lastError = "No matching remote ref";
        for (String remote : candidates) {
            List<String> cmd = buildGitCommand("ls-remote", "--heads", remote, ref);
            String output = runProbe(cmd, repoRoot);
            if (isBlank(output)) {
                lastError = "ls-remote failed for " + remote;
                continue;
            }
            String firstLine = output.lines().findFirst().orElse("").trim();
            String[] parts = firstLine.split("\\s+");
            if (parts.length > 0 && parts[0].length() >= 7) {
                String shortSha = parts[0].substring(0, 7);
                return new RemoteInfo(
                        shortSha,
                        "commit",
                        "git:" + remote,
                        branch + " @ " + shortSha,
                        null,
                        null,
                        null);
            }
        }
        throw new IOException(lastError);
    }

    private RemoteInfo fetchManifest(String url) throws IOException, InterruptedException {
        HttpRequest req = newGetRequest(url, "application/json", false);
        HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
        if (res.statusCode() != 200) {
            throw new IOException("HTTP " + res.statusCode());
        }
        JsonNode root = objectMapper.readTree(res.body());
        String version = firstText(root, "version", "tag_name", "latestVersion");
        if (isBlank(version)) {
            throw new IOException("Manifest missing version field");
        }
        String title = firstText(root, "title", "name");
        String notes = truncate(firstText(root, "notes", "body", "changelog"), MAX_NOTES_LENGTH);
        String htmlUrl = firstText(root, "url", "html_url", "downloadUrl");
        String published = firstText(root, "publishedAt", "published_at", "date");
        return new RemoteInfo(
                version,
                "manifest",
                url,
                isBlank(title) ? version : title,
                notes,
                htmlUrl,
                published);
    }

    private RemoteInfo fetchLatestReleaseOrCommit(String apiBase)
            throws IOException, InterruptedException {
        boolean sendToken = isGitHubApiHost(apiBase);
        String releaseUrl = apiBase + "/repos/" + repository + "/releases/latest";
        HttpRequest releaseReq =
                newGetRequest(releaseUrl, "application/vnd.github+json", sendToken);
        HttpResponse<String> releaseRes =
                httpClient.send(releaseReq, HttpResponse.BodyHandlers.ofString());
        if (releaseRes.statusCode() == 200) {
            JsonNode root = objectMapper.readTree(releaseRes.body());
            String tag = textOrNull(root, "tag_name");
            String name = textOrNull(root, "name");
            String body = truncate(textOrNull(root, "body"), MAX_NOTES_LENGTH);
            String htmlUrl = textOrNull(root, "html_url");
            String published = textOrNull(root, "published_at");
            return new RemoteInfo(
                    tag == null ? "unknown" : tag,
                    "release",
                    apiBase,
                    isBlank(name) ? tag : name,
                    body,
                    htmlUrl,
                    published);
        }
        if (releaseRes.statusCode() != 404) {
            throw new IOException("HTTP " + releaseRes.statusCode());
        }

        String commitUrl = apiBase + "/repos/" + repository + "/commits/" + branch;
        HttpRequest commitReq = newGetRequest(commitUrl, "application/vnd.github+json", sendToken);
        HttpResponse<String> commitRes =
                httpClient.send(commitReq, HttpResponse.BodyHandlers.ofString());
        if (commitRes.statusCode() != 200) {
            throw new IOException("HTTP " + commitRes.statusCode());
        }
        JsonNode root = objectMapper.readTree(commitRes.body());
        String sha = textOrNull(root, "sha");
        String shortSha = sha != null && sha.length() > 7 ? sha.substring(0, 7) : sha;
        String message = null;
        String date = null;
        JsonNode commitNode = root.path("commit");
        if (!commitNode.isMissingNode()) {
            String fullMessage = textOrNull(commitNode, "message");
            if (fullMessage != null) {
                int newline = fullMessage.indexOf('\n');
                message = newline > 0 ? fullMessage.substring(0, newline) : fullMessage;
            }
            date = textOrNull(commitNode.path("committer"), "date");
        }
        return new RemoteInfo(
                shortSha == null ? "unknown" : shortSha,
                "commit",
                apiBase,
                shortSha == null ? branch : branch + " @ " + shortSha,
                truncate(message, MAX_NOTES_LENGTH),
                textOrNull(root, "html_url"),
                date);
    }

    private HttpRequest newGetRequest(String url, String accept, boolean includeAuth) {
        HttpRequest.Builder builder =
                HttpRequest.newBuilder()
                        .uri(URI.create(url))
                        .timeout(HTTP_REQUEST_TIMEOUT)
                        .header("Accept", accept)
                        .header("User-Agent", "Acetal-System-Updater")
                        .GET();
        if (includeAuth && !apiToken.isEmpty()) {
            builder.header("Authorization", "Bearer " + apiToken);
        }
        return builder.build();
    }

    private Status buildStatus() {
        Path repoRoot = resolveRepoRoot();
        String mode = detectMode(repoRoot);
        String currentCommit = readGitShortCommit(repoRoot);
        String currentBranch = readGitBranch(repoRoot);
        String currentVersion = resolveCurrentVersion(currentCommit);
        boolean gitDirty = "git-local".equals(mode) && isGitDirty(repoRoot);
        String primaryRemote = gitRemotes.getFirst();
        String manualCommand =
                !configuredManualCommand.isEmpty()
                        ? configuredManualCommand
                        : "git-local".equals(mode)
                                ? ("merge".equals(gitStrategy)
                                        ? "git fetch --tags "
                                                + primaryRemote
                                                + " "
                                                + branch
                                                + " && git merge --no-edit FETCH_HEAD"
                                        : "git fetch --tags "
                                                + primaryRemote
                                                + " "
                                                + branch
                                                + " && git pull --ff-only "
                                                + primaryRemote
                                                + " "
                                                + branch)
                                : "docker compose pull && docker compose up -d";

        synchronized (lock) {
            return new Status(
                    repository,
                    branch,
                    currentVersion,
                    currentCommit,
                    currentBranch,
                    mode,
                    gitDirty,
                    latestVersion,
                    latestSource,
                    latestEndpoint,
                    latestTitle,
                    latestNotes,
                    latestUrl,
                    publishedAt,
                    updateAvailable,
                    lastCheckedAt,
                    checkError,
                    jobState,
                    jobStartedAt,
                    jobFinishedAt,
                    jobMessage,
                    jobActor,
                    jobExitCode,
                    new ArrayList<>(logTail),
                    manualCommand,
                    effectiveProxyConfigured,
                    !manifestUrl.isEmpty(),
                    primaryRemote);
        }
    }

    private String resolveCurrentVersion(String currentCommit) {
        if (!isBlank(configuredVersion)) {
            return configuredVersion;
        }
        Package pkg = SystemUpdateService.class.getPackage();
        if (pkg != null && !isBlank(pkg.getImplementationVersion())) {
            return pkg.getImplementationVersion().trim();
        }
        if (!isBlank(currentCommit)) {
            return currentCommit;
        }
        return "dev";
    }

    private String detectMode(Path repoRoot) {
        if (!isBlank(configuredCommand)) {
            return "managed-command";
        }
        if (repoRoot != null && isGitAvailable()) {
            return "git-local";
        }
        return "manual-image";
    }

    private Path resolveRepoRoot() {
        if (!isBlank(configuredWorkDir)) {
            Path candidate = Path.of(configuredWorkDir).toAbsolutePath().normalize();
            return Files.isDirectory(candidate) ? candidate : null;
        }
        Path current = Path.of(System.getProperty("user.dir")).toAbsolutePath().normalize();
        for (int i = 0; i < 4 && current != null; i++) {
            if (Files.exists(current.resolve(".git"))) {
                return current;
            }
            current = current.getParent();
        }
        return null;
    }

    private boolean isGitAvailable() {
        String out = runProbe(List.of("git", "--version"), null);
        return !isBlank(out);
    }

    private String readGitShortCommit(Path repoRoot) {
        if (repoRoot == null) return null;
        return runProbe(List.of("git", "rev-parse", "--short=7", "HEAD"), repoRoot);
    }

    private String readGitBranch(Path repoRoot) {
        if (repoRoot == null) return null;
        return runProbe(List.of("git", "rev-parse", "--abbrev-ref", "HEAD"), repoRoot);
    }

    private boolean isGitDirty(Path repoRoot) {
        if (repoRoot == null) return false;
        String out =
                runProbe(List.of("git", "--no-optional-locks", "status", "--porcelain"), repoRoot);
        return !isBlank(out);
    }

    private String runProbe(List<String> command, Path workDir) {
        try {
            ProcessBuilder builder = new ProcessBuilder(command);
            if (workDir != null && Files.isDirectory(workDir)) {
                builder.directory(workDir.toFile());
            }
            builder.redirectErrorStream(false);
            Process process = builder.start();
            StringBuilder buffer = new StringBuilder();
            Thread readerThread =
                    new Thread(
                            () -> {
                                try {
                                    byte[] bytes = process.getInputStream().readAllBytes();
                                    buffer.append(new String(bytes, StandardCharsets.UTF_8));
                                } catch (IOException ignored) {
                                    // Stream closes when process exits or is destroyed.
                                }
                            },
                            "acetal-update-probe-reader");
            readerThread.setDaemon(true);
            readerThread.start();
            boolean finished = process.waitFor(GIT_PROBE_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            if (!finished) {
                process.descendants().forEach(ProcessHandle::destroyForcibly);
                process.destroyForcibly();
                readerThread.join(500);
                return null;
            }
            readerThread.join(1000);
            return process.exitValue() == 0 ? buffer.toString().trim() : null;
        } catch (Exception ex) {
            return null;
        }
    }

    boolean isUpdateAvailable(
            Path repoRoot, String currentVersion, String currentCommit, RemoteInfo remote) {
        if (remote == null || isBlank(remote.version()) || "unknown".equals(remote.version())) {
            return false;
        }
        if ("commit".equals(remote.source())) {
            if (isBlank(currentCommit)) {
                return true;
            }
            if (currentCommit.equalsIgnoreCase(remote.version())) {
                return false;
            }
            return !isCommitAncestorOfHead(repoRoot, remote.version());
        }
        String currentNorm = normalizeVersion(currentVersion);
        String latestNorm = normalizeVersion(remote.version());
        if (isBlank(currentNorm) || "dev".equalsIgnoreCase(currentNorm)) {
            return true;
        }
        Integer semverCmp = compareSemver(currentNorm, latestNorm);
        if (semverCmp != null) {
            return semverCmp < 0;
        }
        return !currentNorm.equalsIgnoreCase(latestNorm);
    }

    static Integer compareSemver(String currentRaw, String latestRaw) {
        if (isBlank(currentRaw) || isBlank(latestRaw)) {
            return null;
        }
        String[] currentSplit = currentRaw.trim().split("-", 2);
        String[] latestSplit = latestRaw.trim().split("-", 2);
        int[] currentNums = parseNumericVersion(currentSplit[0]);
        int[] latestNums = parseNumericVersion(latestSplit[0]);
        if (currentNums == null || latestNums == null) {
            return null;
        }
        int maxLen = Math.max(currentNums.length, latestNums.length);
        for (int i = 0; i < maxLen; i++) {
            int c = i < currentNums.length ? currentNums[i] : 0;
            int l = i < latestNums.length ? latestNums[i] : 0;
            if (c != l) {
                return Integer.compare(c, l);
            }
        }
        boolean currentPre = currentSplit.length > 1 && !currentSplit[1].isBlank();
        boolean latestPre = latestSplit.length > 1 && !latestSplit[1].isBlank();
        if (currentPre == latestPre) {
            return 0;
        }
        return currentPre ? -1 : 1;
    }

    private static int[] parseNumericVersion(String core) {
        if (isBlank(core)) {
            return null;
        }
        String[] parts = core.split("\\.");
        int[] result = new int[parts.length];
        for (int i = 0; i < parts.length; i++) {
            if (parts[i].isEmpty()) {
                return null;
            }
            for (int j = 0; j < parts[i].length(); j++) {
                if (!Character.isDigit(parts[i].charAt(j))) {
                    return null;
                }
            }
            try {
                result[i] = Integer.parseInt(parts[i]);
            } catch (NumberFormatException ex) {
                return null;
            }
        }
        return result;
    }

    private boolean isCommitAncestorOfHead(Path repoRoot, String commitSha) {
        if (repoRoot == null || isBlank(commitSha) || !isGitAvailable()) {
            return false;
        }
        return runProbe(List.of("git", "merge-base", "--is-ancestor", commitSha, "HEAD"), repoRoot)
                != null;
    }

    private void appendLog(String line) {
        String safe = redactSecrets(line, apiToken, proxyUrl);
        synchronized (lock) {
            if (logTail.size() >= MAX_LOG_LINES) {
                logTail.removeFirst();
            }
            logTail.addLast(truncate(safe, 500));
        }
    }

    @PreDestroy
    public void shutdown() {
        executor.shutdownNow();
    }

    static ProxyClientResult buildHttpClientWithStatus(String proxyUrl) {
        HttpClient.Builder builder =
                HttpClient.newBuilder()
                        .connectTimeout(HTTP_CONNECT_TIMEOUT)
                        .followRedirects(HttpClient.Redirect.NORMAL);
        boolean proxyApplied = false;
        if (!isBlank(proxyUrl)) {
            try {
                URI uri = URI.create(proxyUrl.trim());
                String host = uri.getHost();
                if (host != null && !host.isBlank()) {
                    int port = uri.getPort();
                    if (port <= 0) {
                        port = "https".equalsIgnoreCase(uri.getScheme()) ? 443 : 80;
                    }
                    builder.proxy(ProxySelector.of(new InetSocketAddress(host, port)));
                    proxyApplied = true;
                }
            } catch (Exception ignored) {
                // Invalid proxy URI falls back to direct connection rather than blocking startup.
            }
        }
        return new ProxyClientResult(builder.build(), proxyApplied);
    }

    static boolean isGitHubApiHost(String apiBase) {
        if (isBlank(apiBase)) {
            return false;
        }
        try {
            URI uri = URI.create(apiBase.trim());
            return "api.github.com".equalsIgnoreCase(uri.getHost());
        } catch (Exception ignored) {
            return false;
        }
    }

    static String redactSecrets(String raw, String token, String proxy) {
        if (raw == null) {
            return null;
        }
        String sanitized = raw;
        if (!isBlank(token)) {
            sanitized = sanitized.replace(token, "***");
        }
        if (!isBlank(proxy)) {
            String maskedProxy = proxy.replaceAll("(://)[^/@\s]+@", "$1***@");
            sanitized = sanitized.replace(proxy, maskedProxy);
        }
        return sanitized.replaceAll("(https?://)[^/@\s]+@", "$1***@");
    }

    record ProxyClientResult(HttpClient client, boolean proxyApplied) {}

    private static List<String> resolveApiBases(String apiBasesRaw, String apiBaseFallback) {
        Set<String> resolved = new LinkedHashSet<>();
        if (!isBlank(apiBasesRaw)) {
            for (String item : apiBasesRaw.split(",")) {
                if (!isBlank(item)) {
                    resolved.add(stripTrailingSlash(item));
                }
            }
        }
        String fallback =
                isBlank(apiBaseFallback)
                        ? "https://api.github.com"
                        : stripTrailingSlash(apiBaseFallback);
        resolved.add(fallback);
        return List.copyOf(resolved);
    }

    private static List<String> resolveGitRemotes(String remotesRaw, String singleRemote) {
        Set<String> resolved = new LinkedHashSet<>();
        if (!isBlank(remotesRaw)) {
            for (String item : remotesRaw.split(",")) {
                if (!isBlank(item)) {
                    resolved.add(item.trim());
                }
            }
        }
        if (!isBlank(singleRemote)) {
            resolved.add(singleRemote.trim());
        }
        if (resolved.isEmpty()) {
            resolved.add("origin");
        }
        return List.copyOf(resolved);
    }

    private static String resolveProxyUrl(String configuredProxy) {
        if (!isBlank(configuredProxy)) {
            return configuredProxy.trim();
        }
        for (String env : List.of("HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy")) {
            String value = System.getenv(env);
            if (!isBlank(value)) {
                return value.trim();
            }
        }
        return "";
    }

    private static String normalizeRepo(String raw) {
        String trimmed = raw == null ? "" : raw.trim();
        return trimmed.isEmpty() ? "Elexvx/Acetal" : stripTrailingSlash(trimmed);
    }

    static String normalizeStrategy(String raw) {
        if (raw != null && "merge".equalsIgnoreCase(raw.trim())) {
            return "merge";
        }
        return "ff-only";
    }

    private static String normalizeVersion(String raw) {
        if (raw == null) return "";
        String trimmed = raw.trim();
        return trimmed.startsWith("v") || trimmed.startsWith("V") ? trimmed.substring(1) : trimmed;
    }

    private static String stripTrailingSlash(String value) {
        String result = value.trim();
        while (result.endsWith("/")) {
            result = result.substring(0, result.length() - 1);
        }
        return result;
    }

    private static String trimToEmpty(String value) {
        return value == null ? "" : value.trim();
    }

    private static String firstText(JsonNode node, String... fields) {
        for (String field : fields) {
            String value = textOrNull(node, field);
            if (value != null) {
                return value;
            }
        }
        return null;
    }

    static String textOrNull(JsonNode node, String field) {
        if (node == null || node.isMissingNode() || !node.hasNonNull(field)) return null;
        JsonNode child = node.get(field);
        if (child == null || !child.isValueNode()) return null;
        String value = child.asString();
        return isBlank(value) ? null : value;
    }

    private static String truncate(String value, int maxLength) {
        if (value == null) return null;
        return value.length() <= maxLength ? value : value.substring(0, maxLength) + "...";
    }

    private String sanitizeMessage(String raw, String fallback) {
        return isBlank(raw)
                ? fallback
                : truncate(redactSecrets(raw.trim(), apiToken, proxyUrl), 300);
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }

    record RemoteInfo(
            String version,
            String source,
            String endpoint,
            String title,
            String notes,
            String url,
            String publishedAt) {}

    /** 更新请求体。 Optional request payload for applying an update. */
    public record ApplyRequest(Boolean confirmDirty) {}

    /** 暴露给管理控制台的系统更新状态视图。 System update status payload exposed to the admin console. */
    public record Status(
            String repository,
            String branch,
            String currentVersion,
            String currentCommit,
            String currentBranch,
            String mode,
            boolean gitDirty,
            String latestVersion,
            String latestSource,
            String latestEndpoint,
            String latestTitle,
            String latestNotes,
            String latestUrl,
            String publishedAt,
            boolean updateAvailable,
            String lastCheckedAt,
            String checkError,
            String jobState,
            String jobStartedAt,
            String jobFinishedAt,
            String jobMessage,
            String jobActor,
            Integer jobExitCode,
            List<String> logTail,
            String manualCommand,
            boolean proxyConfigured,
            boolean manifestConfigured,
            String gitRemote) {}
}
