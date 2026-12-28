package com.acetal.plugins.siteconsole;

import com.acetal.platform.common.AdministrationPort;
import com.acetal.platform.settings.SettingHistoryReader;
import org.springframework.web.bind.annotation.*;

@RestController
@com.acetal.platform.modules.ModuleEndpoint("site-console")
@RequestMapping("/api/platform/settings/agreements")
public class AgreementsSettingHistoryController extends SiteSettingHistoryController {
    public AgreementsSettingHistoryController(
            SettingHistoryReader history,
            SiteSettingRollbackService rollback,
            AdministrationPort guard) {
        super("agreements", history, rollback, guard);
    }
}
