/**
 * 平台通用表单格式校验函数，与后端设置校验规则保持一致，用于在表单项下方直接给出明确格式提示。
 * Shared form format validators aligned with backend setting constraints for inline field-level feedback.
 */

const CONTROL_CHAR = /[\u0000-\u001F\u007F-\u009F]/;
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const WATERMARK_TOKEN = /\{\{([A-Za-z][A-Za-z0-9_]*)\}\}/g;
const WATERMARK_VARIABLES = new Set(["username", "nickname", "realName", "userId"]);
const RP_ID_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const IPV4 = /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const SMS_IDENTIFIER = /^[A-Za-z0-9_-]+$/;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/** Matches backend SettingUrls.valid: empty, relative `/...` (not `//`), or http(s)://host without userinfo. */
export function isSettingUrl(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  if (raw.length > 2000) return false;
  if (raw === "") return true;
  if (raw.includes("\\") || CONTROL_CHAR.test(raw)) return false;
  if (raw.startsWith("/")) {
    if (raw.startsWith("//")) return false;
    try {
      const parsed = new URL(raw, "https://placeholder.invalid");
      return parsed.origin === "https://placeholder.invalid" && !/\s/.test(raw);
    } catch {
      return false;
    }
  }
  return isHttpUrl(raw);
}

/** Strict http:// or https:// URL without credentials, whitespace, backslashes, or control chars. */
export function isHttpUrl(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  if (!raw || raw.length > 2000 || raw.includes("\\") || CONTROL_CHAR.test(raw) || /\s/.test(raw)) return false;
  try {
    const url = new URL(raw);
    return (url.protocol === "http:" || url.protocol === "https:")
      && Boolean(url.hostname)
      && !url.username
      && !url.password;
  } catch {
    return false;
  }
}

/** Strict origin (scheme + host + optional port, no path/query/hash/userinfo). */
export function isOriginUrl(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  const value = raw.trim();
  if (!value || value.length > 253 || value.includes("\\") || CONTROL_CHAR.test(value) || /\s/.test(value)) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    if (!url.hostname || url.username || url.password) return false;
    if ((url.pathname && url.pathname !== "/") || url.search || url.hash) return false;
    return value.replace(/\/$/, "") === url.origin;
  } catch {
    return false;
  }
}

/** WebAuthn RP ID: domain hostname, localhost, or IPv4 (no scheme, port, or path). */
export function isRpId(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  const value = raw.trim().toLowerCase();
  if (!value || value.length > 253 || CONTROL_CHAR.test(value)) return false;
  if (value === "localhost" || IPV4.test(value)) return true;
  if (value.startsWith(".") || value.endsWith(".") || value.includes("..")) return false;
  const labels = value.split(".");
  return labels.length >= 2 && labels.every(label => RP_ID_LABEL.test(label));
}

export function isHexColor(raw: unknown): boolean {
  return typeof raw === "string" && HEX_COLOR.test(raw);
}

export function watermarkLinesError(lines: string[] = [], personalized = false): "lines" | "template" | null {
  if (lines.length > 6 || lines.some(line => line.length > 200)) return "lines";
  if (!personalized) return null;
  for (const line of lines) {
    let lastIndex = 0;
    WATERMARK_TOKEN.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = WATERMARK_TOKEN.exec(line)) !== null) {
      const between = line.slice(lastIndex, match.index);
      if (between.includes("{") || between.includes("}") || !WATERMARK_VARIABLES.has(match[1])) {
        return "template";
      }
      lastIndex = WATERMARK_TOKEN.lastIndex;
    }
    const tail = line.slice(lastIndex);
    if (tail.includes("{") || tail.includes("}")) return "template";
  }
  return null;
}

export function isSmsEndpointValid(raw: unknown, provider: string): boolean {
  if (typeof raw !== "string") return false;
  const value = raw.trim();
  if (!value) return true;
  if (value.length > 2000 || value.includes("\\") || CONTROL_CHAR.test(value) || /\s/.test(value)) return false;
  try {
    const url = new URL(value);
    const local = LOCAL_HOSTS.has(url.hostname);
    const webhook = provider === "webhook" || provider === "";
    if (!url.hostname || url.username || url.password || url.search || url.hash) return false;
    const protocolOk = url.protocol === "https:" || (webhook && local && url.protocol === "http:");
    if (!protocolOk) return false;
    if (!webhook && url.port !== "" && url.port !== "443") return false;
    if (provider === "huawei") {
      return /^smsapi\.[a-z0-9-]+\.myhuaweicloud\.com$/.test(url.hostname)
        && url.pathname === "/sms/batchSendSms/v1";
    }
    return true;
  } catch {
    return false;
  }
}

export function isSmsTemplateValid(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  const value = raw.trim();
  if (!value || value.length > 500 || CONTROL_CHAR.test(value)) return false;
  if (!value.includes("{code}")) return false;
  return !value.replaceAll("{code}", "").replaceAll("{minutes}", "").includes("{");
}

export function isSmsTemplateParamsValid(raw: unknown, expectObject: boolean): boolean {
  if (typeof raw !== "string") return false;
  const value = raw.trim();
  if (!value) return true;
  if (value.length > 2000) return false;
  try {
    const parsed = JSON.parse(value);
    if (expectObject) {
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
    } else if (!Array.isArray(parsed)) {
      return false;
    }
    const values = expectObject ? Object.values(parsed as Record<string, unknown>) : (parsed as unknown[]);
    if (values.length > 20) return false;
    let hasCode = false;
    for (const item of values) {
      if (typeof item !== "string" || item.length > 256 || CONTROL_CHAR.test(item)) return false;
      if (item.includes("{code}")) hasCode = true;
      if (item.includes("{phone}") || item.replaceAll("{code}", "").replaceAll("{minutes}", "").includes("{")) {
        return false;
      }
    }
    return hasCode;
  } catch {
    return false;
  }
}

export function isSmsIdentifier(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  return raw === "" || SMS_IDENTIFIER.test(raw);
}
