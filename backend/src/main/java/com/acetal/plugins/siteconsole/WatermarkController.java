package com.acetal.plugins.siteconsole;

import com.acetal.platform.common.*;
import com.acetal.platform.settings.*;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@com.acetal.platform.modules.ModuleEndpoint("site-console")
public class WatermarkController {
    public record View(long version, WatermarkSettings data) {}

    public record Input(long version, WatermarkSettings data, String changeReason) {}

    private final SettingDocuments documents;
    private final AdministrationPort administration;

    public WatermarkController(SettingDocuments documents, AdministrationPort administration) {
        this.documents = documents;
        this.administration = administration;
    }

    @GetMapping("/api/platform/settings/watermark")
    public View read(Authentication auth) {
        administration.requireOperationGlobal(
                auth.getName(), PlatformOperation.BRANDING_WATERMARK_ACCESS);
        return readDocument();
    }

    private View readDocument() {
        var snapshot =
                documents.read("watermark", WatermarkSettings.class, WatermarkSettings::defaults);
        return new View(snapshot.version(), snapshot.data());
    }

    @PutMapping("/api/platform/settings/watermark")
    public View write(
            @BoundedBody(maxBytes = 32768, errorCode = "invalidWatermark") @RequestBody Input input,
            Authentication auth) {
        var saved =
                documents.save(
                        "watermark",
                        input.version(),
                        input.data(),
                        input.changeReason(),
                        auth.getName(),
                        "invalidWatermark",
                        WatermarkSettings::validate);
        return new View(saved.version(), saved.data());
    }
}
