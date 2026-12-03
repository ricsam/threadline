import { Bot, type LucideIcon } from "lucide-react";
import { r5dDisplayName, type PluginPublicSettings } from "../../shared/plugins";
import { r5dLaunchUrl, type IssueActionContext } from "./r5d";

export interface BrowserPlugin {
  id: string;
  actions: {
    id: string;
    /** The action's name in this workspace, which can name the plugin's service as the workspace calls it. */
    label: (settings: PluginPublicSettings) => string;
    /** Shown beside the label where the action is a menu item, such as a board card's menu. */
    icon?: LucideIcon;
    prepare: (settings: PluginPublicSettings, context: IssueActionContext) => Promise<string>;
  }[];
}
// First-party compiled modules only. Settings never supply executable code.
export const browserPlugins: BrowserPlugin[] = [
  // Implement with Octomerge, or the workspace's Display name for the service.
  { id: "r5d", actions: [{ id: "implement", label: (settings) => `Implement with ${r5dDisplayName(settings.values)}`, icon: Bot, prepare: r5dLaunchUrl }] },
];
