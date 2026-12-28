package com.acetal.platform.moduleadmin;

import com.acetal.platform.common.BoundedBody;
import java.util.List;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@com.acetal.platform.modules.ModuleEndpoint("platform")
@RestController
@RequestMapping("/api/platform/modules")
public class ModuleAdminController {
    private final ModuleAdminService service;
    private final com.acetal.platform.plugins.PluginRuntime plugins;
    private final com.acetal.platform.modules.ModuleRegistry registry;

    public ModuleAdminController(
            ModuleAdminService service,
            com.acetal.platform.plugins.PluginRuntime plugins,
            com.acetal.platform.modules.ModuleRegistry registry) {
        this.service = service;
        this.plugins = plugins;
        this.registry = registry;
    }

    @GetMapping
    public List<ModuleAdminService.View> list(Authentication auth) {
        return service.list(auth == null ? null : auth.getName());
    }

    @PutMapping("/{id}/state")
    public ModuleAdminService.State change(
            @PathVariable String id,
            @RequestBody @BoundedBody(maxBytes = 4096, errorCode = "invalidModuleChange")
                    ModuleAdminService.Change input,
            Authentication auth) {
        if (registry.isPlugin(id) && !plugins.isCoreModule(id)) {
            if (input == null || input.enabled() == null || input.version() == null)
                throw new org.springframework.web.server.ResponseStatusException(
                        org.springframework.http.HttpStatus.BAD_REQUEST, "invalidModuleChange");
            var state =
                    plugins.change(
                            auth.getName(), id, input.enabled(), input.version(), input.reason());
            return new ModuleAdminService.State(
                    state.moduleId(),
                    state.enabled(),
                    state.version(),
                    state.suspendedByDependency(),
                    state.cascadedModules());
        }
        return service.change(auth.getName(), id, input);
    }
}
