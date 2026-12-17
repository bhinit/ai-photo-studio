# Local offline image-edit server for AI Photo Studio (CPU-friendly / Intel iGPU fallback)
# 
# Install (recommended in a venv):
#   python -m venv .venv
#   .venv\Scripts\activate
#   pip install --upgrade pip
#   pip install -r requirements.txt
#
# Run:
#   python local_edit_server.py
#
# Then set in server/.env:
#   AI_PROVIDER=local
#   LOCAL_AI_URL=http://127.0.0.1:8188/edit
#
# Notes:
# - First run downloads model weights (needs internet once). After that it can run offline.
# - On Intel UHD 750 / CPU-only this is SLOW (minutes per image) and uses lots of RAM.
# - Default model: instruct-pix2pix (single source image + instruction). 
#   The optional reference/clothing image is not fully supported by this lightweight model;
#   when provided, it will be ignored and the prompt will be applied to the source image.

import base64
import io
import os
import traceback
from typing import Optional

from fastapi import FastAPI, File, Form, UploadFile
from fastapi.responses import JSONResponse
from PIL import Image

app = FastAPI(title="AI Photo Studio Local AI")

PIPE = None
PIPE_NAME = os.environ.get("LOCAL_MODEL_ID", "timbrooks/instruct-pix2pix")
DEVICE = os.environ.get("LOCAL_DEVICE", "cpu")  # cpu recommended for Intel UHD-only systems


def load_pipe():
    global PIPE
    if PIPE is not None:
        return PIPE
    # Lazy imports so server can show a clear error if deps are missing
    import torch
    from diffusers import StableDiffusionInstructPix2PixPipeline

    dtype = torch.float32
    pipe = StableDiffusionInstructPix2PixPipeline.from_pretrained(
        PIPE_NAME,
        torch_dtype=dtype,
        safety_checker=None,
    )
    pipe = pipe.to(DEVICE)
    # Memory/perf tweaks for low-resource machines
    try:
        pipe.enable_attention_slicing()
    except Exception:
        pass
    try:
        pipe.enable_vae_slicing()
    except Exception:
        pass
    PIPE = pipe
    return PIPE


def image_to_png_bytes(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def open_image(data: bytes) -> Image.Image:
    img = Image.open(io.BytesIO(data)).convert("RGB")
    return img


@app.get("/health")
def health():
    return {"ok": True, "model": PIPE_NAME, "device": DEVICE, "loaded": PIPE is not None}


@app.post("/edit")
async def edit(
    image: UploadFile = File(...),
    referenceImage: Optional[UploadFile] = File(None),
    prompt: str = Form(...),
    width: int = Form(512),
    height: int = Form(512),
    seed: Optional[int] = Form(None),
    guidance: Optional[float] = Form(None),
):
    try:
        if not prompt or not prompt.strip():
            return JSONResponse(status_code=400, content={"error": "Prompt is required."})

        source_bytes = await image.read()
        source = open_image(source_bytes)

        # Keep sizes modest for CPU/iGPU
        width = max(256, min(int(width), 768))
        height = max(256, min(int(height), 768))
        # make divisible by 8
        width = (width // 8) * 8
        height = (height // 8) * 8
        source = source.resize((width, height), Image.LANCZOS)

        ref_note = None
        if referenceImage is not None:
            # Read to avoid client hanging; lightweight model doesn't support true 2-image garment transfer.
            await referenceImage.read()
            ref_note = "Reference image was received but ignored: this lightweight local model supports source-image + instruction editing only."

        pipe = load_pipe()

        import torch
        generator = None
        if seed is not None:
            generator = torch.Generator(device=DEVICE).manual_seed(int(seed))

        # InstructPix2Pix guidance: image_guidance_scale keeps fidelity to source; guidance_scale follows text.
        image_guidance_scale = 1.5
        text_guidance_scale = float(guidance) if guidance is not None else 7.5

        result = pipe(
            prompt=prompt.strip(),
            image=source,
            num_inference_steps=20,
            image_guidance_scale=image_guidance_scale,
            guidance_scale=text_guidance_scale,
            generator=generator,
        )
        out_img = result.images[0]
        b64 = base64.b64encode(image_to_png_bytes(out_img)).decode("utf-8")

        meta = {"model": PIPE_NAME, "device": DEVICE, "width": width, "height": height, "offline": True}
        if ref_note:
            meta["note"] = ref_note
        return {"image": b64, "meta": meta}
    except Exception as e:
        traceback.print_exc()
        return JSONResponse(status_code=500, content={"error": str(e), "type": e.__class__.__name__})


if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("LOCAL_AI_PORT", "8188"))
    # host 127.0.0.1 only (local/offline)
    uvicorn.run(app, host="127.0.0.1", port=port)
