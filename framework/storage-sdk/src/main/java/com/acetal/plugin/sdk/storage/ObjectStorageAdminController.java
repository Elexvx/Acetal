/**
 * 对象存储插件共用的管理 HTTP 控制器基类，提供配置读取、保存、连通性测试与默认后端切换端点。
 *
 * <p>Shared base HTTP controller for object-storage plugins exposing settings, connection test, and
 * default write-backend activation endpoints.
 */
package com.acetal.plugin.sdk.storage;

import com.acetal.platform.common.BoundedBody;
import java.util.Objects;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;

public abstract class ObjectStorageAdminController {
    private final ObjectStoragePluginService service;

    protected ObjectStorageAdminController(ObjectStoragePluginService service) {
        this.service = Objects.requireNonNull(service, "service");
    }

    /** 读取当前对象存储插件的脱敏配置与激活状态。 Reads sanitized settings and activation status. */
    @GetMapping("/settings")
    public ObjectStoragePluginService.SettingsView settings() {
        return service.settings();
    }

    /** 保存对象存储参数与加密凭据。 Updates object-storage parameters and encrypted credentials. */
    @PutMapping("/settings")
    public ObjectStoragePluginService.SettingsView updateSettings(
            Authentication auth,
            @RequestBody @BoundedBody(maxBytes = 16 * 1024, errorCode = "storageSettingsInvalid")
                    ObjectStoragePluginService.SettingsUpdate input) {
        return service.updateSettings(auth == null ? "system" : auth.getName(), input);
    }

    /** 执行实时存储桶连通性测试。 Executes a live bucket HEAD connectivity test. */
    @PostMapping("/test")
    public ObjectStoragePluginService.ConnectionTestResult testConnection(
            @RequestBody(required = false)
                    @BoundedBody(maxBytes = 16 * 1024, errorCode = "storageSettingsInvalid")
                    ObjectStoragePluginService.ConnectionTestRequest input) {
        return service.testConnection(input);
    }

    /** 将本插件切换为平台当前默认文件写入后端。 Activates this plugin as the active write backend. */
    @PostMapping("/activate")
    public ObjectStoragePluginService.SettingsView activate(Authentication auth) {
        return service.activateAsDefault(auth == null ? "system" : auth.getName());
    }
}
