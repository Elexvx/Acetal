export type DataScopeValue = "SELF" | "ORGANIZATION" | "SUBTREE" | "CUSTOM" | "ALL";
export type Role = {
  id: string;
  code: string;
  name: string;
  enabled: boolean;
  version: number;
  dataScope: DataScopeValue;
  fileQuotaBytesLimit: number | null;
  fileQuotaFilesLimit: number | null;
  authorities: string[];
  authorityScopes?: Record<string, DataScopeValue>;
  customOrganizationIds?: string[];
  defaultRegistrationRole: boolean;
};
export type UserRoles = {
  version: number;
  dataScope: DataScopeValue;
  roleIds: string[];
};
