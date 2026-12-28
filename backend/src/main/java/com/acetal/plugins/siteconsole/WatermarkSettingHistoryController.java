package com.acetal.plugins.siteconsole;

import com.acetal.platform.common.AdministrationPort;
import com.acetal.platform.settings.SettingHistoryReader;
import org.springframework.web.bind.annotation.*;

@RestController
@com.acetal.platform.modules.ModuleEndpoint("site-console")
@RequestMapping("/api/platform/settings/watermark")
public class WatermarkSettingHistoryController extends SiteSettingHistoryController {
    public WatermarkSettingHistoryController(
            SettingHistoryReader history,
            SiteSettingRollbackService rollback,
            AdministrationPort guard) {
        super("watermark", history, rollback, guard);
    }
}
