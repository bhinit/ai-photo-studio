# AI Photo Studio

A professional, full-stack AI-powered photo editing web app. Upload a photograph, describe the changes you want in natural language, and the app sends your image + prompt to a real AI image-editing model (Cloudflare Workers AI **FLUX.2 [klein] 4B**) and returns the edited result.

> **No fake edits.** This project does not simulate AI with CSS filters. It performs real image-to-image inference via the configured provider. If the AI service is unavailable or misconfigured, the UI shows a clear error.

## Features

- **Real AI image editing** (image-to-image) using Cloudflare Workers AI FLUX.2 [klein] 4B (`@cf/black-forest-labs/flux-2-klein-4b`) via multipart form upload.
- **Natural-language prompt editor** with example prompts and character count.
- **Image upload**: drag-and-drop or browse, with preview, replace, remove, format validation (JPG/PNG/WEBP) and size validation (10MB default).
- **Original preserved**: the uploaded original is never modified; you can always restore it as the source.
- **Compare views**: slider compare and side-by-side view of original vs. edited.
- **Download** the generated result.
- **Iterative editing**: use the edited result as the new source and keep refining with more prompts.
- **Session history** of recent edits (view / reuse as source).
- **Clear status & errors**: provider configuration status, quota/auth/rate-limit/unavailable messages surfaced to the user.
- **Modular provider layer** so other image-editing providers (e.g. Hugging Face) can be added later.
- **Responsive, accessible UI** with keyboard/focus support and reduced-motion handling.

## Project structure

```
.
├── client/                 # React + Vite + TypeScript frontend
│   ├── src/
│   │   ├── App.tsx         # Main UI & workflow
│   │   ├── App.css         # Component styles
│   │   ├── index.css       # Base/theme styles
│   │   └── main.tsx
│   ├── index.html
│   └── vite.config.ts      # Proxies /api -> backend
├── server/                 # Node/Express backend (ESM)
│   ├── src/
│   │   ├── index.js        # API server (/api/edit, /api/provider, /api/health)
│   │   ├── edit.js         # Edit orchestration
│   │   └── providers/
│   │       ├── index.js                # Provider registry (modular)
│   │       └── cloudflareFlux2Klein.js # Cloudflare Workers AI integration (real)
│   ├── .env.example
│   └── package.json
└── README.md
```

## How it works (real AI flow)

1. User uploads an image and enters a natural-language instruction.
2. The frontend POSTs `multipart/form-data` to `POST /api/edit` (image + prompt + options).
3. The backend validates the input, then calls the configured provider.
4. The **Cloudflare provider** (`server/src/providers/cloudflareFlux2Klein.js`):
   - Prepares the image with `sharp` (rotates EXIF, resizes to fit within 512x512 as required for FLUX.2 [klein] reference images, encodes as PNG).
   - Builds a `multipart/form-data` request with `input_image_0` (the photo) and `prompt` (the instruction).
   - Sends it to `https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}/ai/run/@cf/black-forest-labs/flux-2-klein-4b` with a Bearer API token.
   - Parses the response (JSON base64 `result.image` or binary image) and returns a data URL.
5. The frontend displays the generated image, with compare/download/continue-editing options.

## Setup

### Prerequisites
- Node.js 18+ (Node 20+ recommended)
- A Cloudflare account with Workers AI access, an Account ID, and an API Token with Workers AI permission.

### 1. Install dependencies

```bash
# from the project root
cd server
npm install

cd ../client
npm install
```

### 2. Configure the AI provider

Create `server/.env` from the example:

```bash
cd server
copy .env.example .env   # Windows
# cp .env.example .env   # macOS/Linux
```

Edit `server/.env`:

```env
PORT=8787

# Required for real AI editing
CLOUDFLARE_ACCOUNT_ID=your_cloudflare_account_id
CLOUDFLARE_API_TOKEN=your_cloudflare_api_token

# Optional (default shown)
CLOUDFLARE_MODEL=@cf/black-forest-labs/flux-2-klein-4b

# Optional upload limit (bytes). Default 10MB.
MAX_UPLOAD_BYTES=10485760
```

**Where to get credentials:**
- Account ID: Cloudflare dashboard (Workers & Pages / Workers AI overview).
- API Token: Cloudflare dashboard > My Profile > API Tokens > create a token with **Workers AI** permissions.

