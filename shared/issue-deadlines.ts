import type { IssueReference } from "./types";

export interface DeadlineConstraint { at: string; issue: IssueReference | null }
export interface DeadlineConstraints { min: DeadlineConstraint | null; max: DeadlineConstraint | null }
export interface IssueDeadline { at: string; source: IssueReference | null; inherited: boolean }
