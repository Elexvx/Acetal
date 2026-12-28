package com.acetal.plugins.siteconsole;

import com.acetal.platform.common.AdministrationPort;
import com.acetal.platform.settings.SettingHistoryReader;
import org.springframework.web.bind.annotation.*;

@RestController
@com.acetal.platform.modules.ModuleEndpoint("site-console")
@RequestMapping("/api/platform/settings/maintenance")
public class MaintenanceSettingHistoryController extends SiteSettingHistoryController {
    public MaintenanceSettingHistoryController(
            SettingHistoryReader history,
            SiteSettingRollbackService rollback,
            AdministrationPort guard) {
        super("maintenance", history, rollback, guard);
    }
}
