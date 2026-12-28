# 企业级 IAM / RBAC 权限授权、按钮级门禁与插件权限接入契约

本文档定义 Acetal 平台的统一身份与访问管理（IAM）、基于角色与数据范围的访问控制（Scoped RBAC）、按钮级前后端合取门禁以及插件权限注册规范。所有宿主模块、核心内置模块（`platformCore`）与可选扩展插件（`optionalExtensions` 及第三方离线包）均须遵循本契约，并受 `tests/permission-architecture-contract.test.mjs`、`tests/default-roles-baseline-contract.test.mjs`、`tests/architecture-governance.test.mjs` 及后端 JUnit 契约测试持续校验。

## 1. 四层能力边界模型（4-Tier Capability Model）

参照主流云厂商与大型企业级中台（AWS IAM / Google Cloud IAM / 阿里云 RAM）职责分离原则，平台所有路由与 API 严格划分为四个能力层级，严禁将个人普惠自服务能力与后台治理权限混同：

| 层级 | 面向主体 | 路由清单声明 | API 规则声明 | 数据隔离边界与典型场景 |
| --- | --- | --- | --- | --- |
| Tier 0 公开与验签回调 | 匿名访客、外部支付网关 | 不进入工作台菜单 | `publicAccess: true`（仅限白名单前缀 GET，或精确 POST + `signedCallback: true`） | 公开品牌信息、登录/注册/找回密码、微信支付与支付宝原始报文验签回调 |
| Tier 1 已认证个人自服务 | 任意已登录账号（含零管理权限的普通用户） | `permission: null`, `global: false` | `authenticatedOnly: true`, `global: false`, `authorities: []` | 服务端强制按当前登录主体（`created_by = actor` 或 `user_id = actorId`）隔离：工作台首页、账号资料与安全中心、我的文件（`/api/account/files`）、个人 MFA 绑定（`/api/mfa/account`）、个人站内信（`/api/account/notifications`）、**我的支付收银台（`/api/plugins/payment-core/account/*`）** |
| Tier 2 数据范围受控业务管理 | 部门主管、人事、客服、运营专员 | `permission: "platform:<page>:access"`, `global: false`, `scopedOperations: [...]` | `authorityScopes` 显式标注 `"scoped"` 或 `"global"` | 按角色 `dataScope`（`SELF` < `ORGANIZATION` < `SUBTREE` < `ALL`）取页面可见集与动作可见集的交集：用户列表、组织管理、工单反馈管理、智能体用户配额、MFA 管理员重置 |
| Tier 3 全局平台治理与商户后台 | 系统管理员、财务管理员、安全管理员 | `permission: "platform:<page>:access"`, `global: true` | `global: true`, `allAuthorities: ["platform:<page>:access", "platform:<page>:<action>"]` | 仅当操作者在 `ALL` 范围全局持有该权限时放行：角色管理、站点与认证策略、消息渠道与连接测试、商户支付渠道密钥配置、全渠道订单对账与退款、平台模块安装启停 |

### 核心红线：个人支付收银台与商户财务后台分离

1. **普通用户如何付钱（Tier 1 自服务收银台）**：任何已登录用户访问 `工作空间 -> 我的支付`（`/dashboard/my-payments`）及 `/api/plugins/payment-core/account/{providers,orders}` 时，仅依赖登录态（`authenticatedOnly: true`）。服务端强制绑定 `created_by = auth.getName()`，仅返回已就绪渠道标识（`providerId` + `configured` 布尔值，零配置详情与零密钥暴露），允许创建本人订单、展示可信支付二维码、查询本人订单状态、关闭本人未支付订单；跨账号访问订单 ID 一律返回 `404 paymentOrderNotFound`，跨账号复用幂等键一律返回 `409 idempotencyConflict`。
2. **财务与管理员如何管钱（Tier 3 商户后台）**：商户密钥读写（`settings-read` / `settings-update`）、全平台订单检索（`orders-read`）、后台人工建单（`orders-create`）、后台查单关单（`orders-manage`）与全额退款（`orders-refund`）严格保留在 `支付管理`（`global: true`），普通用户绝不持有、也绝不接触退款与商户凭据接口。

## 2. 权限编码、目录分层与零孤儿映射契约

### 2.1 权限编码规范

