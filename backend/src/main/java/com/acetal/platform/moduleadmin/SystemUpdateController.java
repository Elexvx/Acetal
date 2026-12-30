/**
 * 基座平台更新控制器，暴露状态读取、远端版本检查与受控更新触发接口，复用现有平台模块权限策略。 Base platform update controller exposing status,
 * remote check, and guarded apply endpoints under existing platform module permissions.
 */
package com.acetal.platform.moduleadmin;

import com.acetal.platform.common.BoundedBody;
import com.acetal.platform.modules.ModuleEndpoint;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 基座平台更新 REST 接口。 REST endpoints for single-base platform updates. */
@ModuleEndpoint("platform")
@RestController
@RequestMapping("/api/platform/modules/system-update")
public class SystemUpdateController {
    private final SystemUpdateService service;

    public SystemUpdateController(SystemUpdateService service) {
        this.service = service;
    }

    @GetMapping("/status")
    public SystemUpdateService.Status status() {
        return service.status();
    }

    @PostMapping("/check")
    public SystemUpdateService.Status check() {
        return service.check();
    }

    @PostMapping("/apply")
    public SystemUpdateService.Status apply(
            @RequestBody(required = false)
                    @BoundedBody(maxBytes = 1024, errorCode = "invalidSystemUpdateRequest")
                    SystemUpdateService.ApplyRequest request,
            Authentication auth) {
        boolean confirmDirty = request != null && Boolean.TRUE.equals(request.confirmDirty());
        return service.apply(auth == null ? "system" : auth.getName(), confirmDirty);
    }
}
