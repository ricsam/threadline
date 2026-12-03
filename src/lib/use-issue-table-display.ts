import { useEffect, useState } from "react";
import {
  defaultIssueColumns,
  issueColumnsStorageKey,
  normalizeIssueColumns,
  type IssueColumnPreference,
} from "./issue-table-columns";
import {
  issuePageSizeStorageKey,
  normalizeIssuePageSize,
  readIssuePageSize,
} from "./issue-pagination";
import { useNotification } from "../components/ui/snackbar";

export interface IssueTableDisplayState {
  columnPreferences: IssueColumnPreference[];
  saveColumns: (columns: IssueColumnPreference[]) => void;
  configuringColumns: boolean;
  setConfiguringColumns: (open: boolean) => void;
  pageSize: number;
  setPageSize: (size: number) => void;
  visibleColumnCount: number;
  totalColumnCount: number;
  hasCustomColumns: boolean;
}

/** Shared column visibility and page-size state used by IssueTable and the Bar 1 Display popover. */
export function useIssueTableDisplay({
  userId,
  preferenceScope,
  includeProject,
  columnPreferenceScope,
}: {
  userId: string;
  preferenceScope: string;
  includeProject: boolean;
  columnPreferenceScope?: string;
}): IssueTableDisplayState {
  const notify = useNotification();
  const storageKey = `${issueColumnsStorageKey(userId, includeProject)}${
    columnPreferenceScope ? `:view:${encodeURIComponent(columnPreferenceScope)}` : ""
  }`;
  const [columnState, setColumnState] = useState(() => ({
    key: storageKey,
    value: (() => {
      try {
        return normalizeIssueColumns(JSON.parse(localStorage.getItem(storageKey) || "null"), includeProject);
      } catch {
        return defaultIssueColumns(includeProject);
      }
    })(),
  }));
  const columnPreferences =
    columnState.key === storageKey
      ? columnState.value
      : (() => {
          try {
            return normalizeIssueColumns(JSON.parse(localStorage.getItem(storageKey) || "null"), includeProject);
          } catch {
            return defaultIssueColumns(includeProject);
          }
        })();

  useEffect(() => {
    if (columnState.key !== storageKey) {
      setColumnState({ key: storageKey, value: columnPreferences });
    }
  }, [storageKey, columnState.key]);

  const [configuringColumns, setConfiguringColumns] = useState(false);

  const saveColumns = (columns: IssueColumnPreference[]) => {
    const normalized = normalizeIssueColumns(columns, includeProject);
    setColumnState({ key: storageKey, value: normalized });
    try {
      localStorage.setItem(storageKey, JSON.stringify(normalized));
    } catch {
      notify("Columns updated for this visit, but browser storage is unavailable.", "error");
    }
    setConfiguringColumns(false);
  };

  const pageSizeKey = issuePageSizeStorageKey(userId, preferenceScope);
  const [pageSizePreference, setPageSizePreference] = useState(() => ({
    key: pageSizeKey,
    value: readIssuePageSize(pageSizeKey),
  }));
  const pageSize =
    pageSizePreference.key === pageSizeKey
      ? pageSizePreference.value
      : readIssuePageSize(pageSizeKey);

  useEffect(() => {
    if (pageSizePreference.key !== pageSizeKey) {
      setPageSizePreference({ key: pageSizeKey, value: readIssuePageSize(pageSizeKey) });
    }
  }, [pageSizeKey, pageSizePreference.key]);

  const setPageSize = (value: number) => {
    const size = normalizeIssuePageSize(value);
    setPageSizePreference({ key: pageSizeKey, value: size });
    try {
      localStorage.setItem(pageSizeKey, JSON.stringify(size));
    } catch {
      notify("Rows per page updated for this visit, but browser storage is unavailable.", "error");
    }
  };

  const defaults = defaultIssueColumns(includeProject);
  const visibleColumnCount = columnPreferences.filter((c) => c.visible).length;
  const hasCustomColumns =
    columnPreferences.length !== defaults.length ||
    columnPreferences.some((col, index) => col.key !== defaults[index]?.key || col.visible !== defaults[index]?.visible);

  return {
    columnPreferences,
    saveColumns,
    configuringColumns,
    setConfiguringColumns,
    pageSize,
    setPageSize,
    visibleColumnCount,
    totalColumnCount: columnPreferences.length,
    hasCustomColumns,
  };
}
