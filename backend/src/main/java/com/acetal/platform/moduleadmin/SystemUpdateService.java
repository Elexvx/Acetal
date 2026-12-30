/**
 * 基座平台版本检查与单基座原地更新服务，支持受控更新命令、本地干净 Git 仓库快进拉取以及纯容器镜像手动升级指引， 不新增数据库表，保持 53 项核心权限与模块边界不变。 Base
 * platform update checker and single-base in-place updater supporting managed update commands,
 * clean local Git fast-forward pulls, and manual container-image upgrade guidance without adding
 * database tables or changing core permissions.
 */
package com.acetal.platform.moduleadmin;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PreDestroy;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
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
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/** 单基座平台更新状态查询、远端版本检测与受控异步更新执行器。 Single-base platform update checker and guarded async runner. */
@Service
public class SystemUpdateService {
    private static final int MAX_LOG_LINES = 120;
    private static final int MAX_NOTES_LENGTH = 1200;
    private static final int COMMAND_TIMEOUT_SECONDS = 300;
    private static final int GIT_PROBE_TIMEOUT_SECONDS = 10;

    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;
    private final String repository;
    private final String branch;
    private final String configuredCommand;
    private final String configuredWorkDir;
    private final String configuredVersion;
    private final String apiBase;
    private final ExecutorService executor;
    private final AtomicBoolean running = new AtomicBoolean(false);
    private final Object lock = new Object();

