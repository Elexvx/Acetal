package com.acetal.platform.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.acetal.platform.common.PluginExtensionsPort;
import com.acetal.platform.common.PrimaryMethod;
import com.acetal.platform.identity.api.PrimaryMethodProvider;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.function.Function;
import org.junit.jupiter.api.Test;

class AuthenticationMethodAvailabilityServiceTest {
    private static PrimaryMethodProvider provider(String id, PrimaryMethod method, boolean ready) {
        return new PrimaryMethodProvider() {
            @Override
            public String id() {
                return id;
            }

            @Override
            public PrimaryMethod method() {
                return method;
            }

            @Override
            public boolean ready() {
                return ready;
            }
        };
    }

    private static PluginExtensionsPort extensionsOf(List<PrimaryMethodProvider> providers) {
        return new PluginExtensionsPort() {
            @Override
            public <E, R> List<R> extensions(Class<E> type, Function<E, R> call) {
                var results = new ArrayList<R>();
                for (var p : providers) {
                    if (type.isInstance(p)) results.add(call.apply(type.cast(p)));
                }
                return results;
            }
        };
    }

    @Test
    void exposesOnlyMethodsWhosePluginProvidersAreReadyWhileListingInstalledMethods() {
        var plugins =
                extensionsOf(
                        List.of(
                                provider("passkey-auth", PrimaryMethod.PASSKEY, true),
                                provider("email-auth", PrimaryMethod.EMAIL_OTP, true),
                                provider("phone-auth", PrimaryMethod.SMS_OTP, false),
                                provider("wechat-auth", PrimaryMethod.WECHAT, true)));

        var availability = new AuthenticationMethodAvailabilityService(plugins);

        assertEquals(
                Set.of(
                        PrimaryMethod.PASSWORD,
                        PrimaryMethod.PASSKEY,
                        PrimaryMethod.EMAIL_OTP,
                        PrimaryMethod.SMS_OTP,
                        PrimaryMethod.WECHAT),
                availability.installedMethods());
        assertEquals(
                Set.of(
                        PrimaryMethod.PASSWORD,
                        PrimaryMethod.PASSKEY,
                        PrimaryMethod.EMAIL_OTP,
                        PrimaryMethod.WECHAT),
                availability.availableMethods());
    }

    @Test
    void passwordRemainsAvailableWithoutOptionalAuthenticationPlugins() {
        var availability = new AuthenticationMethodAvailabilityService(extensionsOf(List.of()));

        assertEquals(Set.of(PrimaryMethod.PASSWORD), availability.installedMethods());
        assertEquals(Set.of(PrimaryMethod.PASSWORD), availability.availableMethods());
    }

    @Test
    void providerReadinessInfrastructureFailuresAreNotTreatedAsUnconfigured() {
        var failing =
                new PrimaryMethodProvider() {
                    @Override
                    public String id() {
                        return "email-auth";
                    }

                    @Override
                    public PrimaryMethod method() {
                        return PrimaryMethod.EMAIL_OTP;
                    }

                    @Override
                    public boolean ready() {
                        throw new IllegalStateException("database unavailable");
                    }
                };
        var availability =
                new AuthenticationMethodAvailabilityService(extensionsOf(List.of(failing)));

        assertThrows(IllegalStateException.class, availability::availableMethods);
    }
}
