import {
  clearStoredLayoutSettings,
  defaultLayoutSettings,
  normalizeAccountLayoutSettings,
  normalizeLayoutSettings,
  readStoredLayoutSettings,
  writeStoredLayoutSettings,
  type AccountLayoutSettingsPayload,
  type LayoutSettingsValue,
} from "./layout-settings";

export type AccountLayoutSettingsResponse = {
  settings: AccountLayoutSettingsPayload | null;
};

type Transport = {
  load: (signal: AbortSignal) => Promise<AccountLayoutSettingsResponse>;
  save: (value: AccountLayoutSettingsPayload, signal: AbortSignal) => Promise<AccountLayoutSettingsResponse>;
  reset: (signal: AbortSignal) => Promise<AccountLayoutSettingsResponse>;
  apply: (settings: LayoutSettingsValue, dark?: boolean) => void;
};

/** 将页面布局配置读写严格隔离在当前登录用户维度，并在切换账号时取消在途请求，避免串号污染。 */
export function createAccountLayoutSettingsSync(transport: Transport) {
  let owner: string | null = null;
  let generation = 0;
  let revision = 0;
  let controller = new AbortController();
  let pending: Promise<unknown> = Promise.resolve();

  function currentOwner() {
    return owner;
  }

  async function setAccount(account: string | null) {
    if (owner === account) return;
    owner = account;
    generation += 1;
    revision += 1;
    controller.abort();
    controller = new AbortController();
    pending = Promise.resolve();

    if (!owner) {
      transport.apply({ ...defaultLayoutSettings });
      return;
    }

    const activeOwner = owner;
    const cached = readStoredLayoutSettings(activeOwner);
    if (cached) {
      transport.apply(normalizeLayoutSettings(cached), cached.dark);
    } else {
      transport.apply({ ...defaultLayoutSettings });
    }

    const expectedGeneration = generation;
    const expectedRevision = revision;
    try {
      const result = await transport.load(controller.signal);
      if (generation !== expectedGeneration || revision !== expectedRevision) return;
      if (result.settings) {
        const normalized = normalizeAccountLayoutSettings(result.settings);
        writeStoredLayoutSettings(activeOwner, normalized);
        transport.apply(normalizeLayoutSettings(normalized), normalized.dark);
      } else {
        clearStoredLayoutSettings(activeOwner);
        transport.apply({ ...defaultLayoutSettings });
      }
    } catch {
      // 网络异常时保留当前用户本地缓存或默认布局，不覆盖服务端记录。
    }
  }

  function save(input: AccountLayoutSettingsPayload): Promise<void> {
    if (!owner) return Promise.reject(new Error("authenticationRequired"));
    const activeOwner = owner;
    const normalized = normalizeAccountLayoutSettings(input);
    revision += 1;
    const expectedGeneration = generation;
    const expectedRevision = revision;
    const signal = controller.signal;
    const saved = pending.catch(() => {}).then(async () => {
      if (generation !== expectedGeneration || signal.aborted) return;
      try {
        const response = await transport.save(normalized, signal);
        if (generation !== expectedGeneration || signal.aborted) return;
        const committed = normalizeAccountLayoutSettings(response.settings ?? normalized);
        writeStoredLayoutSettings(activeOwner, committed);
        transport.apply(normalizeLayoutSettings(committed), committed.dark);
      } catch (error) {
        if (generation === expectedGeneration && revision === expectedRevision) throw error;
      }
    });
    pending = saved;
    return saved;
  }

  function reset(): Promise<void> {
    if (!owner) return Promise.reject(new Error("authenticationRequired"));
    const activeOwner = owner;
    revision += 1;
    const expectedGeneration = generation;
    const expectedRevision = revision;
    const signal = controller.signal;
    const cleared = pending.catch(() => {}).then(async () => {
      if (generation !== expectedGeneration || signal.aborted) return;
      try {
        await transport.reset(signal);
        if (generation !== expectedGeneration || signal.aborted) return;
        clearStoredLayoutSettings(activeOwner);
        transport.apply({ ...defaultLayoutSettings }, false);
      } catch (error) {
        if (generation === expectedGeneration && revision === expectedRevision) throw error;
      }
    });
    pending = cleared;
    return cleared;
  }

  return {
    currentOwner,
    setAccount,
    save,
    reset,
    dispose: () => {
      owner = null;
      generation += 1;
      controller.abort();
    },
  };
}
