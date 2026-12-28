package com.acetal.platform.common;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.UriUtils;

/**
 * Gives every request a correlation id that appears in each log line (MDC key {@code requestId})
 * and in the {@code X-Request-Id} response header, and writes one access-log line per request. A
 * caller-supplied id is accepted only when it is short and made of safe characters, so it cannot be
 * used for log forging. The query string is never logged because it may carry tokens.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public final class RequestCorrelationFilter extends OncePerRequestFilter {
    public static final String HEADER = "X-Request-Id";
    public static final String MDC_KEY = "requestId";
    static final long DEFAULT_SLOW_REQUEST_THRESHOLD_MS = 1_000L;
    private static final Pattern SAFE = Pattern.compile("[A-Za-z0-9._-]{8,64}");
    private static final Logger access = LoggerFactory.getLogger("acetal.access");
    private static final String PUBLIC_SHARE_PATH = "/api/public/ai/shares/";

    private final long slowRequestThresholdMs;

    public RequestCorrelationFilter() {
        this(DEFAULT_SLOW_REQUEST_THRESHOLD_MS);
    }

    @Autowired
    public RequestCorrelationFilter(
            @Value("${acetal.observability.slow-request-threshold-ms:1000}")
                    long slowRequestThresholdMs) {
        this.slowRequestThresholdMs = Math.max(1L, slowRequestThresholdMs);
    }

    static String resolve(String supplied) {
        return supplied != null && SAFE.matcher(supplied).matches()
                ? supplied
                : UUID.randomUUID().toString();
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String id = resolve(request.getHeader(HEADER));
        MDC.put(MDC_KEY, id);
        response.setHeader(HEADER, id);
        long started = System.nanoTime();
        try {
            chain.doFilter(request, response);
        } finally {
            logAccess(request, response, (System.nanoTime() - started) / 1_000_000);
            MDC.remove(MDC_KEY);
        }
    }

    private void logAccess(HttpServletRequest request, HttpServletResponse response, long ms) {
        String path = request.getRequestURI();
        boolean probe = path.startsWith("/actuator/");
        boolean slow = !probe && ms >= slowRequestThresholdMs;
        if (probe
                ? !access.isDebugEnabled()
                : (slow ? !access.isWarnEnabled() : !access.isInfoEnabled())) return;
        String line =
                (slow ? "[SLOW] " : "")
                        + request.getMethod()
                        + " "
                        + loggedPath(request, path)
                        + " -> "
                        + response.getStatus()
                        + " in "
                        + ms
                        + " ms";
        if (probe) access.debug(line);
        else if (slow) access.warn(line);
        else access.info(line);
    }

    private static String loggedPath(HttpServletRequest request, String path) {
        if (path.contains(PUBLIC_SHARE_PATH)
                || request.getServletPath().startsWith(PUBLIC_SHARE_PATH))
            return PUBLIC_SHARE_PATH + "{token}";
        if (path.indexOf('%') >= 0) {
            try {
                if (UriUtils.decode(path, StandardCharsets.UTF_8).contains(PUBLIC_SHARE_PATH))
                    return PUBLIC_SHARE_PATH + "{token}";
            } catch (IllegalArgumentException malformed) {
                return "<invalid-path>";
            }
        }
        return path;
    }
}
