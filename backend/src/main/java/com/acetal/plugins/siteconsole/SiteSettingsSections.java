package com.acetal.plugins.siteconsole;

import com.acetal.platform.common.AdministrationPort;
import com.acetal.platform.common.PlatformOperation;
import com.acetal.platform.common.PlatformPageId;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/**
 * 站点设置各标签页分区映射到站点设置父页面下的细粒度操作权限。 Maps each site-console section tab to its fine-grained operation
 * under the branding parent page.
 */
final class SiteSettingsSections {
    static PlatformOperation operation(String section) {
        if (section == null) throw missing();
        return switch (section) {
            case "branding" -> PlatformOperation.BRANDING_UPDATE;
            case "watermark" -> PlatformOperation.BRANDING_WATERMARK_UPDATE;
            case "agreements" -> PlatformOperation.BRANDING_AGREEMENTS_UPDATE;
            case "maintenance" -> PlatformOperation.BRANDING_MAINTENANCE_UPDATE;
            default -> throw missing();
        };
    }

    static void requireRead(AdministrationPort administration, String actor, String section) {
        if (section == null) throw missing();
        switch (section) {
            case "branding" -> administration.requirePageGlobal(actor, PlatformPageId.BRANDING);
            case "watermark" ->
                    administration.requireOperationGlobal(
                            actor, PlatformOperation.BRANDING_WATERMARK_ACCESS);
            case "agreements" ->
                    administration.requireOperationGlobal(
                            actor, PlatformOperation.BRANDING_AGREEMENTS_ACCESS);
            case "maintenance" ->
                    administration.requireOperationGlobal(
                            actor, PlatformOperation.BRANDING_MAINTENANCE_ACCESS);
            default -> throw missing();
        }
    }

    private static ResponseStatusException missing() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "settingNotFound");
    }

    private SiteSettingsSections() {}
}
