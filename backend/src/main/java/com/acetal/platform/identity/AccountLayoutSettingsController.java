package com.acetal.platform.identity;

import com.acetal.platform.common.BoundedBody;
import com.acetal.platform.common.ContentPolicyExempt;
import com.acetal.platform.modules.ModuleEndpoint;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@ModuleEndpoint("identity")
@RequestMapping("/api/account/layout-settings")
public class AccountLayoutSettingsController {
    private final AccountLayoutSettingsService service;

    public AccountLayoutSettingsController(AccountLayoutSettingsService service) {
        this.service = service;
    }

    @GetMapping
    public AccountLayoutSettingsService.LayoutSettingsResponse read(Authentication actor) {
        return service.read(actor.getName());
    }

    @PutMapping
    @ContentPolicyExempt
    public AccountLayoutSettingsService.LayoutSettingsResponse save(
            Authentication actor,
            @RequestBody @BoundedBody(maxBytes = 2048, errorCode = "invalidLayoutSettings")
                    AccountLayoutSettingsService.LayoutSettingsPayload input) {
        return service.save(actor.getName(), input);
    }

    @DeleteMapping
    @ContentPolicyExempt
    public AccountLayoutSettingsService.LayoutSettingsResponse reset(Authentication actor) {
        return service.reset(actor.getName());
    }
}
