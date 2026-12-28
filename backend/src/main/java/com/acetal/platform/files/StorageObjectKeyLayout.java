/**
 * 统一生成工整、可读且防重名冲突的对象存储路径键（同时兼容本地磁盘与 S3/OSS 对象存储）： {@code
 * <category>/<yyyy-MM>/<sanitized-stem>__<uuid-prefix>.<ext>}。
 *
 * <p>Generates clean, human-readable, collision-safe storage object keys shared across local disk
 * and S3/OSS backends in the form {@code
 * <category>/<yyyy-MM>/<sanitized-stem>__<uuid-prefix>.<ext>}.
 */
package com.acetal.platform.files;

import java.time.Clock;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.Objects;
import java.util.UUID;

public final class StorageObjectKeyLayout {
    public static final String CATEGORY_FILES = "files";
    public static final String CATEGORY_AVATARS = "avatars";
    public static final String CATEGORY_IMAGES = "images";
    public static final String CATEGORY_BRANDING = "branding";

    private static final int MAX_STEM_CODE_POINTS = 80;
    private static final int MAX_EXTENSION_LENGTH = 12;
    private static final int MAX_OBJECT_KEY_LENGTH = 512;
    private static final DateTimeFormatter MONTH_FORMAT =
            DateTimeFormatter.ofPattern("yyyy-MM").withZone(ZoneOffset.UTC);

    private StorageObjectKeyLayout() {}

    public static String forUpload(String category, UUID id, String originalFilename) {
        return forUpload(category, id, originalFilename, Clock.systemUTC());
    }

    static String forUpload(String category, UUID id, String originalFilename, Clock clock) {
        Objects.requireNonNull(id, "id");
        Objects.requireNonNull(clock, "clock");
        String safeCategory = normalizeCategory(category);
        String month = MONTH_FORMAT.format(clock.instant());
        String shortId = id.toString().substring(0, 8);
        NameParts parts = splitName(originalFilename);
        String stem = sanitizeStem(parts.stem());
        String filename =
                parts.extension().isEmpty()
                        ? stem + "__" + shortId
                        : stem + "__" + shortId + "." + parts.extension();
        String key = safeCategory + "/" + month + "/" + filename;
        return validateRelativeKey(key);
    }

    /**
     * 校验存储相对路径键，严禁路径穿越、前导斜杠、反斜杠、空段或控制字符。
     *
     * <p>Validates a relative storage object key, rejecting traversal segments, leading/trailing
     * slashes, backslashes, empty segments, or control characters.
     */
    public static String validateRelativeKey(String objectKey) {
        if (objectKey == null || objectKey.isBlank()) {
            throw new IllegalArgumentException("storageObjectKeyMustNotBeBlank");
        }
        String trimmed = objectKey.trim();
        if (trimmed.length() > MAX_OBJECT_KEY_LENGTH
                || trimmed.startsWith("/")
                || trimmed.endsWith("/")
                || trimmed.contains("\\")
                || trimmed.contains("..")) {
            throw new IllegalArgumentException("invalidStorageObjectKey");
        }
        if (trimmed.codePoints().anyMatch(Character::isISOControl)) {
            throw new IllegalArgumentException("invalidStorageObjectKey");
        }
        String[] segments = trimmed.split("/", -1);
        for (String segment : segments) {
            if (segment.isEmpty() || segment.equals(".") || segment.equals("..")) {
                throw new IllegalArgumentException("invalidStorageObjectKey");
            }
        }
        return trimmed;
    }

    private static String normalizeCategory(String category) {
        if (category == null || category.isBlank()) return CATEGORY_FILES;
        String normalized = category.trim().toLowerCase(Locale.ROOT);
        if (!normalized.matches("^[a-z][a-z0-9-]{0,31}$")) {
            return CATEGORY_FILES;
        }
        return normalized;
    }

    private record NameParts(String stem, String extension) {}

    private static NameParts splitName(String originalFilename) {
        if (originalFilename == null || originalFilename.isBlank()) {
            return new NameParts("file", "");
        }
        String stripped = originalFilename.strip();
        int dot = stripped.lastIndexOf('.');
        if (dot <= 0 || dot >= stripped.length() - 1) {
            return new NameParts(stripped, "");
        }
        String candidateExt = stripped.substring(dot + 1).toLowerCase(Locale.ROOT);
        if (candidateExt.length() <= MAX_EXTENSION_LENGTH && candidateExt.matches("^[a-z0-9]+$")) {
            return new NameParts(stripped.substring(0, dot), candidateExt);
        }
        return new NameParts(stripped, "");
    }

    private static String sanitizeStem(String rawStem) {
        if (rawStem == null || rawStem.isBlank()) return "file";
        StringBuilder out = new StringBuilder();
        boolean lastWasDash = false;
        int count = 0;
        for (int i = 0; i < rawStem.length() && count < MAX_STEM_CODE_POINTS; ) {
            int cp = rawStem.codePointAt(i);
            i += Character.charCount(cp);
            if (isSafeStemCodePoint(cp)) {
                out.appendCodePoint(cp);
                lastWasDash = (cp == '-' || cp == '_');
                count++;
            } else if (!lastWasDash && !out.isEmpty()) {
                out.append('-');
                lastWasDash = true;
                count++;
            }
        }
        String cleaned = out.toString().replaceAll("^[._-]+|[._-]+$", "");
        return cleaned.isEmpty() ? "file" : cleaned;
    }

    private static boolean isSafeStemCodePoint(int cp) {
        if (cp == '-' || cp == '_') return true;
        if (Character.isISOControl(cp)) return false;
        return Character.isLetterOrDigit(cp);
    }
}
