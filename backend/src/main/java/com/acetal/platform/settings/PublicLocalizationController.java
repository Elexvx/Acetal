package com.acetal.platform.settings;

import com.acetal.platform.modules.ModuleEndpoint;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 提供内置语言列表与空覆盖词典包的公开只读接口，避免未启用外部本地化插件时前端控制台产生 404 噪音。 Public read-only endpoints for built-in
 * locales and empty runtime message bundles so the frontend stays free of 404 noise when no
 * external localization plugin is installed.
 */
@ModuleEndpoint("platform")
@RestController
@RequestMapping("/api/public/localization")
public class PublicLocalizationController {
    public record LocaleEntry(String locale, String displayName) {}

    public record BundleResponse(String locale, Map<String, String> messages) {}

    private static final List<LocaleEntry> BUILTIN_LOCALES =
            List.of(
                    new LocaleEntry("zh-CN", "简体中文"),
                    new LocaleEntry("zh-TW", "繁體中文"),
                    new LocaleEntry("en", "English"),
                    new LocaleEntry("ja", "日本語"),
                    new LocaleEntry("ko", "한국어"),
                    new LocaleEntry("fr", "Français"),
                    new LocaleEntry("es", "Español"),
                    new LocaleEntry("de", "Deutsch"));

    @GetMapping("/locales")
    public List<LocaleEntry> locales() {
        return BUILTIN_LOCALES;
    }

    @GetMapping("/bundle/{locale}")
    public BundleResponse bundle(@PathVariable String locale) {
        return new BundleResponse(locale, Map.of());
    }
}
