import type { ImageContent } from "@modelcontextprotocol/server";

export const MCP_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const imageTypes = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const tooLarge = () => new Error("Image exceeds the 5 MiB MCP limit; use the authenticated attachment download or upload a smaller image.");

/** Only consume an authorized internal attachment response, never a caller URL. */
export async function mcpImageContent(response: Response): Promise<{ image: ImageContent; size: number }> {
  const mimeType = response.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  // MIME comes from Threadline's upload signature sniffing, not the filename or Markdown.
  if (!imageTypes.has(mimeType)) {
    await response.body?.cancel();
    throw new Error("Unsupported image type; MCP images support PNG, JPEG, GIF and WebP attachments only.");
  }
  const length = response.headers.get("Content-Length");
  if (length !== null && Number(length) > MCP_IMAGE_MAX_BYTES) {
    await response.body?.cancel();
    throw tooLarge();
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Image attachment is empty");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MCP_IMAGE_MAX_BYTES) {
        await reader.cancel();
        throw tooLarge();
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  if (!size) throw new Error("Image attachment is empty");
  return { image: { type: "image", data: Buffer.concat(chunks, size).toString("base64"), mimeType }, size };
}
