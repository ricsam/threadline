import { describe, expect, test } from "bun:test";
import { browserPlugins } from "./registry";
import { r5dService, r5dTeamUrlExample } from "./r5d";

const settings = (values: Record<string, unknown>) => ({ id: "r5d", values });

describe("the r5d plugin in the browser", () => {
  test("Implement with names the service as the workspace calls it", () => {
    const implement = browserPlugins.find((plugin) => plugin.id === "r5d")!.actions.find((action) => action.id === "implement")!;
    expect(implement.label(settings({ baseUrl: "https://octomerge.dev", team: "acme" }))).toBe("Implement with Octomerge");
    expect(implement.label(settings({ displayName: "" }))).toBe("Implement with Octomerge");
    expect(implement.label(settings({ displayName: " Acme  Agents " }))).toBe("Implement with Acme Agents");
  });

  test("the service: its name, and examples of its team's URLs for the Link work dialog", () => {
    const service = r5dService(settings({ baseUrl: "https://octomerge.dev", team: "acme", displayName: "" }));
    expect(service).toEqual({ name: "Octomerge", baseUrl: "https://octomerge.dev/", team: "acme" });
    expect(r5dTeamUrlExample(service)).toBe("https://octomerge.dev/t/acme/…");
    expect(r5dTeamUrlExample(r5dService(settings({ baseUrl: "https://example.test/r5d/", team: "" })))).toBe("https://example.test/r5d/t/your-team/…");
    // Without settings (a plugin that was just turned off), the dialog still names Octomerge.
    const unknown = r5dService(undefined);
    expect(unknown).toEqual({ name: "Octomerge", baseUrl: null, team: null });
    expect(r5dTeamUrlExample(unknown)).toBe("https://…/t/your-team/…");
    expect(r5dService(settings({ baseUrl: "javascript:alert(1)", team: 5, displayName: "Acme" }))).toEqual({ name: "Acme", baseUrl: null, team: null });
  });
});
