/**
 * 订阅浏览器在线与离线事件，为缺省页与网络恢复提供实时连通性状态。
 * Subscribe to browser online and offline events to provide real-time connectivity state for fallback pages and recovery.
 */
"use client";

import { useSyncExternalStore } from "react";

function subscribeOnlineStatus(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function readOnlineStatus() {
  if (typeof navigator === "undefined" || typeof navigator.onLine !== "boolean") {
    return true;
  }
  return navigator.onLine;
}

export function useOnlineStatus(): boolean {
  return useSyncExternalStore(subscribeOnlineStatus, readOnlineStatus, () => true);
}
