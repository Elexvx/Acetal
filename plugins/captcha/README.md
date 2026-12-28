# Acetal 人机验证插件 (`captcha`)

独立可选扩展插件，提供人机验证（图形文字、滑块与语音替代）的后台策略管理界面与配置接口，安装后自动嵌入「认证与安全」的「人机验证」页签。

## 构建

```bash
node scripts/build-plugins.mjs captcha
```

产物位于 `plugins/captcha/dist/captcha-1.0.0.acetal-plugin.zip`，可在控制台「模块管理」中在线或离线导入安装，也可直接迁出至 `Elexvx/Acetal-Plugins`。
