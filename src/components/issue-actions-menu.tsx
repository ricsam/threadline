import { useEffect, useRef, useState } from "react";
import { Copy, Link2, Pencil, Plus, SquareArrowOutUpRight, Trash2 } from "lucide-react";
import type { Comment, DeletedIssue, Issue } from "../../shared/types";
import { useWorkspace } from "../lib/workspace";
import { issueDeletionBlocker, mayDeleteIssue } from "../lib/issue-deletion";
import { usePluginConfig } from "../lib/plugin-config";
import { mayUsePluginActions } from "./plugin-issue";
import { browserPlugins } from "../plugins/registry";
import { httpUrl, r5dService } from "../plugins/r5d";
import { R5dLinkWorkDialog } from "./r5d-work";
import { ActionMenu, type ActionMenuItem } from "./ui/action-menu";
import { DeleteIssuesDialog } from "./delete-issues-dialog";
import { useNotification } from "./ui/snackbar";

/** Coherent ⋮ menu in an issue's header: Copy Markdown, Edit, Plugin work, New issue, and Delete. */
export function IssueActionsMenu({
  issue,
  comments = [],
  body,
  canEdit = false,
  isEditing = false,
  onEdit,
  onNewIssue,
  lockReason,
  unsavedChanges,
  onDeleted,
}: {
  issue: Issue;
  comments?: Comment[];
  /** Current Markdown body (draft or persisted) copied by Copy Markdown. */
  body: string;
  canEdit?: boolean;
  isEditing?: boolean;
  onEdit?: () => void;
  onNewIssue?: () => void;
  /** Why deleting must wait, such as a save in flight. */
  lockReason?: string;
  /** Unsaved body edits or comment drafts that deleting discards. */
  unsavedChanges: boolean;
  onDeleted: (deleted: DeletedIssue) => void;
}) {
  const { user, users, workspace, projects } = useWorkspace();
  const notify = useNotification();
  const trigger = useRef<HTMLButtonElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [linkingWork, setLinkingWork] = useState(false);

  const pluginConfig = usePluginConfig();
  const canUsePlugins = !!pluginConfig && mayUsePluginActions(issue, projects);
  const r5dSettings = canUsePlugins ? pluginConfig.plugins.find((plugin) => plugin.id === "r5d") : undefined;
  const r5d = r5dSettings ? r5dService(r5dSettings) : null;
  const configuredActions = canUsePlugins
    ? pluginConfig.plugins.flatMap((settings) =>
        (browserPlugins.find((plugin) => plugin.id === settings.id)?.actions || []).map((action) => ({
          ...action,
          label: action.label(settings),
          key: `${settings.id}:${action.id}`,
          settings,
        })),
      )
    : [];

  const [prepared, setPrepared] = useState<{ key: string; urls: Record<string, string> }>({ key: "", urls: {} });
  const prepKey = canUsePlugins
    ? JSON.stringify({ id: issue.id, updatedAt: issue.updatedAt, commentCount: comments.length, plugins: configuredActions.map((a) => a.key) })
    : "";
  useEffect(() => {
    if (!canUsePlugins || !pluginConfig || !configuredActions.length) {
      setPrepared({ key: prepKey, urls: {} });
      return;
    }
    let active = true;
    void Promise.all(
      configuredActions.map(async (action) => {
        try {
          const url = await action.prepare(action.settings, { issue, comments, users, baseUrl: pluginConfig.baseUrl });
          return [action.key, url] as const;
        } catch {
          return [action.key, ""] as const;
        }
      }),
    ).then((entries) => {
      if (active) setPrepared({ key: prepKey, urls: Object.fromEntries(entries) });
    });
    return () => { active = false; };
  }, [prepKey]);

  async function copyMarkdown() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(body);
      notify("Issue Markdown copied to clipboard.");
    } catch {
      notify("Could not copy Markdown. Allow clipboard access and try again.", "error");
    }
  }

  const canDelete = mayDeleteIssue(issue, user, workspace);
  const blocker = canDelete ? issueDeletionBlocker(issue, user, workspace, projects) ?? lockReason : undefined;

  const items: ActionMenuItem[] = [
    {
      id: "copy-markdown",
      label: "Copy Markdown",
      icon: <Copy size={14} strokeWidth={1.85} aria-hidden="true" />,
      onSelect: () => void copyMarkdown(),
    },
    ...(canEdit && !isEditing && onEdit
      ? [
          {
            id: "edit-issue",
            label: "Edit issue",
            icon: <Pencil size={14} strokeWidth={1.85} aria-hidden="true" />,
            onSelect: onEdit,
          },
        ]
      : []),
    ...(r5d
      ? [
          {
            id: "link-r5d-work",
            label: `Link ${r5d.name} work…`,
            icon: <Link2 size={14} strokeWidth={1.85} aria-hidden="true" />,
            separated: true,
            onSelect: () => setLinkingWork(true),
          },
        ]
      : []),
    ...configuredActions.map((action, index) => {
      const rawUrl = prepared.key === prepKey ? prepared.urls[action.key] : "";
      const url = rawUrl ? httpUrl(rawUrl) : null;
      const Icon = action.icon ?? SquareArrowOutUpRight;
      return {
        id: `plugin:${action.key}`,
        label: action.label,
        icon: <Icon size={14} strokeWidth={1.85} aria-hidden="true" />,
        separated: !r5d && index === 0,
        disabled: !url,
        onSelect: () => {
          if (url) window.open(url, "_blank", "noopener,noreferrer");
        },
      };
    }),
    ...(onNewIssue
      ? [
          {
            id: "new-issue",
            label: "New issue",
            icon: <Plus size={14} strokeWidth={1.9} aria-hidden="true" />,
            separated: true,
            onSelect: onNewIssue,
          },
        ]
      : []),
    ...(canDelete
      ? [
          {
            id: "delete-issue",
            label: "Delete issue…",
            icon: <Trash2 size={14} strokeWidth={1.85} aria-hidden="true" />,
            tone: "danger" as const,
            separated: true,
            disabled: !!blocker,
            onSelect: () => setConfirming(true),
          },
        ]
      : []),
  ];

  return (
    <>
      <ActionMenu label="Issue actions" triggerRef={trigger} note={blocker} items={items} />
      {linkingWork && r5d && (
        <R5dLinkWorkDialog
          issueId={issue.id}
          issueNumber={issue.number}
          service={r5d}
          open
          onOpenChange={(open) => { if (!open) setLinkingWork(false); }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true });
          }}
        />
      )}
      {confirming && (
        <DeleteIssuesDialog
          issues={[issue]}
          unsavedChanges={unsavedChanges}
          onClose={() => setConfirming(false)}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true });
          }}
          onDeleted={(deleted) => {
            setConfirming(false);
            onDeleted(deleted[0] ?? issue);
          }}
        />
      )}
    </>
  );
}