    private String latestVersion;
    private String latestSource;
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
                    String apiBase) {
        this.objectMapper = objectMapper;
        this.repository = normalizeRepo(repository);
        this.branch = isBlank(branch) ? "main" : branch.trim();
        this.configuredCommand = configuredCommand == null ? "" : configuredCommand.trim();
        this.configuredWorkDir = configuredWorkDir == null ? "" : configuredWorkDir.trim();
        this.configuredVersion = configuredVersion == null ? "" : configuredVersion.trim();
        this.apiBase = stripTrailingSlash(isBlank(apiBase) ? "https://api.github.com" : apiBase);
        this.httpClient =
                HttpClient.newBuilder()
                        .connectTimeout(Duration.ofSeconds(8))
                        .followRedirects(HttpClient.Redirect.NORMAL)
                        .build();
        this.executor =
                Executors.newSingleThreadExecutor(
                        runnable -> {
                            Thread thread = new Thread(runnable, "acetal-system-update");
                            thread.setDaemon(true);
                            return thread;
                        });
    }

    /**
     * 返回当前基座版本、远端检测结果与后台更新任务快照。 Returns the current version, remote check result, and job snapshot.
     */
    public Status status() {
        return buildStatus();
    }

    /**
     * 主动查询 GitHub Release（无 Release 时回退至目标分支最新提交）。 Checks GitHub Releases with main-branch commit
     * fallback.
     */
    public Status check() {
        Path repoRoot = resolveRepoRoot();
        String currentCommit = readGitShortCommit(repoRoot);
        String currentVersion = resolveCurrentVersion(currentCommit);
        String checkedAt = Instant.now().toString();

        try {
            RemoteInfo remote = fetchLatestReleaseOrCommit();
            synchronized (lock) {
                this.latestVersion = remote.version();
                this.latestSource = remote.source();
                this.latestTitle = remote.title();
                this.latestNotes = remote.notes();
                this.latestUrl = remote.url();
                this.publishedAt = remote.publishedAt();
                this.updateAvailable = isUpdateAvailable(currentVersion, currentCommit, remote);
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
     * 启动受控异步基座更新任务；镜像模式返回冲突提示并由前端展示手动命令。 Starts a guarded async update job or rejects manual-image
     * mode.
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
                            : "Pulling fast-forward update from origin/" + branch;
            this.jobActor = actor;
            this.jobExitCode = null;
            this.logTail.clear();
            appendLog("[info] mode=" + mode + " repo=" + repository + " branch=" + branch);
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
                appendLog("[info] git fetch --tags origin " + branch);
                exitCode =
                        runCommand(List.of("git", "fetch", "--tags", "origin", branch), repoRoot);
                if (exitCode == 0) {
                    appendLog("[info] git pull --ff-only origin " + branch);
                    exitCode =
                            runCommand(
                                    List.of("git", "pull", "--ff-only", "origin", branch),
                                    repoRoot);
                }
            }
            if (exitCode == 0) {
                finalMessage =
                        "Update completed. Restart the backend/service to load the new base version.";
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

    private int runCommand(List<String> command, Path workDir)
            throws IOException, InterruptedException {
        ProcessBuilder builder = new ProcessBuilder(command);
        if (workDir != null && Files.isDirectory(workDir)) {
            builder.directory(workDir.toFile());
        }
        builder.redirectErrorStream(true);
        Process process = builder.start();
        try (BufferedReader reader =
                new BufferedReader(
                        new InputStreamReader(process.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                appendLog(line);
            }
        }
        boolean finished = process.waitFor(COMMAND_TIMEOUT_SECONDS, TimeUnit.SECONDS);
        if (!finished) {
            process.destroyForcibly();
            appendLog("[error] Command timed out after " + COMMAND_TIMEOUT_SECONDS + "s");
            return 124;
        }
        return process.exitValue();
    }

    private RemoteInfo fetchLatestReleaseOrCommit() throws IOException, InterruptedException {
        HttpRequest releaseReq =
                HttpRequest.newBuilder()
                        .uri(URI.create(apiBase + "/repos/" + repository + "/releases/latest"))
                        .timeout(Duration.ofSeconds(12))
                        .header("Accept", "application/vnd.github+json")
                        .header("User-Agent", "Acetal-System-Updater")
                        .GET()
                        .build();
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
                    isBlank(name) ? tag : name,
                    body,
                    htmlUrl,
                    published);
        }
        if (releaseRes.statusCode() != 404) {
            throw new IOException("GitHub API returned HTTP " + releaseRes.statusCode());
        }

        HttpRequest commitReq =
                HttpRequest.newBuilder()
                        .uri(URI.create(apiBase + "/repos/" + repository + "/commits/" + branch))
                        .timeout(Duration.ofSeconds(12))
                        .header("Accept", "application/vnd.github+json")
                        .header("User-Agent", "Acetal-System-Updater")
                        .GET()
                        .build();
        HttpResponse<String> commitRes =
                httpClient.send(commitReq, HttpResponse.BodyHandlers.ofString());
        if (commitRes.statusCode() != 200) {
            throw new IOException("GitHub API returned HTTP " + commitRes.statusCode());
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
                shortSha == null ? branch : branch + " @ " + shortSha,
                truncate(message, MAX_NOTES_LENGTH),
                textOrNull(root, "html_url"),
                date);
    }

    private Status buildStatus() {
        Path repoRoot = resolveRepoRoot();
        String mode = detectMode(repoRoot);
        String currentCommit = readGitShortCommit(repoRoot);
        String currentBranch = readGitBranch(repoRoot);
        String currentVersion = resolveCurrentVersion(currentCommit);
        boolean gitDirty = "git-local".equals(mode) && isGitDirty(repoRoot);
        String manualCommand =
                "git-local".equals(mode)
                        ? "git fetch --tags origin "
                                + branch
                                + " && git pull --ff-only origin "
                                + branch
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
                    manualCommand);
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
        String out = runProbe(List.of("git", "status", "--porcelain"), repoRoot);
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
            String output =
                    new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8)
                            .trim();
            boolean finished = process.waitFor(GIT_PROBE_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            if (!finished) {
                process.destroyForcibly();
                return null;
            }
            return process.exitValue() == 0 ? output : null;
        } catch (Exception ex) {
            return null;
        }
    }

    private boolean isUpdateAvailable(
            String currentVersion, String currentCommit, RemoteInfo remote) {
        if (remote == null || isBlank(remote.version()) || "unknown".equals(remote.version())) {
            return false;
        }
        if ("commit".equals(remote.source())) {
            if (isBlank(currentCommit)) {
                return true;
            }
            return !currentCommit.equalsIgnoreCase(remote.version());
        }
        String currentNorm = normalizeVersion(currentVersion);
        String latestNorm = normalizeVersion(remote.version());
        if (isBlank(currentNorm) || "dev".equalsIgnoreCase(currentNorm)) {
            return true;
        }
        return !currentNorm.equalsIgnoreCase(latestNorm);
    }

    private void appendLog(String line) {
        synchronized (lock) {
            if (logTail.size() >= MAX_LOG_LINES) {
                logTail.removeFirst();
            }
            logTail.addLast(truncate(line, 500));
        }
    }

    @PreDestroy
    public void shutdown() {
        executor.shutdownNow();
    }

    private static String normalizeRepo(String raw) {
        String trimmed = raw == null ? "" : raw.trim();
        return trimmed.isEmpty() ? "Elexvx/Acetal" : stripTrailingSlash(trimmed);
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

    private static String textOrNull(JsonNode node, String field) {
        if (node == null || node.isMissingNode() || !node.hasNonNull(field)) return null;
        String value = node.get(field).asText();
        return isBlank(value) ? null : value;
    }

    private static String truncate(String value, int maxLength) {
        if (value == null) return null;
        return value.length() <= maxLength ? value : value.substring(0, maxLength) + "...";
    }

    private static String sanitizeMessage(String raw, String fallback) {
        return isBlank(raw) ? fallback : truncate(raw.trim(), 300);
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }

    private record RemoteInfo(
            String version,
            String source,
            String title,
            String notes,
            String url,
            String publishedAt) {}

    /** 更新请求体。 Optional request payload for applying an update. */
    public record ApplyRequest(Boolean confirmDirty) {}

    /** 暴露给管理控制台的基座更新状态视图。 Base platform update status payload exposed to the admin console. */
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
            String manualCommand) {}
}
