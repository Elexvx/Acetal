package com.acetal.platform.common;

import java.util.Set;

/**
 * 对象存储写入后端动态路由契约；供对象存储插件查询或切换平台默认写入后端，并在卸载停用时安全回退到本地磁盘。
 *
 * <p>Dynamic write-backend routing contract allowing object-storage plugins to inspect or activate
 * the platform's default write backend and safely fall back to local disk on shutdown/uninstall.
 */
public interface BlobStorageRoutingPort {
    /** 返回当前默认写入后端标识（若插件已停用则自动回退到 local）。 Returns the active default write backend id. */
    String activeWriteBackend();

    /** 返回所有已注册的内置与插件存储后端标识。 Returns all registered built-in and plugin backend ids. */
    Set<String> registeredBackends();

    /** 将指定已注册后端切换为当前默认写入后端。 Switches the active write backend to a registered provider. */
    void setActiveWriteBackend(String backendId);

    /**
     * 供已启用且配置完成的对象存储插件激活自身为默认写入后端（允许在插件启动阶段调用）。 Activates a configured storage plugin backend as
     * the default write backend (safe during plugin startup).
     */
    void activatePluginWriteBackend(String backendId);

    /** 若当前默认写入后端正是该插件，则安全回退到 local 本地磁盘。 Falls back to local disk if this backend is active. */
    void resetToLocalDefaultIfActive(String backendId);
}
