import sharp from "sharp";

/**
 * Cloudflare Workers AI provider using FLUX.2 [klein] 4B.
 * Uses the real Workers AI image editing/generation endpoint with multipart input.
 * Docs: https://developers.cloudflare.com/changelog/post/2026-01-15-flux-2-klein-4b-workers-ai/
 */
export class CloudflareFlux2KleinProvider {
  constructor() {
    this.name = "cloudflare-workers-ai";
    this.model = process.env.CLOUDFLARE_MODEL || "@cf/black-forest-labs/flux-2-klein-4b";
    this.accountId = process.env.CLOUDFLARE_ACCOUNT_ID || "";
    this.apiToken = process.env.CLOUDFLARE_API_TOKEN || "";
  }

  getStatus() {
    const configured = Boolean(this.accountId && this.apiToken);
    return {
      provider: this.name,
      model: this.model,
      configured,
      message: configured
        ? "Cloudflare Workers AI is configured."
        : "Missing CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN. Add them to server/.env to enable real AI editing.",
    };
  }

  async editImage({ imageBuffer, mimeType, referenceImageBuffer, referenceMimeType, prompt, options }) {
    if (!this.accountId || !this.apiToken) {
      const err = new Error("Cloudflare credentials missing");
      err.statusCode = 503;
      err.safeMessage =
        "AI service is not configured. Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in server/.env, then restart the server.";
      throw err;
    }

    // FLUX.2 [klein] requires input images to be smaller than 512x512 for multi-reference.
    // We also resize to keep uploads reliable and within model expectations.
    const prepared = await sharp(imageBuffer)
      .rotate() // respect EXIF orientation
      .resize({ width: 512, height: 512, fit: "inside", withoutEnlargement: true })
      .png({ compressionLevel: 9 })
      .toBuffer();

    let preparedReference = null;
    if (referenceImageBuffer) {
      preparedReference = await sharp(referenceImageBuffer)
        .rotate()
        .resize({ width: 512, height: 512, fit: "inside", withoutEnlargement: true })
        .png({ compressionLevel: 9 })
        .toBuffer();
    }

    const form = new FormData();
    // The model uses input_image_0..3 for reference images. We pass the uploaded photo as input_image_0.
    const inputBlob = new Blob([prepared], { type: "image/png" });
    form.append("input_image_0", inputBlob, "input.png");
    if (preparedReference) {
      const refBlob = new Blob([preparedReference], { type: "image/png" });
      form.append("input_image_1", refBlob, "reference.png");
    }

    // Prompt references the image(s) explicitly for reliable edits.
    const fullPrompt = preparedReference
      ? `Use input_image_0 as the source photo to edit. Use input_image_1 as the clothing/reference image. Apply the clothing/outfit from input_image_1 onto the person in input_image_0 so the result looks natural and well-fitted, while preserving the person's identity, pose, face, and body proportions. Follow these additional instructions: ${prompt}. Keep the final image realistic and coherent.`
      : `Using input_image_0 as the source photo, edit it with these instructions: ${prompt}. Preserve the main subject unless the instructions say otherwise.`;
    form.append("prompt", fullPrompt);
    form.append("width", String(options?.width || 1024));
    form.append("height", String(options?.height || 1024));
    // steps is fixed for klein; do not send. Guidance/seed are optional.
    if (options?.seed !== undefined) form.append("seed", String(options.seed));
    if (options?.guidance !== undefined) form.append("guidance", String(options.guidance));

    const url = `https://api.cloudflare.com/client/v4/accounts/${this.accountId}/ai/run/${this.model}`;

    let response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiToken}`,
          // NOTE: do NOT set Content-Type; fetch will set multipart boundary.
        },
        body: form,
      });
    } catch (e) {
      const err = new Error("Network error calling Cloudflare Workers AI");
      err.statusCode = 502;
      err.safeMessage = "Could not reach the AI service. Please check your internet connection and try again.";
      throw err;
    }

    const contentType = response.headers.get("content-type") || "";

    // Handle non-OK responses with helpful messages.
    if (!response.ok) {
      let detail = "";
      try {
        if (contentType.includes("application/json")) {
          const j = await response.json();
          detail = extractCloudflareError(j) || JSON.stringify(j).slice(0, 500);
        } else {
          detail = (await response.text()).slice(0, 500);
        }
      } catch {
        // ignore parse errors
      }

      const err = new Error(`Cloudflare AI error (${response.status}): ${detail}`);
      err.statusCode = mapStatus(response.status, detail);
      err.safeMessage = buildUserFacingError(response.status, detail);
      throw err;
    }

    // Successful responses for Workers AI image models are often JSON with { result: { image: "<base64>" } }
    // or a binary image. Handle both.
    if (contentType.includes("application/json")) {
      const data = await response.json();
      const b64 = data?.result?.image;
      if (typeof b64 === "string" && b64.length > 0) {
        // The API returns a base64 string (no data: prefix in docs example).
        return {
          image: `data:image/png;base64,${b64}`,
          mimeType: "image/png",
          provider: this.name,
          model: this.model,
          meta: { width: options?.width || 1024, height: options?.height || 1024 },
        };
      }

      // Some responses nest differently; try to find a base64-ish field.
      const fallback = findBase64Image(data);
      if (fallback) {
        return {
          image: `data:image/png;base64,${fallback}`,
          mimeType: "image/png",
          provider: this.name,
          model: this.model,
          meta: { width: options?.width || 1024, height: options?.height || 1024, note: "Parsed from fallback field" },
        };
      }

      const err = new Error("Unexpected Cloudflare AI response shape");
      err.statusCode = 502;
      err.safeMessage = "The AI service returned an unexpected response format. Please try again.";
      throw err;
    }

    // Binary image response (e.g. image/png)
    const arrayBuf = await response.arrayBuffer();
    const base64 = Buffer.from(arrayBuf).toString("base64");
    const outMime = contentType.startsWith("image/") ? contentType.split(";")[0] : "image/png";
    return {
      image: `data:${outMime};base64,${base64}`,
      mimeType: outMime,
      provider: this.name,
      model: this.model,
      meta: { width: options?.width || 1024, height: options?.height || 1024 },
    };
  }
}

function extractCloudflareError(payload) {
  // Cloudflare API errors often look like { errors: [{message,...}], messages: [...] }
  if (!payload || typeof payload !== "object") return "";
  if (Array.isArray(payload.errors) && payload.errors.length) {
    return payload.errors.map((e) => e?.message).filter(Boolean).join("; ");
  }
  if (payload.error) {
    if (typeof payload.error === "string") return payload.error;
    if (payload.error.message) return payload.error.message;
  }
  if (payload.message) return payload.message;
  return "";
}

function findBase64Image(obj) {
  if (!obj || typeof obj !== "object") return null;
  // Common shapes
  if (typeof obj.image === "string" && obj.image.length > 100) return obj.image;
  if (obj.result && typeof obj.result === "object") return findBase64Image(obj.result);
  for (const v of Object.values(obj)) {
    if (typeof v === "string" && v.length > 1000 && /^[A-Za-z0-9+/=\n\r]+$/.test(v.slice(0, 200))) {
      return v.replace(/\s/g, "");
    }
    if (typeof v === "object") {
      const found = findBase64Image(v);
      if (found) return found;
    }
  }
  return null;
}

function mapStatus(status, detail) {
  const d = (detail || "").toLowerCase();
  if (status === 401 || status === 403) return 502; // treat as upstream config/auth issue
  if (status === 429 || d.includes("quota") || d.includes("limit") || d.includes("rate")) return 429;
  if (status >= 500) return 502;
  return status;
}

function buildUserFacingError(status, detail) {
  const d = (detail || "").toLowerCase();
  if (status === 401 || status === 403) {
    return "AI service authentication failed. Please verify your Cloudflare API token and account ID.";
  }
  if (status === 429 || d.includes("quota") || d.includes("limit exceeded") || d.includes("rate limit")) {
    return "The AI service quota or rate limit has been reached. Please try again later or check your Cloudflare Workers AI usage/plan.";
  }
  if (d.includes("flagged") || d.includes("safety") || d.includes("content policy") || d.includes("moderat")) {
    return "The AI service flagged this prompt or image for safety reasons. Try a different photo or rephrase your instruction using a neutral, descriptive edit request (for example, describe the background, lighting, or style change you want).";
  }
  if (d.includes("model") && d.includes("not found")) {
    return "The configured AI model was not found. Please check the model name in the server configuration.";
  }
  if (status >= 500) {
    return "The AI service is currently unavailable or returned an error. Please try again in a moment.";
  }
  // Fall back to a trimmed detail if it seems safe/short
  const clean = (detail || "").replace(/\s+/g, " ").trim();
  if (clean && clean.length < 200) return `AI request failed: ${clean}`;
  return "The AI request failed. Please try again.";
}
