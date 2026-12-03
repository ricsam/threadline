/** A view operation refused locally, before or instead of a server write.
 * `kind` lets the CLI choose an exit code; MCP reports every failure as a tool error. */
export class ViewOperationError extends Error {
  constructor(message: string, readonly kind: "usage" | "access" | "failure" = "usage") {
    super(message);
  }
}
