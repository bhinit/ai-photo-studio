# Local offline AI (CPU / Intel UHD 750)

This is a small local server that makes AI Photo Studio work **offline** (no Cloudflare).
It exposes `POST /edit` which matches the app's `AI_PROVIDER=local` mode.

## Hardware reality (Intel UHD 750, ~7.7GB shared GPU / 16GB RAM)
- Works best in **CPU mode** (slow but most compatible).
- Expect **2-10+ minutes per edit** depending on size/RAM.
- Use small sizes (512x512). Close other apps.
- First run downloads the model (~several GB) **once** (needs internet). After that, offline.

## Setup (Windows)
1. Open PowerShell in this folder:
   ```powershell
   cd "C:\Users\91700\Documents\Default Project\local-ai"
   py -3 -m venv .venv
   .\.venv\Scripts\Activate.ps1
   python -m pip install --upgrade pip
   pip install -r requirements.txt
   ```
2. Start the server:
   ```powershell
   python local_edit_server.py
   ```
   (or double-click `start-local-ai.bat`)

Server will listen on `http://127.0.0.1:8188`.

## Connect the app
In `server/.env`:
```env
AI_PROVIDER=local
LOCAL_AI_URL=http://127.0.0.1:8188/edit
LOCAL_AI_MODEL=local-image-edit
LOCAL_AI_TIMEOUT_MS=600000
```
Restart the Node server.

## Model/limits
- Default model: `timbrooks/instruct-pix2pix` (source image + text instruction).
- Good for: style/lighting/background-ish edits, simple modifications.
- **Clothing reference image (2nd image)**: this lightweight local model does NOT do true 2-image garment transfer; if a reference image is sent it will be ignored (the app will still work with source+prompt). True garment transfer needs a larger model/GPU.
- For best results on this PC: keep output at 512x512 and use clear prompts.

## If it runs out of memory
- Set smaller size (256/512).
- Close browsers/apps.
- Restart the local server.
- If still failing, this PC is not enough for local diffusion models; use `AI_PROVIDER=cloudflare` (online) instead.
