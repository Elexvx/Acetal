package com.acetal.platform.common;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * 通过 L1 宿主契约桥接可选 AI 插件；当 AI 模块未启用时平滑降级为空提供方列表。 Preserves the host L1 text-generation contract while
 * delegating to the optional AI plugin and degrading gracefully to an empty list when disabled.
 */
@Component
public final class AiTextGenerationBridge implements AiTextGenerationPort {
    private final ObjectProvider<PluginServicesPort> plugins;

    public AiTextGenerationBridge(ObjectProvider<PluginServicesPort> plugins) {
        this.plugins = plugins;
    }

    @Override
    public List<Provider> available() {
        try {
            return plugins.getObject()
                    .service(
                            "ai",
                            AiTextGenerationServicePort.class,
                            AiTextGenerationServicePort::available);
        } catch (ResponseStatusException unavailable) {
            if (unavailable.getStatusCode().value() == 503) {
                return List.of();
            }
            throw unavailable;
        }
    }

    @Override
    public String chat(UUID providerId, String modelName, List<Map<String, String>> messages) {
        return plugins.getObject()
                .service(
                        "ai",
                        AiTextGenerationServicePort.class,
                        provider -> provider.chat(providerId, modelName, messages));
    }
}