### 3. Run the app (development)

Start the backend (terminal 1):

```bash
cd server
npm run dev
```

Start the frontend (terminal 2):

```bash
cd client
npm run dev
```

Open the URL shown by Vite (usually http://localhost:5173). The Vite dev server proxies `/api` to the backend on port 8787.

### 4. Production build (frontend)

```bash
cd client
npm run build
npm run preview
```

For production, serve the built client and run the server behind a reverse proxy that forwards `/api` to the Node server (or host them together). Keep API tokens on the server only.

## API

### `GET /api/health`
Health check. Returns `{ ok: true }`.

### `GET /api/provider`
Returns provider configuration status (no secrets):

```json
{
  "provider": "cloudflare-workers-ai",
  "model": "@cf/black-forest-labs/flux-2-klein-4b",
  "configured": true,
  "message": "Cloudflare Workers AI is configured."
}
```

### `POST /api/edit`
Multipart form fields:
- `image` (file, required): JPG/PNG/WEBP, <= 10MB
- `prompt` (string, required): natural-language editing instruction
- `width` (int, optional): 256-1920 (default 1024)
- `height` (int, optional): 256-1920 (default 1024)
- `seed` (int, optional)
- `guidance` (float, optional)

Success response:
```json
{
  "ok": true,
  "image": "data:image/png;base64,...",
  "mimeType": "image/png",
  "provider": "cloudflare-workers-ai",
  "model": "@cf/black-forest-labs/flux-2-klein-4b",
  "meta": { "width": 1024, "height": 1024 }
}
```

Error response:
```json
{ "error": "Human-readable error message." }
```

## Notes & limitations

- **Real model dependency:** Editing requires a valid Cloudflare Workers AI configuration and available quota. The app surfaces auth/quota/rate-limit errors clearly.
- **Model behavior:** FLUX.2 [klein] 4B is a fast distilled model (fixed 4 steps). Output quality and adherence vary by prompt; iterate with refined instructions. For multi-reference/image-conditioned use, the model expects input images under 512x512 (the server handles resizing automatically).
- **Output size:** You can choose an output size (the model supports width/height within its limits). The server clamps values to a safe range.
- **Privacy:** Images are sent to the configured AI provider for processing. Run locally and review your provider's data policies for your use case.
- **Extending providers:** Add a new provider class in `server/src/providers/` implementing `getStatus()` and `editImage()`, then register it in `server/src/providers/index.js` and select via `AI_PROVIDER`.

## Tech stack

- **Frontend:** React, TypeScript, Vite, lucide-react
- **Backend:** Node.js, Express, Multer, Sharp, dotenv
- **AI:** Cloudflare Workers AI — FLUX.2 [klein] 4B (real image-to-image/edit endpoint, multipart)

## License

This project is provided as-is for demonstration/development use. Review the FLUX.2 / Black Forest Labs and Cloudflare terms for model usage.
## Offline / local mode (run on your own machine)

The app UI can run fully offline. For **offline AI editing** (no Cloudflare/internet), you need a local image-editing model server running on the same machine and set the provider to `local`.

1. Set `server/.env`:
   ```env
   AI_PROVIDER=local
   LOCAL_AI_URL=http://127.0.0.1:8188/edit
   LOCAL_AI_MODEL=local-image-edit
   LOCAL_AI_TIMEOUT_MS=300000
   ```
2. Run a local model server at `LOCAL_AI_URL` that accepts `POST` multipart/form-data:
   - `image` (file, required) — source photo
   - `referenceImage` (file, optional) — clothing/reference photo
   - `prompt` (string)
   - `width`, `height`, `seed`, `guidance` (optional)

   Response should be JSON like `{ "image": "<base64_png>" }` (or `{ "result": { "image": "..." } }`) or a binary image response.

3. Start the app as normal (`server` + `client`). The browser, server, and model all run on localhost.

**Notes**
- You must download/install the model weights and a local inference runtime beforehand (e.g. a local Stable Diffusion/Flux image-edit workflow exposed via a small HTTP endpoint). After that, the system can run offline.
- Local image editing quality/speed depends on your hardware (GPU/VRAM strongly recommended).
- The default `cloudflare` provider remains available when you want the online hosted model.
