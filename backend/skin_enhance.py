"""
Skin enhancement module — BiSeNet face-parsing + multi-stage LAB/HSV polish.

Ported from the LUMIS/GLAM face-filter app by Afolabi Faruq. Kept the pipeline
stages and preset tunings intact; dropped the Flask wrapper and adapted to be
called as a library from the Colgate capture pipeline.

Notes on integration:
  - BiSeNet loads lazily on first call (~1–3 s). Subsequent calls are fast.
  - If torch or the weights file can't be found, `enhance_skin` returns the
    input unchanged — the caller keeps working.
  - Input / output: RGB uint8 numpy array (OpenCV users: convert with
    cv2.cvtColor(..., cv2.COLOR_BGR2RGB) first and back afterwards).

Presets — tuned for a West-African-leaning user base:
  smooth   — default. Gentle, natural. Minimal tone / lift.
  warm     — caramel-reddish glow. "Snapchat warm" look.
  glow     — golden, brighter. Studio-lit feel.
  cool     — editorial. LIFTS skin visibly — use only when the user opts in.
  melanin  — tuned for deep complexions. Evens tone, does NOT lighten.
  glass    — maximum smoothing. Poreless / "glass skin" look.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Optional

import numpy as np

# Optional deps: if torch isn't installed we degrade gracefully.
try:
    import torch
    import torchvision.transforms as transforms
    _TORCH_OK = True
except Exception:  # pragma: no cover
    _TORCH_OK = False

import cv2
from PIL import Image


# ── Paths ──────────────────────────────────────────────────────────────────
_HERE = Path(__file__).resolve().parent
_BISENET_DIR = _HERE / "models" / "bisenet"
_MODEL_PATH = _BISENET_DIR / "79999_iter.pth"


# ── BiSeNet label map ──────────────────────────────────────────────────────
# 0=bg  1=skin  2=l-brow  3=r-brow  4=l-eye  5=r-eye  6=glasses
# 7=l-ear  8=r-ear  9=earring  10=nose  11=mouth  12=upper-lip
# 13=lower-lip  14=neck  15=necklace  16=cloth  17=hair  18=hat
SKIN_LABELS = [1, 2, 3, 10]
# Hard protect — smoothing / tone shifts must never land here.
PROTECT_LABELS = [4, 5, 6, 11, 17, 18]


# ── Filter presets ─────────────────────────────────────────────────────────
FILTERS = {
    # ── SMOOTH ──────────────────────────────────────────────────────────────
    # Default preset. Stronger than a typical "natural" filter — on par with
    # Instagram's "Juno" or TikTok's default beauty — but still natural
    # enough to read as "me, at my best", not "someone else".
    "smooth": {
        "label": "Smooth",
        "smooth_strength": 0.90,   # heavy smoothing — this is the headline feature
        "denoise_h": 6,
        "red_push": 5.0,           # warm cast
        "amber_push": 7.0,         # gentle glow
        "lift_max": 8.0,           # modest shadow lift — combined with auto_expose, plenty
        "lift_cutoff": 125.0,
        "specular_str": 0.65,      # tame forehead shine
        "even_strength": 0.65,     # "clean skin" effect — kills patches
    },
    # ── RADIANT ─────────────────────────────────────────────────────────────
    # The "look lit from within" filter. Stronger warmth, stronger glow,
    # more highlight on the cheekbones. This is the TikTok-style preset
    # referenced in the Image 3 screenshot. Opt-in, not default.
    "radiant": {
        "label": "Radiant",
        "smooth_strength": 0.92,
        "denoise_h": 7,
        "red_push": 7.0,
        "amber_push": 11.0,        # strong golden/amber glow
        "lift_max": 14.0,          # bigger shadow lift — skin looks "lit"
        "lift_cutoff": 150.0,
        "specular_str": 0.55,      # keep some highlight shine for the "glow"
        "even_strength": 0.72,
    },
    "warm": {
        "label": "Warm",
        "smooth_strength": 0.85,
        "denoise_h": 5,
        "red_push": 9.0,
        "amber_push": 7.0,
        "lift_max": 14.0,
        "lift_cutoff": 145.0,
        "specular_str": 0.60,
        "even_strength": 0.65,
    },
    "glow": {
        "label": "Glow",
        "smooth_strength": 0.88,
        "denoise_h": 6,
        "red_push": 7.0,
        "amber_push": 14.0,
        "lift_max": 22.0,
        "lift_cutoff": 160.0,
        "specular_str": 0.65,
        "even_strength": 0.70,
    },
    "cool": {
        "label": "Cool",
        "smooth_strength": 0.85,
        "denoise_h": 5,
        "red_push": -3.0,
        "amber_push": -6.0,
        "lift_max": 22.0,
        "lift_cutoff": 170.0,
        "specular_str": 0.50,
        "even_strength": 0.55,
    },
    "melanin": {
        "label": "Melanin",
        "smooth_strength": 0.82,
        "denoise_h": 5,
        "red_push": 8.0,
        "amber_push": 5.0,
        "lift_max": 6.0,
        "lift_cutoff": 100.0,
        "specular_str": 0.70,
        "even_strength": 0.78,
    },
    "glass": {
        "label": "Glass",
        "smooth_strength": 0.93,
        "denoise_h": 7,
        "red_push": 5.0,
        "amber_push": 8.0,
        "lift_max": 26.0,
        "lift_cutoff": 180.0,
        "specular_str": 0.72,
        "even_strength": 0.75,
    },
}

DEFAULT_FILTER_ID = "smooth"


# ── Lazy-loaded singletons ─────────────────────────────────────────────────
_net = None
_xform = None
_load_attempted = False
_load_error: Optional[str] = None


def _load_model() -> bool:
    """Lazy-load BiSeNet. Returns True on success, False otherwise."""
    global _net, _xform, _load_attempted, _load_error

    if _net is not None:
        return True
    if _load_attempted:
        return False  # Previous attempt failed; don't retry every request.
    _load_attempted = True

    if not _TORCH_OK:
        _load_error = "torch / torchvision not installed — skin enhancement disabled"
        print(f"[skin_enhance] {_load_error}")
        return False

    if not _MODEL_PATH.exists():
        _load_error = f"BiSeNet weights not found at {_MODEL_PATH} — skin enhancement disabled"
        print(f"[skin_enhance] {_load_error}")
        return False

    # The original BiSeNet model file uses `from resnet import Resnet18`
    # (a sibling import). We keep that contract by putting the dir on sys.path.
    sys.path.insert(0, str(_BISENET_DIR))
    try:
        from model import BiSeNet  # type: ignore

        net = BiSeNet(n_classes=19)
        net.load_state_dict(torch.load(str(_MODEL_PATH), map_location="cpu"))
        net.eval()

        _xform = transforms.Compose(
            [
                transforms.Resize((512, 512)),
                transforms.ToTensor(),
                transforms.Normalize(
                    (0.485, 0.456, 0.406), (0.229, 0.224, 0.225)
                ),
            ]
        )
        _net = net
        print(f"[skin_enhance] BiSeNet loaded from {_MODEL_PATH}")
        return True
    except Exception as exc:
        _load_error = f"Failed to load BiSeNet: {exc}"
        print(f"[skin_enhance] {_load_error}")
        return False


def is_available() -> bool:
    """True if torch + weights are present and the model can load."""
    return _load_model()


# ── Parsing + masks ────────────────────────────────────────────────────────
def _get_parsing(img_pil: Image.Image) -> np.ndarray:
    w, h = img_pil.size
    inp = _xform(img_pil.convert("RGB")).unsqueeze(0)
    with torch.no_grad():
        out = _net(inp)[0]
    parsing = out.squeeze(0).argmax(0).byte().cpu().numpy()
    return np.array(Image.fromarray(parsing).resize((w, h), Image.NEAREST))


def _build_mask(parsing: np.ndarray, labels: list, feather: int) -> np.ndarray:
    raw = np.zeros(parsing.shape, np.float32)
    for lbl in labels:
        raw[parsing == lbl] = 1.0
    k = int(feather) | 1
    return np.clip(cv2.GaussianBlur(raw, (k, k), 0), 0, 1)


def _build_protect_mask(parsing: np.ndarray) -> np.ndarray:
    raw = np.zeros(parsing.shape, np.float32)
    for lbl in PROTECT_LABELS:
        raw[parsing == lbl] = 1.0
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))
    dilated = cv2.dilate(raw.astype(np.uint8), kernel, iterations=1).astype(
        np.float32
    )
    return np.clip(dilated, 0, 1)


def _to_u8(arr: np.ndarray) -> np.ndarray:
    return np.clip(arr, 0, 255).astype(np.uint8)


# ── Stages ─────────────────────────────────────────────────────────────────
def _stage_denoise(img_f32: np.ndarray, mask: np.ndarray, h: int = 5) -> np.ndarray:
    if h == 0:
        return img_f32
    img8 = _to_u8(img_f32)
    dn = cv2.fastNlMeansDenoisingColored(
        img8, None, h=h, hColor=h, templateWindowSize=7, searchWindowSize=21
    ).astype(np.float32)
    a3 = mask[:, :, None] * 0.60
    return img_f32 * (1 - a3) + dn * a3


def _stage_smooth(
    img_f32: np.ndarray, mask: np.ndarray, strength: float = 0.80
) -> np.ndarray:
    img8 = _to_u8(img_f32)
    smoothed = cv2.bilateralFilter(
        img8, d=-1, sigmaColor=45, sigmaSpace=22
    ).astype(np.float32)
    a3 = mask[:, :, None] * strength
    return img_f32 * (1 - a3) + smoothed * a3


def _stage_even_tone(
    img_f32: np.ndarray, mask: np.ndarray, strength: float = 0.50
) -> np.ndarray:
    if strength <= 0:
        return img_f32
    img8 = _to_u8(img_f32)
    lab = cv2.cvtColor(img8, cv2.COLOR_RGB2LAB).astype(np.float32)
    mf = mask.astype(np.float32)

    def skin_mean(ch):
        num = cv2.GaussianBlur(ch * mf, (201, 201), 0)
        den = cv2.GaussianBlur(mf, (201, 201), 0) + 1e-6
        return num / den

    mean_a = skin_mean(lab[:, :, 1])
    mean_b = skin_mean(lab[:, :, 2])
    alpha = mf * strength

    lab[:, :, 1] = lab[:, :, 1] * (1 - alpha) + mean_a * alpha
    lab[:, :, 2] = lab[:, :, 2] * (1 - alpha) + mean_b * alpha

    result = cv2.cvtColor(
        np.clip(lab, 0, 255).astype(np.uint8), cv2.COLOR_LAB2RGB
    ).astype(np.float32)
    a3 = mf[:, :, None] * strength
    return img_f32 * (1 - a3) + result * a3


def _stage_tone_shift(
    img_f32: np.ndarray,
    mask: np.ndarray,
    red_push: float = 6.0,
    amber_push: float = 9.0,
) -> np.ndarray:
    if red_push == 0 and amber_push == 0:
        return img_f32
    img8 = _to_u8(img_f32)
    lab = cv2.cvtColor(img8, cv2.COLOR_RGB2LAB).astype(np.float32)
    mf = mask.astype(np.float32)

    lab[:, :, 1] = np.clip(lab[:, :, 1] + red_push * mf, 0, 255)
    lab[:, :, 2] = np.clip(lab[:, :, 2] + amber_push * mf, 0, 255)

    result = cv2.cvtColor(
        np.clip(lab, 0, 255).astype(np.uint8), cv2.COLOR_LAB2RGB
    ).astype(np.float32)
    blend_str = min(0.85, (abs(red_push) + abs(amber_push)) / 25.0)
    a3 = mf[:, :, None] * blend_str
    return img_f32 * (1 - a3) + result * a3


def _stage_shadow_lift(
    img_f32: np.ndarray,
    mask: np.ndarray,
    max_lift: float = 10.0,
    cutoff: float = 130.0,
) -> np.ndarray:
    if max_lift <= 0:
        return img_f32
    img8 = _to_u8(img_f32)
    lab = cv2.cvtColor(img8, cv2.COLOR_RGB2LAB).astype(np.float32)
    L = lab[:, :, 0]

    shadow_w = np.clip(1.0 - L / cutoff, 0, 1) ** 1.8
    lab[:, :, 0] = np.clip(L + max_lift * shadow_w * mask, 0, 255)

    result = cv2.cvtColor(lab.astype(np.uint8), cv2.COLOR_LAB2RGB).astype(
        np.float32
    )
    a3 = mask[:, :, None] * 0.85
    return img_f32 * (1 - a3) + result * a3


def _stage_specular_dim(
    img_f32: np.ndarray, mask: np.ndarray, strength: float = 0.55
) -> np.ndarray:
    if strength <= 0:
        return img_f32
    img8 = _to_u8(img_f32)
    hsv = cv2.cvtColor(img8, cv2.COLOR_RGB2HSV).astype(np.float32)
    V = hsv[:, :, 2] / 255.0
    S = hsv[:, :, 1] / 255.0

    spec = (
        np.clip((V - 0.58) / 0.42, 0, 1)
        * np.clip((0.38 - S) / 0.38, 0, 1)
        * mask
    )
    spec = cv2.GaussianBlur(spec.astype(np.float32), (25, 25), 0)

    lab = cv2.cvtColor(img8, cv2.COLOR_RGB2LAB).astype(np.float32)
    lab[:, :, 0] = np.clip(lab[:, :, 0] - spec * 255 * 0.20 * strength, 0, 255)
    lab[:, :, 2] = np.clip(lab[:, :, 2] + spec * 255 * 0.05 * strength, 0, 255)

    result = cv2.cvtColor(lab.astype(np.uint8), cv2.COLOR_LAB2RGB).astype(
        np.float32
    )
    a3 = spec[:, :, None] * strength
    return img_f32 * (1 - a3) + result * a3


# ── Public API ─────────────────────────────────────────────────────────────
def enhance_skin_rgb(
    img_rgb: np.ndarray, filter_id: str = DEFAULT_FILTER_ID
) -> np.ndarray:
    """
    Apply the LUMIS skin-enhancement pipeline.

    Parameters
    ----------
    img_rgb : (H, W, 3) uint8 ndarray, RGB.
    filter_id : one of FILTERS.keys(). Unknown ids fall back to the default.

    Returns
    -------
    (H, W, 3) uint8 ndarray, RGB. If BiSeNet can't load, returns the input.
    """
    if not _load_model():
        return img_rgb

    preset = FILTERS.get(filter_id, FILTERS[DEFAULT_FILTER_ID])

    pil = Image.fromarray(img_rgb)
    parsing = _get_parsing(pil)

    skin_mask = _build_mask(parsing, SKIN_LABELS, feather=35)
    protect = _build_protect_mask(parsing)
    skin_mask = np.clip(skin_mask - protect, 0, 1)

    # If BiSeNet didn't find much face, skip the pipeline — no face in frame
    if skin_mask.max() < 0.05:
        return img_rgb

    r = img_rgb.astype(np.float32)
    r = _stage_denoise(r, skin_mask, h=preset["denoise_h"])
    r = _stage_smooth(r, skin_mask, strength=preset["smooth_strength"])
    r = _stage_even_tone(r, skin_mask, strength=preset["even_strength"])
    r = _stage_tone_shift(
        r,
        skin_mask,
        red_push=preset["red_push"],
        amber_push=preset["amber_push"],
    )
    r = _stage_shadow_lift(
        r, skin_mask, max_lift=preset["lift_max"], cutoff=preset["lift_cutoff"]
    )
    r = _stage_specular_dim(r, skin_mask, strength=preset["specular_str"])
    return _to_u8(r)


def enhance_skin_bgr(
    img_bgr: np.ndarray, filter_id: str = DEFAULT_FILTER_ID
) -> np.ndarray:
    """OpenCV convenience wrapper: BGR in, BGR out."""
    rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
    out_rgb = enhance_skin_rgb(rgb, filter_id=filter_id)
    return cv2.cvtColor(out_rgb, cv2.COLOR_RGB2BGR)


def list_filters() -> dict:
    """Return filter metadata for API consumers / UI."""
    return {fid: {"label": p["label"]} for fid, p in FILTERS.items()}
