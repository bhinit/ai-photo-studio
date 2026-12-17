/**
 * Agnes Video API provider (hosted, free/no-credits model tier as documented by project).
 * Docs: https://github.com/lcy362/agnes-video-generator/wiki/API-Docs
 *
 * Flow:
 *  - POST /v1/videos (create task) -> video_id
 *  - GET  /agnesapi?video_id=...&model_name=... (poll) -> video_url
 */

const DEFAULT_BASE = "https://apihub.agnes-ai.com";
const DEFAULT_MODEL = "agnes-video-2.5-flash";

export class AgnesVideoProvider {
  constructor() {
    this.baseUrl = (process.env.AGNES_API_BASE || DEFAULT_BASE).replace(/\/+$/, "");
    this.apiKey = process.env.AGNES_API_KEY || "";
    this.model = process.env.AGNES_VIDEO_MODEL || DEFAULT_MODEL;
    this.pollIntervalMs = clampInt(process.env.AGNES_POLL_INTERVAL_MS, 2000, 30000, 5000);
    this.maxWaitMs = clampInt(process.env.AGNES_MAX_WAIT_MS, 30000, 20 * 60 * 1000, 10 * 60 * 1000);
  }

  getStatus() {
    const configured = Boolean(this.apiKey);
    return {
      configured,
      provider: "agnes",
      model: this.model,
      message: configured
        ? undefined
        : "Missing AGNES_API_KEY. Get a free key (Agnes platform) and set it in server/.env, then restart the server.",
    };
  }

  async generateVideo({ imageBuffer, mimeType, prompt, options = {} }) {
    if (!this.apiKey) {
      const err = new Error("Agnes API key is not configured.");
      err.statusCode = 500;
      err.safeMessage =
        "Agnes video is not configured. Add AGNES_API_KEY to server/.env (and restart the server).";
      throw err;
    }
    if (!imageBuffer || !imageBuffer.length) {
      const err = new Error("Missing image buffer.");
      err.statusCode = 400;
      err.safeMessage = "No image was provided for video generation.";
      throw err;
    }
    if (!prompt || !String(prompt).trim()) {
      const err = new Error("Missing prompt.");
      err.statusCode = 400;
      err.safeMessage = "A video instruction/prompt is required.";
      throw err;
    }

    const seconds = normalizeSeconds(options.duration ?? 10);
    const aspectRatio = normalizeAspectRatio(options.aspectRatio);
    const imageDataUrl = `data:${mimeType || "image/jpeg"};base64,${imageBuffer.toString("base64")}`;

    // Agnes 2.5 flash accepts keyframe mode with first_frame. We send the uploaded image as a data URL.
    const body = {
      model: this.model,
      prompt: String(prompt).trim(),
      mode: "keyframe",
      seconds: String(seconds),
      size: "720P",
      first_frame: imageDataUrl,
    };
    if (aspectRatio) body.aspect_ratio = aspectRatio;
    if (options.seed !== undefined && options.seed !== null && options.seed !== "") {
      const seed = Number.parseInt(String(options.seed), 10);
      if (Number.isFinite(seed)) body.seed = seed;
    }

    const createUrl = `${this.baseUrl}/v1/videos`;
    let createPayload = null;
    let lastQueueErr = null;
    const maxQueueAttempts = 4;
    for (let attempt = 1; attempt <= maxQueueAttempts; attempt++) {
      let createResp;
      try {
        createResp = await fetch(createUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(body),
        });
      } catch (e) {
        const err = new Error(`Network error calling Agnes API: ${e?.message || e}`);
        err.statusCode = 502;
        err.safeMessage = `Could not reach Agnes API (${this.baseUrl}). Check your internet connection.`;
        throw err;
      }

      createPayload = await readJsonOrText(createResp);
      if (createResp.ok) {
        lastQueueErr = null;
        break;
      }

      const mapped = mapAgnesError(createResp.status, createPayload, "create video task");
      const msg = extractMessage(createPayload).toLowerCase();
      const queueFull = createResp.status === 503 || msg.includes("video_queue_full") || msg.includes("queue");
      if (queueFull && attempt < maxQueueAttempts) {
        lastQueueErr = mapped;
        await sleep(15000);
        continue;
      }
      throw mapped;
    }
    if (lastQueueErr) throw lastQueueErr;

    const videoId =
      createPayload?.video_id || createPayload?.task_id || createPayload?.id || createPayload?.data?.id;
    if (!videoId) {
      const err = new Error(`Agnes API did not return a video id: ${safeSnippet(createPayload)}`);
      err.statusCode = 502;
      err.safeMessage = "Agnes API did not return a task id for the video request.";
      throw err;
    }

    const result = await this.pollForResult(videoId);

