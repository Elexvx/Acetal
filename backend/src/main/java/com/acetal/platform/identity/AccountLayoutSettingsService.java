package com.acetal.platform.identity;

import com.acetal.platform.common.AuthorizationContextBoundaryPort;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

@Service
public class AccountLayoutSettingsService {
    public record LayoutSettingsPayload(
            Boolean dark,
            String layout,
            String contentWidth,
            Boolean fixedHeader,
            Boolean fixSiderbar,
            String siderMenuType,
            Boolean splitMenus,
            String colorPrimary,
            Boolean colorWeak,
            Boolean headerRender,
            Boolean footerRender,
            Boolean menuRender,
            Boolean menuHeaderRender) {}

    public record LayoutSettingsResponse(LayoutSettingsPayload settings) {}

    private static final Pattern HEX_COLOR = Pattern.compile("^#[0-9a-fA-F]{6}$");
    private static final String DEFAULT_LAYOUT = "side";
    private static final String DEFAULT_CONTENT_WIDTH = "Fluid";
    private static final String DEFAULT_SIDER_MENU_TYPE = "sub";
    private static final String DEFAULT_COLOR_PRIMARY = "#1677ff";

    private final AccountLayoutSettingsRepository repository;
    private final ObjectMapper mapper;
    private final AuthorizationContextBoundaryPort authorizationBoundary;

    public AccountLayoutSettingsService(
            AccountLayoutSettingsRepository repository, ObjectMapper mapper) {
        this(repository, mapper, null);
    }

    @Autowired
    public AccountLayoutSettingsService(
            AccountLayoutSettingsRepository repository,
            ObjectMapper mapper,
            AuthorizationContextBoundaryPort authorizationBoundary) {
        this.repository = repository;
        this.mapper = mapper;
        this.authorizationBoundary = authorizationBoundary;
    }

    @Transactional(readOnly = true)
    public LayoutSettingsResponse read(String actor) {
        var saved =
                repository
                        .find(actor)
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        if (saved.rawJson() == null || saved.rawJson().isBlank()) {
            return new LayoutSettingsResponse(null);
        }
        try {
            var parsed = mapper.readValue(saved.rawJson(), LayoutSettingsPayload.class);
            return new LayoutSettingsResponse(normalizeLenient(parsed));
        } catch (RuntimeException error) {
            return new LayoutSettingsResponse(null);
        }
    }

    @Transactional
    public LayoutSettingsResponse save(String actor, LayoutSettingsPayload input) {
        if (authorizationBoundary != null) authorizationBoundary.lockAndValidateCurrentRequest();
        if (input == null) throw invalid();
        LayoutSettingsPayload normalized = normalizeStrict(input);
        String json;
        try {
            json = mapper.writeValueAsString(normalized);
        } catch (RuntimeException error) {
            throw invalid();
        }
        if (!repository.save(actor, json)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        return new LayoutSettingsResponse(normalized);
    }

    @Transactional
    public LayoutSettingsResponse reset(String actor) {
        if (authorizationBoundary != null) authorizationBoundary.lockAndValidateCurrentRequest();
        if (!repository.save(actor, null)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        return new LayoutSettingsResponse(null);
    }

    static LayoutSettingsPayload normalizeStrict(LayoutSettingsPayload input) {
        String layout =
                input.layout() == null ? DEFAULT_LAYOUT : requireLayout(input.layout().trim());
        String contentWidth =
                DEFAULT_LAYOUT.equals(layout)
                        ? DEFAULT_CONTENT_WIDTH
                        : (input.contentWidth() == null
                                ? DEFAULT_CONTENT_WIDTH
                                : requireContentWidth(input.contentWidth().trim()));
        String siderMenuType =
                input.siderMenuType() == null
                        ? DEFAULT_SIDER_MENU_TYPE
                        : requireSiderMenuType(input.siderMenuType().trim());
        String colorPrimary =
                input.colorPrimary() == null
                        ? DEFAULT_COLOR_PRIMARY
                        : requireHexColor(input.colorPrimary().trim());
        return new LayoutSettingsPayload(
                Boolean.TRUE.equals(input.dark()),
                layout,
                contentWidth,
                Boolean.TRUE.equals(input.fixedHeader()),
                input.fixSiderbar() == null || input.fixSiderbar(),
                siderMenuType,
                "mix".equals(layout) && Boolean.TRUE.equals(input.splitMenus()),
                colorPrimary,
                Boolean.TRUE.equals(input.colorWeak()),
                Boolean.FALSE.equals(input.headerRender()) ? Boolean.FALSE : null,
                Boolean.FALSE.equals(input.footerRender()) ? Boolean.FALSE : null,
                Boolean.FALSE.equals(input.menuRender()) ? Boolean.FALSE : null,
                Boolean.FALSE.equals(input.menuHeaderRender()) ? Boolean.FALSE : null);
    }

    private static LayoutSettingsPayload normalizeLenient(LayoutSettingsPayload input) {
        if (input == null) return null;
        String layout =
                input.layout() != null
                                && ("side".equals(input.layout())
                                        || "top".equals(input.layout())
                                        || "mix".equals(input.layout()))
                        ? input.layout()
                        : DEFAULT_LAYOUT;
        String contentWidth =
                DEFAULT_LAYOUT.equals(layout)
                        ? DEFAULT_CONTENT_WIDTH
                        : ("Fixed".equals(input.contentWidth()) ? "Fixed" : DEFAULT_CONTENT_WIDTH);
        String siderMenuType =
                "group".equals(input.siderMenuType()) ? "group" : DEFAULT_SIDER_MENU_TYPE;
        String colorPrimary =
                input.colorPrimary() != null
                                && HEX_COLOR.matcher(input.colorPrimary().trim()).matches()
                        ? input.colorPrimary().trim()
                        : DEFAULT_COLOR_PRIMARY;
        return new LayoutSettingsPayload(
                Boolean.TRUE.equals(input.dark()),
                layout,
                contentWidth,
                Boolean.TRUE.equals(input.fixedHeader()),
                input.fixSiderbar() == null || input.fixSiderbar(),
                siderMenuType,
                "mix".equals(layout) && Boolean.TRUE.equals(input.splitMenus()),
                colorPrimary,
                Boolean.TRUE.equals(input.colorWeak()),
                Boolean.FALSE.equals(input.headerRender()) ? Boolean.FALSE : null,
                Boolean.FALSE.equals(input.footerRender()) ? Boolean.FALSE : null,
                Boolean.FALSE.equals(input.menuRender()) ? Boolean.FALSE : null,
                Boolean.FALSE.equals(input.menuHeaderRender()) ? Boolean.FALSE : null);
    }

    private static String requireLayout(String value) {
        if ("side".equals(value) || "top".equals(value) || "mix".equals(value)) return value;
        throw invalid();
    }

    private static String requireContentWidth(String value) {
        if ("Fluid".equals(value) || "Fixed".equals(value)) return value;
        throw invalid();
    }

    private static String requireSiderMenuType(String value) {
        if ("sub".equals(value) || "group".equals(value)) return value;
        throw invalid();
    }

    private static String requireHexColor(String value) {
        if (HEX_COLOR.matcher(value).matches()) return value;
        throw invalid();
    }

    private static ResponseStatusException invalid() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalidLayoutSettings");
    }
}
