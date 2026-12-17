import sharp from "sharp";

/**
 * Local/offline provider.
 * Expects a local HTTP endpoint that accepts multipart/form-data with:
 * - image (file)                required source image
 * - referenceImage (file)       optional reference/clothing image
 * - prompt (string)             required
 * - width/height (string|int)   optional
 *
 * Response (JSON): { image: "<base64>" } or { result: { image: "<base64>" } }
 * or a binary image response.
 *
 * This lets the app run fully offline when paired with a local model server.
 */
export class LocalHttpProvider {
  constructor() {
    this.name = "local-http";
    this.model = process.env.LOCAL_AI_MODEL || "local-image-model";
    this.url = process.env.LOCAL_AI_URL || "http://127.0.0.1:8188/edit";
    this.timeoutMs = Number(process.env.LOCAL_AI_TIMEOUT_MS || 300000);
  }

  getStatus() {
    return {
      provider: this.name,
      model: this.model,
      configured: Boolean(this.url),
      message: this.url
        ? `Local AI endpoint configured (${this.url}). Make sure your local model server is running.`
        : "Missing LOCAL_AI_URL. Set it in server/.env to use a local/offline model server.",
    };
  }

  async editImage({ imageBuffer, referenceImageBuffer, prompt, options }) {
    if (!this.url) {
      const err = new Error("Local AI URL missing");
      err.statusCode = 503;
      err.safeMessage = "Local AI is not configured. Set LOCAL_AI_URL in server/.env.";
      throw err;
    }

    const prepared = await sharp(imageBuffer)
      .rotate()
      .resize({ width: 1536, height: 1536, fit: "inside", withoutEnlargement: true })
      .png({ compressionLevel: 9 })
      .toBuffer();

    let preparedReference = null;
    if (referenceImageBuffer) {
      preparedReference = await sharp(referenceImageBuffer)
        .rotate()
        .resize({ width: 1536, height: 1536, fit: "inside", withoutEnlargement: true })
        .png({ compressionLevel: 9 })
        .toBuffer();
    }

    const form = new FormData();
    form.append("image", new Blob([prepared], { type: "image/png" }), "input.png");
    if (preparedReference) {
      form.append("referenceImage", new Blob([preparedReference], { type: "image/png" }), "reference.png");
    }
    form.append("prompt", prompt);
    form.append("width", String(options?.width || 1024));
    form.append("height", String(options?.height || 1024));
    if (options?.seed !== undefined) form.append("seed", String(options.seed));
    if (options?.guidance !== undefined) form.append("guidance", String(options.guidance));

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response;
    try {
      response = await fetch(this.url, { method: "POST", body: form, signal: controller.signal });
    } catch (e) {
      const err = new Error("Local AI request failed");
      err.statusCode = 502;
      err.safeMessage = e?.name === "AbortError"
        ? "The local AI server took too long to respond. Make sure the model is loaded and try again."
        : `Could not reach the local AI server at ${this.url}. Make sure your offline model server is running.`;
      throw err;
    } finally {
      clearTimeout(timer);
    }

    const contentType = response.headers.get("content-type") || "";
    if (!response.ok) {
      let detail = "";
      try { detail = contentType.includes("application/json") ? JSON.stringify(await response.json()) : (await response.text()).slice(0, 500); } catch {}
      const err = new Error(`Local AI error (${response.status}): ${detail}`);
      err.statusCode = 502;
      err.safeMessage = detail ? `Local AI server error: ${String(detail).slice(0, 300)}` : `Local AI server returned status ${response.status}.`;
      throw err;
    }

    if (contentType.includes("application/json")) {
      const data = await response.json();
      const b64 = data?.image || data?.result?.image || data?.data?.[0]?.b64_json;
      if (typeof b64 === "string" && b64.length > 0) {
        const clean = b64.replace(/^data:image\/\w+;base64,/, "").replace(/\s/g, "");
        return { image: `data:image/png;base64,${clean}`, mimeType: "image/png", provider: this.name, model: this.model, meta: { width: options?.width || 1024, height: options?.height || 1024, offline: true } };
      }
      const err = new Error("Unexpected local AI response");
      err.statusCode = 502;
      err.safeMessage = "Local AI server returned an unexpected response format. Expected JSON with an 'image' base64 field.";
      throw err;
    }

    const arrayBuf = await response.arrayBuffer();
    const base64 = Buffer.from(arrayBuf).toString("base64");
    const outMime = contentType.startsWith("image/") ? contentType.split(";")[0] : "image/png";
    return { image: `data:${outMime};base64,${base64}`, mimeType: outMime, provider: this.name, model: this.model, meta: { width: options?.width || 1024, height: options?.height || 1024, offline: true } };
  }
}
