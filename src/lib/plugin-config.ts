import { useEffect, useState } from "react";
import type { PluginPublicSettings } from "../../shared/plugins";
import { api } from "./api";

/** `GET /api/plugins`: the current workspace's enabled plugins with their public settings. */
export type PluginConfig = { plugins: PluginPublicSettings[]; baseUrl: string };

export const PLUGIN_CONFIG_REFRESH_MS = 10_000;

/**
 * The workspace's plugin configuration, refreshed every 10 seconds while the
 * page is visible. Like plugin links, it is not refreshed while the page is
 * hidden and catches up when it is shown again. Null until loaded, and when it
 * cannot be read (plugins are for workspace members).
 */
export function usePluginConfig(): PluginConfig | null {
  const [config, setConfig] = useState<PluginConfig | null>(null);
  useEffect(() => {
    let active = true, busy = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function refresh() {
      timer = undefined;
      if (busy || document.visibilityState === "hidden") return;
      busy = true;
      try {
        const result = await api<PluginConfig>("/api/plugins");
        if (active) setConfig((current) => JSON.stringify(current) === JSON.stringify(result) ? current : result);
      } catch { if (active) setConfig(null); }
      finally { busy = false; }
      if (active) timer = setTimeout(refresh, PLUGIN_CONFIG_REFRESH_MS);
    }
    const visible = () => { if (active && document.visibilityState === "visible" && timer === undefined) void refresh(); };
    document.addEventListener("visibilitychange", visible);
    void refresh();
    return () => { active = false; clearTimeout(timer); document.removeEventListener("visibilitychange", visible); };
  }, []);
  return config;
}