    return {
      videoUrl: result.videoUrl,
      mimeType: "video/mp4",
      provider: "agnes",
      model: this.model,
      meta: {
        width: null,
        height: null,
        duration: seconds,
        size: "720P",
        aspectRatio: aspectRatio || "auto",
        videoId,
        remoteStatus: result.status,
      },
    };
  }

  async pollForResult(videoId) {
    const started = Date.now();
    let lastStatus = "queued";
    while (Date.now() - started < this.maxWaitMs) {
      const url = `${this.baseUrl}/agnesapi?video_id=${encodeURIComponent(videoId)}&model_name=${encodeURIComponent(this.model)}`;
      let resp;
      try {
        resp = await fetch(url, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            Accept: "application/json",
          },
        });
      } catch (e) {
        // transient network issue during polling: wait and retry until timeout
        await sleep(this.pollIntervalMs);
        continue;
      }

      const payload = await readJsonOrText(resp);

      // Some deployments may use /v1/videos/<id> shape; handle both.
      if (!resp.ok) {
        // 400 task_not_exist on global polling can happen briefly; retry a bit.
        const msg = extractMessage(payload).toLowerCase();
        if (resp.status === 400 && msg.includes("task_not_exist") && Date.now() - started < 60_000) {
          await sleep(this.pollIntervalMs);
          continue;
        }
        throw mapAgnesError(resp.status, payload, "check video status");
      }

      const status = String(payload?.status || payload?.data?.status || "").toLowerCase();
      lastStatus = status || lastStatus;
      const videoUrl =
        payload?.video_url ||
        payload?.url ||
        payload?.data?.video_url ||
        payload?.data?.url ||
        payload?.metadata?.url ||
        payload?.data?.metadata?.url;

      if (status === "completed" || status === "succeeded" || status === "success") {
        if (!videoUrl) {
          const err = new Error(`Agnes task completed but no video URL was returned: ${safeSnippet(payload)}`);
          err.statusCode = 502;
          err.safeMessage = "Agnes reported the video as completed, but no video URL was returned.";
          throw err;
        }
        return { videoUrl: String(videoUrl), status: status || "completed" };
      }

      if (status === "failed" || status === "error" || status === "cancelled") {
        const reason = extractMessage(payload) || "Video generation failed.";
        const err = new Error(`Agnes video generation failed: ${reason}`);
        err.statusCode = 502;
        err.safeMessage = `Agnes video generation failed: ${reason}`;
        throw err;
      }

      await sleep(this.pollIntervalMs);
    }

    const err = new Error(`Timed out waiting for Agnes video (last status: ${lastStatus}).`);
    err.statusCode = 504;
    err.safeMessage = `Video generation timed out (last status: ${lastStatus}). The Agnes free queue may be busy; try again.`;
    throw err;
  }
}

function mapAgnesError(status, payload, action) {
  const message = extractMessage(payload);
  const err = new Error(`Agnes ${action} failed (${status}): ${message}`);
  err.statusCode = status >= 400 && status < 600 ? status : 502;

  const lower = String(message).toLowerCase();
  if (status === 401 || status === 403) {
    err.safeMessage = "Agnes API authentication failed. Check AGNES_API_KEY in server/.env.";
    err.statusCode = 502;
  } else if (status === 429) {
    err.safeMessage = "Agnes API rate limit reached. Please wait a moment and try again.";
  } else if (status === 503 || lower.includes("video_queue_full") || lower.includes("queue")) {
    err.safeMessage =
      "Agnes free video queue is currently full. Please try again in a moment (no credits were used).";
    err.statusCode = 503;
  } else if (status === 400) {
    err.safeMessage = `Agnes rejected the request: ${message || "invalid request"}.`;
  } else {
    err.safeMessage = `Agnes ${action} failed: ${message || `HTTP ${status}`}`;
  }
  return err;
}

function normalizeSeconds(value) {
  const n = Number.parseInt(String(value), 10);
  if (!Number.isFinite(n)) return 10;
  return Math.min(12, Math.max(4, n));
}

function normalizeAspectRatio(value) {
  if (!value) return undefined;
  const v = String(value).trim();
  const allowed = new Set(["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"]);
  if (v.toLowerCase() === "auto") return undefined;
  return allowed.has(v) ? v : undefined;
}

function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

async function readJsonOrText(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function extractMessage(payload) {
  if (!payload) return "";
  if (typeof payload === "string") return payload.slice(0, 500);
  return (
    payload.error?.message ||
    payload.error ||
    payload.message ||
    payload.detail ||
    payload.msg ||
    payload.data?.error?.message ||
    payload.data?.message ||
    safeSnippet(payload)
  );
}

function safeSnippet(payload) {
  try {
    const s = JSON.stringify(payload);
    return s.length > 500 ? `${s.slice(0, 500)}...` : s;
  } catch {
    return String(payload);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
