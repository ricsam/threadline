import { describe, expect, test } from "bun:test";
import { MCP_IMAGE_MAX_BYTES, mcpImageContent } from "./mcp-image-content";

describe("bounded MCP image content", () => {
  test.each(["image/png", "image/jpeg", "image/gif", "image/webp"])("preserves authorized %s bytes as an MCP image, not JSON text", async (mime) => {
    const bytes = new Uint8Array([1, 2, 3, 255]);
    const result = await mcpImageContent(new Response(bytes, { headers: { "Content-Type": mime } }));
    expect(result).toEqual({ size: 4, image: { type: "image", mimeType: mime, data: Buffer.from(bytes).toString("base64") } });
  });

  test("accepts the exact byte cap", async () => {
    const result = await mcpImageContent(new Response(new Uint8Array(MCP_IMAGE_MAX_BYTES), { headers: { "Content-Type": "image/png" } }));
    expect(result.size).toBe(MCP_IMAGE_MAX_BYTES);
    expect(Buffer.from(result.image.data, "base64").byteLength).toBe(MCP_IMAGE_MAX_BYTES);
  });

  test("enforces streaming limit despite absent or dishonest Content-Length", async () => {
    for (const length of [undefined, "1", "invalid"]) {
      let cancelled = false;
      let reads = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          reads++;
          controller.enqueue(new Uint8Array(1024 * 1024));
        },
        cancel() { cancelled = true; },
      });
      await expect(mcpImageContent(new Response(stream, { headers: { "Content-Type": "image/png", ...(length ? { "Content-Length": length } : {}) } }))).rejects.toThrow("5 MiB");
      expect(cancelled).toBe(true);
      expect(reads).toBeLessThanOrEqual(7);
    }
  });

  test("rejects oversized declared length without consuming the stream", async () => {
    let cancelled = false;
    const stream = new ReadableStream({ cancel() { cancelled = true; } });
    await expect(mcpImageContent(new Response(stream, { headers: { "Content-Type": "image/png", "Content-Length": String(MCP_IMAGE_MAX_BYTES + 1) } }))).rejects.toThrow("5 MiB");
    expect(cancelled).toBe(true);
  });

  test.each(["image/svg+xml", "text/html", "application/octet-stream", "", "image/avif"])("rejects unsupported MIME %s", async (mime) => {
    await expect(mcpImageContent(new Response("data", { headers: { "Content-Type": mime } }))).rejects.toThrow("Unsupported image type");
  });

  test("rejects empty images", async () => {
    for (const body of [null, new Uint8Array()]) {
      await expect(mcpImageContent(new Response(body, { headers: { "Content-Type": "image/png" } }))).rejects.toThrow("empty");
    }
  });
});
