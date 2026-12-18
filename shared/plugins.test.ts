import { describe, expect, test } from "bun:test";
import { pluginRegistry, r5dDisplayName, R5D_DEFAULT_NAME, R5D_NAME_MAX_LENGTH, withPluginName } from "./plugins";

describe("the r5d service's display name", () => {
  test("is Octomerge unless the plugin's Display name setting names it", () => {
    expect(R5D_DEFAULT_NAME).toBe("Octomerge");
    for (const values of [undefined, null, {}, { displayName: "" }, { displayName: "   " }, { displayName: 42 }, { displayName: null }, { team: "acme" }])
      expect(r5dDisplayName(values)).toBe("Octomerge");
    expect(r5dDisplayName({ displayName: "Acme Agents" })).toBe("Acme Agents");
  });

  test("is one trimmed line, and a name beyond the limit falls back to Octomerge", () => {
    expect(r5dDisplayName({ displayName: "  Acme \n\t Agents\u0007 " })).toBe("Acme Agents");
    expect(r5dDisplayName({ displayName: "x".repeat(R5D_NAME_MAX_LENGTH) })).toBe("x".repeat(40));
    expect(r5dDisplayName({ displayName: "x".repeat(R5D_NAME_MAX_LENGTH + 1) })).toBe("Octomerge");
  });
});

describe("plugin texts", () => {
  const r5d = pluginRegistry.find((plugin) => plugin.id === "r5d")!;

  test("the r5d plugin keeps its ID and is named Octomerge, with {name} in its texts", () => {
    expect(r5d).toMatchObject({ id: "r5d", name: "Octomerge" });
    expect(r5d.fields.map((field) => field.name)).toEqual(["baseUrl", "team", "apiKey", "displayName", "launchPrompt", "projects"]);
    const named = withPluginName(r5d, r5d.name);
    expect(named.description).toBe("Implement issues with Octomerge and follow shared team sessions. Sharing is chosen for each launch in Octomerge, not here. Threadline shows status only while the session is shared with this team. Its CLI commands are threadline plugin otti, and its MCP tools otti_links_get, otti_link_add and otti_link_remove.");
    expect(named.fields.map((field) => field.label)).toEqual(["Octomerge base URL", "Team URL name", "Team API key", "Display name", "Launch prompt", "Project mappings"]);
    expect(JSON.stringify(named)).not.toContain("{name}");
    // Other placeholders stay literal: {url} is the launch prompt's own.
    expect(named.fields.find((field) => field.name === "launchPrompt")!.description).toBe("Optional, up to 2,048 characters. Use {url} for the issue URL; all other text stays literal. Blank keeps Octomerge's default message. Visible to every member of this workspace — do not include secrets.");
  });

  test("fill every {name} of a plugin's texts with the name, literally, and change nothing else", () => {
    const plugin = {
      id: "example", name: "Example", description: "{name} and {name}.",
      fields: [
        { name: "url", label: "{name} URL", type: "url" as const, required: true, description: "Where {name} runs." },
        { name: "rows", label: "Rows", type: "project-table" as const, columns: [{ name: "path", label: "{name} path", type: "text" as const }] },
      ],
    };
    const named = withPluginName(plugin, "R$&D $1");
    expect(named).toEqual({
      id: "example", name: "R$&D $1", description: "R$&D $1 and R$&D $1.",
      fields: [
        { name: "url", label: "R$&D $1 URL", type: "url", required: true, description: "Where R$&D $1 runs." },
        { name: "rows", label: "Rows", type: "project-table", columns: [{ name: "path", label: "R$&D $1 path", type: "text" }] },
      ],
    });
    expect(plugin.description).toBe("{name} and {name}.");
    expect(withPluginName(pluginRegistry[0]!, "GitHub")).toEqual(pluginRegistry[0]!);
  });
});
