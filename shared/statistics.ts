export const STATISTICS_DAYS = [7, 30, 90, 365] as const;
export type StatisticsDays = typeof STATISTICS_DAYS[number];

export const STATISTICS_PERIODS = [
  { value: 'current-week', label: 'Current week' },
  { value: 'current-month', label: 'Current month' },
  { value: 'current-quarter', label: 'Current quarter' },
  { value: 'current-half-year', label: 'Current half-year' },
  { value: 'current-year', label: 'Current year' },
  { value: 'last-week', label: 'Last week' },
  { value: 'last-month', label: 'Last month' },
  { value: 'last-quarter', label: 'Last quarter' },
  { value: 'last-half-year', label: 'Last half-year' },
  { value: 'last-year', label: 'Last year' },
] as const;
export type StatisticsPeriod = typeof STATISTICS_PERIODS[number]['value'];

export interface StatisticsDay {
  date: string;
  created: number;
  reopened: number;
  closed: number;
  openTotal: number;
  closedTotal: number;
}
export interface StatisticsRank {
  id: string;
  name: string;
  count: number;
}
export interface StatisticsProject extends StatisticsRank {
  slug: string;
  openCount: number;
}
export interface WorkspaceStatistics {
  /** Actual inclusive UTC calendar days, including partial current days. */
  days: number;
  period: StatisticsPeriod | null;
  startDate: string;
  endDate: string;
  generatedAt: string;
  summary: {
    created: number;
    closed: number;
    reopened: number;
    openNow: number;
    closedNow: number;
    contributors: number;
    activeDays: number;
  };
  daily: StatisticsDay[];
  leaderboards: {
    creators: StatisticsRank[];
    closers: StatisticsRank[];
    tagged: StatisticsRank[];
    tags: StatisticsRank[];
    projects: StatisticsProject[];
  };
  /** Only the viewer's own contribution, including when outside the top ten. */
  personal: { created: number; closed: number; tagged: number };
  /** Discloses that legacy history cannot reconstruct unrecorded transitions. */
  historyNotice: string;
}