1. 所有受控权限统一采用三段式小写 kebab-case：`platform:<page-or-resource-id>:<action>`。
2. 页面入口权限固定为 `platform:<page-id>:access`；页面内独立动作固定为具体业务动词（如 `create`、`update`、`delete`、`import`、`export`、`test`、`replay`、`reset-password`、`assign-roles`、`assign-organizations`、`orders-refund`）。
3. **严禁通配符与含糊授权**：严禁出现 `*` 通配符；新增或演进权限严禁使用笼统的 `:write` 或 `:manage` 聚合码替代具体按钮动作。
4. **显式独立存储（零隐式级联）**：页面访问权限与每一个按钮动作权限在 `platform_role_authority` 中各自独立持久化。勾选动作不会自动勾选页面访问，取消页面访问也不会静默清空已勾选动作；当角色勾选了某动作但未勾选所属页面访问时，权限树必须显式标黄提示“已选中，但需要先授予页面访问权限才能使用”。

### 2.2 权限树两级来源分层（对齐 `plugins/module-tiers.json`）

角色管理权限树（`/api/platform/permission-catalog`）严格按 `plugins/module-tiers.json` 划分为两棵一级根节点：

1. **`平台权限`（`source: "platform"`）**：包含宿主内核目录（`PlatformPermissionCatalog`：`modules`、`audit`、`dictionaries`）以及全部 14 个 `platformCore` 核心模块（`directory`、`authentication-console`、`profile-console`、`site-console`、`navigation-console`、`file-console`、`file-retention`、`notifications`、`smtp-settings`、`sms-settings`、`delivery-console`、`monitoring`、`event-console`、`personal-files`）。
2. **`插件权限`（`source: "plugin"`）**：仅包含当前已安装的可选扩展插件（`optionalExtensions`：`organizations`、`ai`、`mfa`、`feedback`、`localization`、`sensitive-words`、`payment-core`、`wechat-pay`、`alipay-pay`）以及管理员上传安装的第三方业务插件。插件卸载后，其权限立即退出活跃目录与 `/api/auth/me` 有效权限集合；角色上已保存的授权记录予以保留，重装后按当前目录恢复生效。
3. **零未映射孤儿权限**：每一项活跃权限必须归属于某个受管工作台路由（作为 `route.permission` 或 `route.operations` 成员），正常生产与开发目录下 `尚未映射到页面的权限`（`unmappedPermissions`）必须为空集。
4. **8 语种完整翻译**：所有 `permissionGroups[*].title`、`permissions[*].label` 与 `routes[*].label` 必须在 `apps/web/src/platform/i18n/messages/{zh-cn,zh-tw,en,ja,ko,fr,es,de}.ts` 中拥有非空翻译键值，禁止回退显示原始英文键名或硬编码单语种文本。

## 3. 按钮级合取门禁契约（Conjunctive Page + Action Gate）

所有管理能力必须在前后端同时落实“页面级准入 + 按钮级操作”双重校验：

1. **HTTP 网关与控制器契约**：
   - 宿主接口由 `PlatformHttpPermissionPolicy` 统一映射 `PlatformPageId` 与 `PlatformOperation`；插件接口必须在 `plugin.json` 的 `apiRules` 中达到 100% 覆盖（无规则覆盖的 `@RestController` 方法在插件加载期直接失败关闭）。
   - 执行任何写操作或独立受控查询时，请求主体必须**同时**满足所属页面的 `:access` 权限与该动作的 `:<action>` 权限（合取关系 `PageAccess ∧ Operation`），并在服务层通过 `AdministrationPort`（如 `requireOperationGlobal`、`requireOperationUser`、`requirePage`）复核数据范围与目标可见性。
2. **前端菜单与按钮精确绑定契约**：
   - 导航与路由可见性仅消费 `route.permission`（`global: true` 的路由消费 `effectiveGlobalAuthorities`）。
   - `manifest.ts` 中声明的每一个 `operations.<actionKey>` 必须在对应前端模块（`module.tsx` / 页面组件）中通过 `hasOperation("<actionKey>")`、`hasRouteOperation("<routeId>", "<actionKey>")` 或 `canOperateSection(...)` 绑定到具体按钮、抽屉或受控查询：
     - 无对应动作权限时，写按钮隐藏或禁用，独立受控查询（如 `mfa-management` 的 `read`、`users` 的 `read-roles`）禁止在无权限时自动触发请求导致页面报错 403。
     - 同一页面内的不同按钮权限必须彼此独立生效（例如仅授予 `platform:sms:access` + `platform:sms:test` 而不授予 `platform:sms:update` 时，表单与“保存”按钮保持只读禁用，而“测试连接”按钮独立可用）。
     - 角色视角预览（`readOnlyPreview === true`）激活时，所有前端写按钮统一进入只读态，后端同步拦截一切非只读变更请求。
