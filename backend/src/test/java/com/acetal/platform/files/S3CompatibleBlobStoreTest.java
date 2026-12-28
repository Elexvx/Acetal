package com.acetal.platform.files;

import static org.junit.jupiter.api.Assertions.*;

import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.NoSuchFileException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

class S3CompatibleBlobStoreTest {

    @Test
    void stagesPublishesReadsDeletesAndSignsUrlsAgainstS3CompatibleEndpoint() throws Exception {
        Map<String, byte[]> objects = new ConcurrentHashMap<>();
        AtomicReference<String> lastAuthHeader = new AtomicReference<>();

        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext(
                "/",
                exchange -> {
                    String method = exchange.getRequestMethod();
                    String path = exchange.getRequestURI().getPath();
                    lastAuthHeader.set(exchange.getRequestHeaders().getFirst("Authorization"));

                    if ("HEAD".equals(method) && "/acetal-bucket".equals(path)) {
                        exchange.sendResponseHeaders(200, -1);
                        exchange.close();
                        return;
                    }
                    if ("PUT".equals(method)) {
                        String copySource =
                                exchange.getRequestHeaders().getFirst("x-amz-copy-source");
                        if (copySource != null) {
                            byte[] copied = objects.get(copySource);
                            if (copied == null) {
                                exchange.sendResponseHeaders(404, -1);
                            } else {
                                objects.put(path, copied);
                                exchange.sendResponseHeaders(200, -1);
                            }
                        } else {
                            byte[] body = exchange.getRequestBody().readAllBytes();
                            objects.put(path, body);
                            exchange.sendResponseHeaders(200, -1);
                        }
                        exchange.close();
                        return;
                    }
                    if ("GET".equals(method)) {
                        byte[] body = objects.get(path);
                        if (body == null) {
                            exchange.sendResponseHeaders(404, -1);
                        } else {
                            exchange.sendResponseHeaders(200, body.length);
                            exchange.getResponseBody().write(body);
                        }
                        exchange.close();
                        return;
                    }
                    if ("DELETE".equals(method)) {
                        objects.remove(path);
                        exchange.sendResponseHeaders(204, -1);
                        exchange.close();
                        return;
                    }
                    exchange.sendResponseHeaders(405, -1);
                    exchange.close();
                });
        server.start();
        try {
            int port = server.getAddress().getPort();
            String endpoint = new URI("http", null, "127.0.0.1", port, "", null, null).toString();
            var fixedClock = Clock.fixed(Instant.parse("2026-12-27T12:00:00Z"), ZoneOffset.UTC);
            var store =
                    new S3CompatibleBlobStore(
                            new S3CompatibleBlobStore.Config(
                                    "s3",
                                    endpoint,
                                    "cn-hangzhou",
                                    "acetal-bucket",
                                    "test-ak",
                                    "test-sk",
                                    "tenant-a",
                                    true,
                                    Duration.ofSeconds(5),
                                    Duration.ofSeconds(10)),
                            fixedClock);

            assertTrue(store.healthCheck().healthy());
            assertNotNull(lastAuthHeader.get());
            assertTrue(
                    lastAuthHeader
                            .get()
                            .startsWith(
                                    "AWS4-HMAC-SHA256 Credential=test-ak/20261227/cn-hangzhou/s3/aws4_request"));

            UUID id = UUID.randomUUID();
            byte[] payload = "aliyun-oss-and-aws-s3-ready".getBytes(StandardCharsets.UTF_8);
            var stored = store.put(id, new ByteArrayInputStream(payload), payload.length);
            assertEquals(payload.length, stored.size());
            assertEquals(64, stored.sha256().length());

            try (InputStream in = store.open(id)) {
                assertArrayEquals(payload, in.readAllBytes());
            }

            var presigned = store.presignedDownloadUrl(id, null, Duration.ofMinutes(10));
            assertTrue(presigned.isPresent());
            assertTrue(presigned.get().contains("X-Amz-Algorithm=AWS4-HMAC-SHA256"));
            assertTrue(presigned.get().contains("X-Amz-Signature="));

            assertThrows(
                    BlobStore.TooLarge.class,
                    () ->
                            store.put(
                                    UUID.randomUUID(),
                                    new ByteArrayInputStream(payload),
                                    payload.length - 1));

            store.delete(id);
            assertThrows(NoSuchFileException.class, () -> store.open(id));
        } finally {
            server.stop(0);
        }
    }
}
