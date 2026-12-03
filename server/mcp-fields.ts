import { z } from "zod";

/** MCP input fields shared by the core tools and plugin-contributed tools. */
export const issueIdField = z.string().regex(/^[1-9][0-9]*$/).max(16).refine((id) => Number.isSafeInteger(Number(id)), "Issue ID must be a safe integer").describe("Internal issue ID returned by issue_list/issue_lookup, not the workspace-local display number");
export const issueNumberField = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
/** Exactly one of them identifies an issue in the selected workspace. */
export const issueTarget = { issueId: issueIdField.optional(), number: issueNumberField.optional().describe("Workspace-local display number; supply exactly one of number or issueId") };