3. **前置依赖提示（`requires` 元数据）**：
   - 当某个按钮的完整交互依赖另一项权限提供的数据源时（例如 `platform:users:assign-organizations` 依赖 `platform:organizations:access` 加载组织树、`platform:mfa:management-reset` 依赖 `platform:mfa:management-read` 加载绑定列表、支付 `orders-create/manage/refund` 依赖 `orders-read`），必须在 `permissionGroups[*].permissions[*].requires` 中显式声明。
   - `RolePermissionPicker` 对已勾选但缺失 `requires` 前置项的权限实时展示黄色预警提示，辅助管理员配齐闭环权限，同时保持零隐式越权勾选。

## 4. 角色委派上限、数据范围天花板与默认注册角色安全契约

1. **权限委派单调不放大定律（Monotonic Non-Amplification）**：
   - 编辑角色本身时，操作者必须在全局范围（`ALL`）持有目标角色原有的全部有效权限及本次新增的全部权限。
   - 向用户分配或撤销角色时，操作者在目标角色每一项有效权限上的持有范围等级（`SELF(0) < ORGANIZATION(1) < SUBTREE(2) < ALL(3)`）均不得低于该角色的 `dataScope`。
   - 若目标角色含有当前操作者无法委派的有效权限，角色编辑抽屉自动锁定为只读并展示明确告警；单个禁用复选框通过 Tooltip 明确告知禁用原因。
2. **插件安装与首次引导特权（`platform:modules:install`）**：
   - `platform:modules:install` 只能在角色同时包含当前全量宿主平台权限时保存；仅全局持有全量宿主平台权限及 `platform:modules:install` 的完整平台管理员可执行新安装插件权限的首次引导委派（记录 `role.pluginPermission.bootstrap:<authority>` 审计）。
3. **公开自注册默认角色硬边界（Default Public-Registration Role Invariant）**：
   - 绑定至 `platform_registration_policy.default_role_id` 的默认角色（基线为 `user` 普通用户）直接面向潜在公开注册流量，后端强制校验 `enabled = true`、`dataScope = "SELF"` 且权限集合不得超出 `RegistrationRolePort.SELF_SERVICE_AUTHORITIES` 白名单（越界修改返回 `409 registrationRoleInUse`）。
   - 权限树在编辑该角色时必须置顶展示内联说明横幅，并在禁用复选框上提示“新账号默认角色不可授予后台管理权限，请新建独立角色进行授权”。所有员工、运营、财务与分级管理员权限均通过新建业务角色并分配给对应用户实现（一个用户可叠加多个角色，有效权限取并集，每项权限的数据范围取所绑启用角色中的最宽范围）。

## 5. 插件权限标准接入范式

新增或扩展业务插件时，必须同步对齐以下四处声明：

1. **`plugins/<plugin-id>/plugin.json`**：
   - `formatVersion: 2`，`sdkVersion: "2"`（推荐）。
   - `permissions`：声明本插件拥有的全部 `platform:<plugin-id>:<action>` 列表。
   - `permissionGroups`：提供全部 8 语种已翻译的 `title`、`label` 及必要的 `requires` 前置权限列表。
   - `routes`：管理页声明唯一 `permission`（`:access`）与 `operations` 动作映射；个人自服务页声明 `permission: null, global: false`。
   - `apiRules`：覆盖插件内全部 `@RestController` 接口；管理写接口使用 `allAuthorities` 同时列出页面 `:access` 与动作权限；个人自服务接口使用 `authenticatedOnly: true` 并置于 `/api/plugins/<plugin-id>/account/*`。
2. **`plugins/<plugin-id>/frontend/manifest.ts`**：与 `plugin.json` 的 `id`、`version`、`dependencies`、`routes`（含 `operations`、`accessScope`、`scopedOperations`、`global`）保持严格一致。
3. **`plugins/<plugin-id>/frontend/module.tsx`**：通过 `hasOperation("<action>")` 与 `readOnlyPreview` 将按钮权限逐一注入页面组件。
4. **后端 Controller 与 Service**：控制器标注 `@ModuleEndpoint("<plugin-id>")`，所有个人自服务查询与变更在仓储 SQL 条件中强制绑定当前认证主体，所有管理动作在服务层通过 `AdministrationPort` 复核权限与数据范围并写入 `AuditPort`。

## 6. 可执行契约门禁验证命令

每次修改权限、角色、用户分配或插件清单后，必须通过以下自动化契约门禁：

```bash
node --test tests/permission-architecture-contract.test.mjs tests/default-roles-baseline-contract.test.mjs tests/architecture-governance.test.mjs tests/api-contract-governance.test.mjs tests/routes.test.mjs plugins/directory/frontend/roles/role-permission-model.test.ts
pnpm i18n:check
pnpm check:core-comments
pnpm typecheck
pnpm plugins:typecheck
```
