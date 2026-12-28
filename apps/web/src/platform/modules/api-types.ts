export interface ModuleInfo {
  /** Added after the required flag; optional so clients can read older backend responses. */
  core?: boolean;
  enabled: boolean;
  required: boolean;
  stateVersion: number;
  suspendedByDependency?: boolean;
  id: string;
  name: string;
  description?: string | null;
  version: string;
  dependencies: string[];
}

export interface ModuleStateChangeResult {
  moduleId: string;
  enabled: boolean;
  version: number;
  suspendedByDependency?: boolean;
  cascadedModules?: string[];
}
