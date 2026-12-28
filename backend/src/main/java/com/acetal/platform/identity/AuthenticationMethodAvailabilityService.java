package com.acetal.platform.identity;

import com.acetal.platform.common.PluginExtensionsPort;
import com.acetal.platform.common.PrimaryMethod;
import com.acetal.platform.identity.api.AuthenticationMethodAvailabilityPort;
import com.acetal.platform.identity.api.PrimaryMethodProvider;
import java.util.EnumSet;
import java.util.Set;
import org.springframework.stereotype.Service;

/**
 * Resolves installed and ready primary authentication methods dynamically from active plugins.
 * Password login is built into the identity core; Passkey, Email OTP, SMS OTP, and WeChat are
 * contributed by independent authentication plugins.
 */
@Service
public class AuthenticationMethodAvailabilityService
        implements AuthenticationMethodAvailabilityPort {
    private final PluginExtensionsPort plugins;

    public AuthenticationMethodAvailabilityService(PluginExtensionsPort plugins) {
        this.plugins = plugins;
    }

    @Override
    public Set<PrimaryMethod> installedMethods() {
        var methods = EnumSet.of(PrimaryMethod.PASSWORD);
        for (PrimaryMethod method :
                plugins.extensions(PrimaryMethodProvider.class, PrimaryMethodProvider::method)) {
            if (method != null) methods.add(method);
        }
        return Set.copyOf(methods);
    }

    @Override
    public Set<PrimaryMethod> availableMethods() {
        var methods = EnumSet.of(PrimaryMethod.PASSWORD);
        for (PrimaryMethod method :
                plugins.extensions(
                        PrimaryMethodProvider.class,
                        provider -> provider.ready() ? provider.method() : null)) {
            if (method != null) methods.add(method);
        }
        return Set.copyOf(methods);
    }
}
