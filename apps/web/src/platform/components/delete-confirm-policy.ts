/**
 * 全局删除操作二次输入确认开关配置（默认全部关闭）。
 * 将对应删除操作的开关改为 true 后，即可直接启用二次输入确认流程，无需修改各页面调用代码。
 */
export const DELETE_CONFIRM_INPUT_POLICY = {
  "users.delete": false,
  "roles.delete": false,
  "online-users.revoke": false,
  "sessions.sign-out-others": false,
  "sessions.sign-out-single": false,
  "files.trash": false,
  "files.purge": false,
  "files.batch-trash": false,
  "files.batch-purge": false,
  "admin-files.trash": false,
  "admin-files.purge": false,
  "admin-files.batch-trash": false,
  "admin-files.batch-purge": false,
  "localization.delete": false,
  "navigation.delete": false,
  "sensitive-words.delete": false,
  "ai-providers.delete": false,
  "ai-conversations.delete": false,
  "plugins.uninstall": false,
  "plugins.delete-data": false,
} as const satisfies Record<string, boolean>;

export type DeleteConfirmPolicyKey = keyof typeof DELETE_CONFIRM_INPUT_POLICY;

export function isDeleteConfirmInputEnabled(key?: DeleteConfirmPolicyKey): boolean {
  return key ? DELETE_CONFIRM_INPUT_POLICY[key] : false;
}
