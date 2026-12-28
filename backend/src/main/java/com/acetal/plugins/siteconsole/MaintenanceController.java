package com.acetal.plugins.siteconsole;

import com.acetal.platform.common.AdministrationPort;
import com.acetal.platform.common.BoundedBody;
import com.acetal.platform.common.PageRequest;
import com.acetal.platform.common.PageResult;
import com.acetal.platform.common.PlatformOperation;
import com.acetal.platform.settings.*;
import java.time.Instant;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@com.acetal.platform.modules.ModuleEndpoint("site-console")
public class MaintenanceController {
    public record Input(long version, MaintenanceSettings data, String changeReason) {}

    public record PublicStatus(boolean active, String title, String message, Instant endAt) {}

    private final MaintenanceService service;
    private final AdministrationPort administration;

    public MaintenanceController(MaintenanceService service, AdministrationPort administration) {
        this.service = service;
        this.administration = administration;
    }

    @GetMapping("/api/platform/settings/maintenance")
    public MaintenanceService.View read(Authentication auth) {
        administration.requireOperationGlobal(
                auth.getName(), PlatformOperation.BRANDING_MAINTENANCE_ACCESS);
        return service.read();
    }

    @GetMapping("/api/platform/settings/maintenance/roles")
    public PageResult<MaintenanceService.RoleOption> roles(
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "10") int pageSize,
            @RequestParam(defaultValue = "") String search,
            Authentication auth) {
        administration.requireOperationGlobal(
                auth.getName(), PlatformOperation.BRANDING_MAINTENANCE_ACCESS);
        return service.roles(new PageRequest(page, pageSize, search));
    }

    @PutMapping("/api/platform/settings/maintenance")
    public MaintenanceService.View write(
            @BoundedBody(maxBytes = 32768, errorCode = "invalidMaintenance") @RequestBody
                    Input input,
            Authentication auth) {
        if (input == null)
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.BAD_REQUEST, "invalidMaintenance");
        return service.save(input.data(), auth.getName(), input.version(), input.changeReason());
    }
}
