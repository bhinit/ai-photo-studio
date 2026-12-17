import sharp from "sharp";

/**
 * Cloudflare video generation provider (image-to-video).
 * Default model: vidu/q3-turbo (supports start_image, duration 1-16s).
 * Uses Cloudflare AI run endpoint with model+input JSON payload.
 */
export class CloudflareVideoProvider {
  constructor() {
    this.name = "cloudflare-workers-ai-video";
    this.model = process.env.CLOUDFLARE_VIDEO_MODEL || "vidu/q3-turbo";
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
        ? "Cloudflare video AI is configured."
        : "Missing CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN. Add them to server/.env to enable video generation.",
    };
  }

  async generateVideo({ imageBuffer, prompt, options }) {
    if (!this.accountId || !this.apiToken) {
      const err = new Error("Cloudflare credentials missing");
      err.statusCode = 503;
      err.safeMessage =
        "AI service is not configured. Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in server/.env, then restart the server.";
      throw err;
    }

    const prepared = await sharp(imageBuffer)
      .rotate()
      .resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 90 })
      .toBuffer();

    const dataUri = `data:image/jpeg;base64,${prepared.toString("base64")}`;
    const duration = clampInt(options?.duration, 1, 16, 10);
    const resolution = ["540p", "720p", "1080p"].includes(options?.resolution) ? options.resolution : "720p";
    const aspectRatio = ["16:9", "9:16", "3:4", "4:3", "1:1"].includes(options?.aspectRatio) ? options.aspectRatio : undefined;

    const url = `https://api.cloudflare.com/client/v4/accounts/${this.accountId}/ai/run`;
    const body = {
      model: this.model,
      input: {
        prompt,
        start_image: dataUri,
        duration,
        resolution,
        ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
        audio: false,
      },
    };

    let response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
    } catch {
      const err = new Error("Network error calling Cloudflare AI");
      err.statusCode = 502;
      err.safeMessage = "Could not reach the AI service. Please check your internet connection and try again.";
      throw err;
    }

    const contentType = response.headers.get("content-type") || "";
    let data;
    try {
      data = contentType.includes("application/json") ? await response.json() : { raw: await response.text() };
    } catch {
      data = { raw: "Unparseable response" };
    }

    if (!response.ok) {
      const detail = extractError(data);
      const err = new Error(`Cloudflare video error (${response.status}): ${detail}`);
      err.statusCode = mapStatus(response.status, detail);
      err.safeMessage = buildUserFacingError(response.status, detail);
      throw err;
    }

    // Expected: { result: { video: "https://..." }, state: "Completed" }
    const videoUrl = data?.result?.video || data?.video || data?.result?.url;
    if (typeof videoUrl === "string" && videoUrl.startsWith("http")) {
      return {
        videoUrl,
        provider: this.name,
        model: this.model,
        meta: { duration, resolution, aspectRatio: aspectRatio || "auto" },
      };
    }

    // Sometimes async/pending shape; surface clearly.
    const state = data?.state || data?.status;
    const detail = extractError(data) || (state ? `State: ${state}` : JSON.stringify(data).slice(0, 400));
    const err = new Error(`Unexpected video response: ${detail}`);
    err.statusCode = 502;
    err.safeMessage = state && String(state).toLowerCase() !== "completed"
      ? `The video service returned state "${state}" but no video URL. Please try again.`
      : "The AI service returned an unexpected response format for video generation. Please try again.";
    throw err;
  }
}

function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(String(value), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function extractError(payload) {
  if (!payload || typeof payload !== "object") return "";
  if (Array.isArray(payload.errors) && payload.errors.length) {
    return payload.errors.map((e) => e?.message || e?.detail || JSON.stringify(e)).filter(Boolean).join("; ");
  }
  if (payload.error) {
    if (typeof payload.error === "string") return payload.error;
    if (payload.error.message) return payload.error.message;
  }
  if (payload.message) return payload.message;
  return "";
}

function mapStatus(status, detail) {
  const d = (detail || "").toLowerCase();
  if (status === 401 || status === 403) return 502;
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
    return "The AI service quota or rate limit has been reached. Please try again later or check your Cloudflare usage/plan.";
  }
  if (d.includes("flagged") || d.includes("safety") || d.includes("content policy") || d.includes("moderat")) {
    return "The AI service flagged this prompt or image for safety reasons. Try a different image or rephrase your instruction.";
  }
  if (d.includes("model") && (d.includes("not found") || d.includes("unknown"))) {
    return "The configured video model was not found or is not available on your account. Check CLOUDFLARE_VIDEO_MODEL.";
  }
  if (status >= 500) {
    return "The AI video service is currently unavailable or returned an error. Please try again in a moment.";
  }
  const clean = (detail || "").replace(/\s+/g, " ").trim();
  if (clean && clean.length < 220) return `AI request failed: ${clean}`;
  return "The video generation request failed. Please try again.";
}
