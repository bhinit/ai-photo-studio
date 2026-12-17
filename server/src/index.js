import "dotenv/config";
import express from "express";
import cors from "cors";
import multer from "multer";
import { editImage, generateVideo } from "./edit.js";
import { getProviderStatus, getVideoProviderStatus } from "./providers/index.js";

const app = express();
const port = Number(process.env.PORT || 8787);
const maxUploadBytes = Number(process.env.MAX_UPLOAD_BYTES || 10 * 1024 * 1024);

app.use(cors({
  origin: true,
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  credentials: true,
  preflightContinue: false,
  optionsSuccessStatus: 204
}));
app.use(express.json({ limit: "1mb" }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxUploadBytes },
});

const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "ai-photo-studio-api" });
});

app.get("/api/provider", (_req, res) => {
  res.json(getProviderStatus());
});

app.get("/api/video-provider", (_req, res) => {
  res.json(getVideoProviderStatus());
});

const editUpload = upload.fields([
  { name: "image", maxCount: 1 },
  { name: "referenceImage", maxCount: 1 },
]);

app.post("/api/edit", editUpload, async (req, res) => {
  try {
    const prompt = String(req.body?.prompt || "").trim();
    const files = req.files || {};
    const file = Array.isArray(files.image) ? files.image[0] : null;
    const referenceFile = Array.isArray(files.referenceImage) ? files.referenceImage[0] : null;

    if (!file) {
      return res.status(400).json({ error: "Please upload an image to edit." });
    }
    if (!ALLOWED_MIME.has(file.mimetype)) {
      return res.status(400).json({
        error: "Unsupported file format. Please upload a JPG, PNG, or WEBP image.",
      });
    }
    if (referenceFile && !ALLOWED_MIME.has(referenceFile.mimetype)) {
      return res.status(400).json({
        error: "Unsupported reference image format. Please upload a JPG, PNG, or WEBP image.",
      });
    }
    if (!prompt) {
      return res.status(400).json({ error: "Please enter an editing instruction." });
    }
    if (prompt.length > 2000) {
      return res.status(400).json({ error: "Prompt is too long. Please keep it under 2000 characters." });
    }

    const options = {
      width: clampInt(req.body?.width, 256, 1920, 1024),
      height: clampInt(req.body?.height, 256, 1920, 1024),
      seed: req.body?.seed ? clampInt(req.body?.seed, 0, 2_147_483_647, undefined) : undefined,
      guidance: req.body?.guidance ? clampFloat(req.body?.guidance, 0, 20, undefined) : undefined,
    };

    const result = await editImage({
      imageBuffer: file.buffer,
      mimeType: file.mimetype,
      referenceImageBuffer: referenceFile?.buffer || null,
      referenceMimeType: referenceFile?.mimetype || null,
      prompt,
      options,
    });

    return res.json({
      ok: true,
      image: result.image, // data URL
      mimeType: result.mimeType,
      provider: result.provider,
      model: result.model,
      meta: result.meta || {},
    });
  } catch (err) {
    const message = formatError(err);
    const status = err?.statusCode && Number.isInteger(err.statusCode) ? err.statusCode : 500;
    return res.status(status).json({ error: message });
  }
});

const videoUpload = upload.single("image");

app.post("/api/generate-video", videoUpload, async (req, res) => {
  try {
    const prompt = String(req.body?.prompt || "").trim();
    const file = req.file;

    if (!file) {
      return res.status(400).json({ error: "Please upload an image to generate a video." });
    }
    if (!ALLOWED_MIME.has(file.mimetype)) {
      return res.status(400).json({
        error: "Unsupported file format. Please upload a JPG, PNG, or WEBP image.",
      });
    }
    if (!prompt) {
      return res.status(400).json({ error: "Please enter an instruction for the video." });
    }
    if (prompt.length > 2000) {
      return res.status(400).json({ error: "Prompt is too long. Please keep it under 2000 characters." });
    }

    const options = {
      duration: clampInt(req.body?.duration, 1, 16, 10),
      resolution: String(req.body?.resolution || "720p"),
      aspectRatio: req.body?.aspectRatio ? String(req.body.aspectRatio) : undefined,
    };

    const result = await generateVideo({
      imageBuffer: file.buffer,
      mimeType: file.mimetype,
      prompt,
      options,
    });

    return res.json({
      ok: true,
      videoUrl: result.videoUrl,
      provider: result.provider,
      model: result.model,
      meta: result.meta || {},
    });
  } catch (err) {
    const message = formatError(err);
    const status = err?.statusCode && Number.isInteger(err.statusCode) ? err.statusCode : 500;
    return res.status(status).json({ error: message });
  }
});

// Multer/file size errors
app.use((err, _req, res, _next) => {
  if (err?.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({
      error: `Image is too large. Maximum size is ${Math.round(maxUploadBytes / (1024 * 1024))}MB.`,
    });
  }
  if (err) {
    return res.status(500).json({ error: formatError(err) });
  }
  return res.status(500).json({ error: "Unexpected server error." });
});

app.listen(port, () => {
  console.log(`AI Photo Studio API listening on http://localhost:${port}`);
});

function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(String(value), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
function clampFloat(value, min, max, fallback) {
  const n = Number.parseFloat(String(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
function formatError(err) {
  if (!err) return "Unknown error.";
  if (typeof err === "string") return err;
  if (err.safeMessage) return err.safeMessage;
  if (err.message) return err.message;
  return "Unexpected error.";
}
