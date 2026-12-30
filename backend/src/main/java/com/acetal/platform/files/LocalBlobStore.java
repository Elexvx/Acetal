package com.acetal.platform.files;

import static java.nio.file.LinkOption.NOFOLLOW_LINKS;

import java.io.*;
import java.nio.ByteBuffer;
import java.nio.channels.*;
import java.nio.file.*;
import java.security.*;
import java.util.*;

/**
 * Local/dev adapter. Root and its parents must be owned exclusively by the application operator.
 */
public final class LocalBlobStore implements BlobStore {
    private final Path root;

    public LocalBlobStore(Path root) throws IOException {
        Objects.requireNonNull(root);
        Path absolute = root.toAbsolutePath().normalize();
        Files.createDirectories(absolute);
        if (!Files.isDirectory(absolute, NOFOLLOW_LINKS))
            throw new AccessDeniedException(absolute.toString());
        this.root = absolute.toRealPath();
    }

    @Override
    public String backendId() {
        return LOCAL_BACKEND;
    }

    private Path legacyDirectory(UUID key, boolean create) throws IOException {
        Objects.requireNonNull(key);
        Path path = root.resolve(key.toString().substring(0, 2));
        if (create)
            try {
                Files.createDirectory(path);
            } catch (FileAlreadyExistsException ignored) {
                // Content-addressed blob already exists from a concurrent write.
            }
        if (!Files.exists(path, NOFOLLOW_LINKS)) throw new NoSuchFileException(path.toString());
        if (!Files.isDirectory(path, NOFOLLOW_LINKS))
            throw new AccessDeniedException(path.toString());
        return path;
    }

    private Path resolveDestination(UUID key, String objectKey, boolean createDirectories)
            throws IOException {
        Objects.requireNonNull(key);
        if (objectKey == null || objectKey.isBlank()) {
            return legacyDirectory(key, createDirectories).resolve(key + ".blob");
        }
        String validated = StorageObjectKeyLayout.validateRelativeKey(objectKey);
        Path destination = root.resolve(validated).normalize();
        if (!destination.startsWith(root) || destination.equals(root)) {
            throw new AccessDeniedException(validated);
        }
        Path parent = destination.getParent();
        if (parent == null) throw new AccessDeniedException(validated);
        if (createDirectories) {
            ensureSubdirectories(parent);
        } else {
            verifySubdirectories(parent);
        }
        return destination;
    }

    private void ensureSubdirectories(Path targetDir) throws IOException {
        Path current = root;
        for (Path segment : root.relativize(targetDir)) {
            current = current.resolve(segment);
            try {
                Files.createDirectory(current);
            } catch (FileAlreadyExistsException ignored) {
                // Content-addressed blob already exists from a concurrent write.
            }
            if (!Files.isDirectory(current, NOFOLLOW_LINKS)) {
                throw new AccessDeniedException(current.toString());
            }
        }
    }

    private void verifySubdirectories(Path targetDir) throws IOException {
        Path current = root;
        for (Path segment : root.relativize(targetDir)) {
            current = current.resolve(segment);
            if (!Files.exists(current, NOFOLLOW_LINKS)) {
                throw new NoSuchFileException(current.toString());
            }
            if (!Files.isDirectory(current, NOFOLLOW_LINKS)) {
                throw new AccessDeniedException(current.toString());
            }
        }
    }

    private static Path stagingFile(Path destination, UUID key, boolean structured) {
        String name = structured ? "." + key + ".upload" : key + ".upload";
        return destination.resolveSibling(name);
    }

    @Override
    public Staged stage(UUID key, InputStream source, long maximumBytes) throws IOException {
        return stageAt(key, null, source, maximumBytes);
    }

    @Override
    public Staged stageAt(UUID key, String objectKey, InputStream source, long maximumBytes)
            throws IOException {
        Objects.requireNonNull(source);
        if (maximumBytes < 0 || maximumBytes == Long.MAX_VALUE)
            throw new IllegalArgumentException("Invalid upload limit");
        boolean structured = objectKey != null && !objectKey.isBlank();
        Path destination = resolveDestination(key, objectKey, true);
        Path staging = stagingFile(destination, key, structured);
        boolean created = false;
        try {
            MessageDigest digest;
            try {
                digest = MessageDigest.getInstance("SHA-256");
            } catch (NoSuchAlgorithmException impossible) {
                throw new IllegalStateException(impossible);
            }
            long size = 0;
            byte[] buffer = new byte[64 * 1024];
            try (FileChannel channel =
                    FileChannel.open(
                            staging,
                            StandardOpenOption.CREATE_NEW,
                            StandardOpenOption.WRITE,
                            NOFOLLOW_LINKS)) {
                created = true;
                while (true) {
                    int count =
                            source.read(
                                    buffer,
                                    0,
                                    (int) Math.min(buffer.length, maximumBytes - size + 1));
                    if (count < 0) break;
                    if (count == 0) continue;
                    if (count > maximumBytes - size) throw new BlobStore.TooLarge();
                    digest.update(buffer, 0, count);
                    ByteBuffer bytes = ByteBuffer.wrap(buffer, 0, count);
                    while (bytes.hasRemaining()) channel.write(bytes);
                    size += count;
                }
                channel.force(true);
            }
            var metadata = new Stored(key, size, HexFormat.of().formatHex(digest.digest()));
            return new Staged() {
                private boolean closed, published;

                public Stored metadata() {
                    return metadata;
                }

                public synchronized void publish() throws IOException {
                    if (closed || published)
                        throw new IllegalStateException("Staged upload already finalized");
                    // Atomic, no-overwrite publication. The coordinator must hold its metadata
                    // fence here.
                    Files.createLink(destination, staging);
                    published = true;
                }

                public synchronized void close() throws IOException {
                    if (closed) return;
                    deleteRegular(staging);
                    closed = true;
                }
            };
        } catch (IOException | RuntimeException | Error failure) {
            if (created)
                try {
                    deleteRegular(staging);
                } catch (IOException cleanup) {
                    failure.addSuppressed(cleanup);
                }
            throw failure;
        }
    }

    private static void deleteRegular(Path file) throws IOException {
        if (Files.exists(file, NOFOLLOW_LINKS) && !Files.isRegularFile(file, NOFOLLOW_LINKS))
            throw new AccessDeniedException(file.toString());
        Files.deleteIfExists(file);
    }

    @Override
    public InputStream open(UUID key) throws IOException {
        return open(key, null);
    }

    @Override
    public InputStream open(UUID key, String objectKey) throws IOException {
        Path file = resolveDestination(key, objectKey, false);
        if (!Files.isRegularFile(file, NOFOLLOW_LINKS))
            throw new NoSuchFileException(file.toString());
        return Channels.newInputStream(
                Files.newByteChannel(file, Set.of(StandardOpenOption.READ, NOFOLLOW_LINKS)));
    }

    @Override
    public void delete(UUID key) throws IOException {
        delete(key, null);
    }

    @Override
    public void delete(UUID key, String objectKey) throws IOException {
        boolean structured = objectKey != null && !objectKey.isBlank();
        Path file;
        try {
            file = resolveDestination(key, objectKey, false);
        } catch (NoSuchFileException absent) {
            return;
        }
        deleteRegular(file);
        deleteRegular(stagingFile(file, key, structured));
    }
}
