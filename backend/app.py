from fastapi import FastAPI, Request, HTTPException
from fastapi.responses import FileResponse
from fastapi.templating import Jinja2Templates
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from starlette.middleware.sessions import SessionMiddleware
import cv2
import mediapipe as mp
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps, ImageFilter, ImageEnhance, ImageChops
import io, base64, uuid, os, secrets, sqlite3
import asyncio
from datetime import datetime, timedelta

import json
import threading
from concurrent.futures import ThreadPoolExecutor, TimeoutError as _FutureTimeoutError
from pydantic import BaseModel, Field

# Optional: Snapchat-style skin smoothing (BiSeNet face parsing).
# If the module or its weights aren't available, the capture pipeline falls
# back to the existing enhance_image_snapchat_style pass.
try:
    import skin_enhance  # noqa: F401
    _SKIN_ENHANCE_AVAILABLE = True
except Exception as _skin_exc:  # pragma: no cover
    print(f"[app] skin_enhance unavailable: {_skin_exc}")
    _SKIN_ENHANCE_AVAILABLE = False

app = FastAPI()

# Anchor every relative path (static assets, fonts, templates, the built
# frontend) to THIS file's own location, not the process's current working
# directory. Every one of those was previously a bare relative path like
# "static/assets/bg_waves-2.png" — that only resolves if the process happens
# to be launched with backend/ as its CWD. Launched any other way (an IDE's
# "run" button, a script from the project root, a service manager, etc.)
# and every one of these silently fails — and the code was written to fail
# quietly (skip the background swap, skip the font, fall back to the
# original image) specifically so it wouldn't crash, which also means it
# never surfaced *why*. This was very likely the real reason the live
# background and final composited photo kept not showing bg_waves-2.
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
app.add_middleware(SessionMiddleware, secret_key=os.getenv("SESSION_SECRET_KEY", "colgate-smile-app-secret-key-for-session"))

app.add_middleware(
    CORSMiddleware,
    # Static allow-list — localhost ports + known deployment domains.
    allow_origins=[
        "http://localhost:5000",
        "http://localhost:3000",
        "http://localhost:5173",
        "http://localhost:5174",
        "http://localhost:2526",
        "https://appinterface.tolaram.com",
        "https://old-designer.outray.app",
    ],
    # Regex match — permits any private LAN IP on ANY port,
    # so the app can be opened from a phone on the same wifi without
    # needing a code change every time the laptop's IP changes.
    # Covers 10.*, 172.16–31.*, 192.168.*, and .local mDNS hostnames.
    allow_origin_regex=(
        r"http://(localhost|127\.0\.0\.1|"
        r"10\.\d+\.\d+\.\d+|"
        r"192\.168\.\d+\.\d+|"
        r"172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+|"
        r"[^/]+\.local"
        r"):\d+"
    ),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/static", StaticFiles(directory=os.path.join(BASE_DIR, "static")), name="static")
templates = Jinja2Templates(directory=os.path.join(BASE_DIR, "templates"))

UPLOAD_FOLDER = os.path.join(BASE_DIR, ".uploads")
SMILE_THRESHOLD = 50
MAX_PHOTO_AGE_HOURS = 6
ANALYTICS_DB_PATH = os.path.join(os.path.dirname(__file__), "analytics.db")

# Admin dashboard credentials (backend-verified rather than hardcoded in the
# JS bundle). Override via environment variables in production.
ADMIN_USERNAME = os.getenv("ADMIN_USERNAME", "admin")
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "colgate_tolaram_2025")

os.makedirs(UPLOAD_FOLDER, exist_ok=True)

mp_face_mesh = mp.solutions.face_mesh

# Module-level persistent FaceMesh instances.
# Recreating FaceMesh on every /analyze-frame call adds 200-400 ms of
# overhead and causes the landmark detection to behave like static_image_mode
# (no temporal smoothing). A single shared instance with static_image_mode=False
# is faster and gives much smoother, more accurate results.
# static_image_mode=True: treats every frame independently — no temporal state
# to corrupt when frames arrive out of order or from different clients.
# threading.Lock: MediaPipe is not thread-safe; FastAPI runs sync routes in a
# thread pool so concurrent /analyze-frame calls must be serialised.
_face_mesh_lock = threading.Lock()
_face_mesh_analyzer = mp_face_mesh.FaceMesh(
    static_image_mode=True,
    max_num_faces=1,
    refine_landmarks=True,
    min_detection_confidence=0.4,
    min_tracking_confidence=0.4,
)
_face_mesh_capture = mp_face_mesh.FaceMesh(
    static_image_mode=True,
    max_num_faces=1,
    refine_landmarks=True,
    min_detection_confidence=0.4,
)

# Persistent MediaPipe Hands instance — used as a reinforcement layer in
# create_person_mask (see below), not as the primary segmentation method.
# Confirmed via a real user capture + debug mask: rembg's saliency scoring
# can cleanly drop an ENTIRE hand+held-object region as "not the main
# subject" even when it's held close to the body, not at an extreme angle.
# That's a real, recurring failure mode (seen twice) — not something worth
# chasing further by re-tuning the segmentation model itself, since the
# actual fix is deterministic: explicitly detect hands and force that
# region to always be included in the final mask, regardless of what the
# saliency model decided.
_hands_lock = threading.Lock()
_hands_detector = mp.solutions.hands.Hands(
    static_image_mode=True,
    max_num_hands=2,
    min_detection_confidence=0.4,
)


def _get_hand_reinforcement_mask(img_bgr):
    """
    Returns a uint8 (H, W) mask (255 = definitely-person) covering any
    detected hands, generously padded to also cover whatever they're
    holding — a held object like a toothpaste box/tube extends past the
    hand itself, so the hand's own convex hull isn't enough on its own.
    Padding is scaled to each hand's own size (wrist-to-middle-knuckle
    distance) so it works whether the hand fills half the frame or is
    small in a wide shot, rather than a fixed pixel count that would be
    wrong at some distances.
    Returns an all-zero mask (safe no-op) if no hands are found or if hand
    detection itself errors — this is a reinforcement layer, not a
    required step, and must never be the reason a capture fails.
    """
    h, w = img_bgr.shape[:2]
    mask = np.zeros((h, w), dtype=np.uint8)
    try:
        with _hands_lock:
            rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
            results = _hands_detector.process(rgb)

        if not results.multi_hand_landmarks:
            return mask

        for hand_landmarks in results.multi_hand_landmarks:
            pts = np.array(
                [[lm.x * w, lm.y * h] for lm in hand_landmarks.landmark],
                dtype=np.float32,
            )
            wrist, mid_mcp = pts[0], pts[9]
            hand_scale = float(np.linalg.norm(mid_mcp - wrist))
            hull = cv2.convexHull(pts.astype(np.int32))
            hand_mask = np.zeros((h, w), dtype=np.uint8)
            cv2.fillConvexPoly(hand_mask, hull, 255)
            # Pad generously to cover a held object, scaled to hand size.
            # Capped both ends: floor so tiny/distant hands still get a
            # sane margin, ceiling so this can't runaway on a huge
            # close-up hand and swallow half the frame.
            pad = int(np.clip(hand_scale * 1.8, 20, 220))
            # cv2 dilate kernels must have odd-safe positive dimensions
            kernel = np.ones((pad, pad), np.uint8)
            hand_mask = cv2.dilate(hand_mask, kernel, iterations=1)
            mask = np.maximum(mask, hand_mask)

        return mask
    except Exception as e:
        print(f"[bg] hand reinforcement detection failed (non-fatal, skipping): {e}")
        return np.zeros((h, w), dtype=np.uint8)

# Module-level persistent rembg session for background-removal matting (see
# create_person_mask below). Same rationale as _face_mesh_analyzer above:
# creating a new session per-request would reload the ~176MB ONNX model
# every single call. Loaded once at import time so the (one-time, ~5s)
# model load cost is paid at server startup, not on a user's capture.
#
# CONCURRENCY, for a live multi-thousand-user event:
# - No lock around inference. ONNX Runtime's CPU execution provider
#   supports concurrent Run() calls on a single shared session — this is
#   covered by ORT's own test suite (testRunModelMultipleThreads). The
#   thread-safety issues that DO exist in ONNX Runtime are specific to
#   certain GPU execution providers (CUDA/DirectML); this server runs CPU
#   inference, so they don't apply. A lock here would serialize every
#   single capture through one matting call at a time — exactly the kind
#   of bottleneck that turns "a bit slow" into "everyone queued behind
#   everyone else" once real concurrent traffic shows up.
# - intra_op_num_threads is capped (default 2, override via
#   REMBG_INTRA_OP_THREADS env var) so a SINGLE inference doesn't try to
#   claim every CPU core on the box. Left at ORT's default (0 = use all
#   cores), one request landing on a small/shared server would starve
#   every other concurrent request of CPU. Capping it means many
#   concurrent captures share the machine reasonably instead of each one
#   fighting for all cores at once. Tune this based on the actual
#   deployment's core count — more cores available generally means you
#   can afford a slightly higher cap here.
_REMBG_AVAILABLE = True
try:
    import onnxruntime as _ort
    from rembg import remove as _rembg_remove, new_session as _rembg_new_session

    _rembg_sess_opts = _ort.SessionOptions()
    _rembg_sess_opts.intra_op_num_threads = int(os.environ.get("REMBG_INTRA_OP_THREADS", "2"))
    _rembg_session = _rembg_new_session("u2net", sess_opts=_rembg_sess_opts)
except Exception as _rembg_exc:
    _REMBG_AVAILABLE = False
    _rembg_session = None
    print(
        f"[app] WARNING: rembg unavailable ({_rembg_exc}) — create_person_mask "
        "will fall back to MediaPipe Selfie Segmentation.",
        flush=True,
    )

# Longest edge to downscale to before running matting. Modern phone/webcam
# frames can be huge (3000px+); u2net's own preprocessing resizes to a
# fixed small resolution internally regardless, so feeding it a smaller
# image up front costs nothing in matte quality (edges are feathered
# anyway) but meaningfully cuts encode/decode + inference time and peak
# memory per request — both of which matter a lot more at "thousands of
# concurrent users" than they do for a single test capture. The resulting
# alpha mask is upscaled back to the original resolution afterward.
_REMBG_MAX_EDGE = int(os.environ.get("REMBG_MAX_EDGE", "1024"))

# Hard cap on how long a single matting attempt is allowed to take before
# giving up and falling back to MediaPipe. Protects against one
# pathological request (corrupted frame, an unlucky OOM, an ONNX Runtime
# hang) tying up a worker thread indefinitely — at real event scale, a
# single stuck thread eating into a limited thread-pool budget can
# degrade the experience for many other concurrent users, not just the
# one whose photo triggered it.
_REMBG_TIMEOUT_SECONDS = float(os.environ.get("REMBG_TIMEOUT_SECONDS", "20"))
_rembg_executor = ThreadPoolExecutor(max_workers=max(4, (os.cpu_count() or 2) * 2))

# BOUNDED CONCURRENCY — this is the important one for a live multi-thousand-
# user event, and it's not optional polish. Tested with 10 truly
# simultaneous matting requests and NO concurrency limit: every single one
# degraded so badly from CPU contention that all 10 blew past an 8s
# timeout and fell back to the lower-quality MediaPipe path — the exact
# quality collapse this whole change exists to avoid, just triggered by
# *load* instead of lighting. Unbounded concurrency doesn't fail
# gracefully on a CPU-bound model — it fails ALL AT ONCE, for EVERYONE,
# right when traffic peaks.
#
# The fix is a semaphore capping how many matting calls run truly
# simultaneously. Extra requests during a burst wait briefly for a slot
# instead of all piling onto the CPU together and dragging every single
# one down. Default assumes each inference wants ~REMBG_INTRA_OP_THREADS
# cores (2), so max_concurrent = cores / 2 keeps the box from
# oversubscribing. MUST be re-tuned against the real deployment's actual
# core count via load testing before the event — don't ship the default
# blind. See REMBG_MAX_CONCURRENT env var.
_REMBG_MAX_CONCURRENT = int(
    os.environ.get("REMBG_MAX_CONCURRENT", str(max(1, (os.cpu_count() or 2) // 2)))
)
_rembg_semaphore = threading.Semaphore(_REMBG_MAX_CONCURRENT)
print(
    f"[app] rembg concurrency: max {_REMBG_MAX_CONCURRENT} simultaneous matting "
    f"calls (cpu_count={os.cpu_count()}) — tune REMBG_MAX_CONCURRENT after load "
    "testing the real deployment.",
    flush=True,
)

# Key facial landmarks for smile detection
LEFT_MOUTH = 61
RIGHT_MOUTH = 291
UPPER_LIP = 13
LOWER_LIP = 14


def _sanitize_phone(raw: str) -> str:
    """
    Keep only digits and a leading '+'. Nigerian formats accepted:
    08012345678, +2348012345678, 234 801 234 5678. Returns "" if no
    usable digits remain, or if fewer than 7 digits are present.
    """
    if not raw:
        return ""
    s = raw.strip()
    # Preserve a leading + if present
    plus = "+" if s.startswith("+") else ""
    digits = "".join(c for c in s if c.isdigit())
    if len(digits) < 7:
        return ""
    return (plus + digits)[:20]


def _sanitize_email(raw: str) -> str:
    """
    Lightweight email sanity check — not RFC-5322 perfect, good enough for
    a lead form. Returns "" if invalid.
    """
    if not raw:
        return ""
    s = raw.strip().lower()
    if len(s) > 120 or " " in s:
        return ""
    if "@" not in s or "." not in s.split("@", 1)[-1]:
        return ""
    local, _, domain = s.partition("@")
    if not local or not domain:
        return ""
    return s


def _sanitize_name(raw: str, max_len: int = 24) -> str:
    """
    Clean a user-entered name so it's safe to draw onto an image and share.
    - Strips whitespace, trims to max_len
    - Keeps only letters, spaces, hyphens, apostrophes (Yoruba/Igbo/Tamil
      names with diacritics are preserved because we don't restrict unicode)
    - Title-cases for consistent rendering
    - Returns "" if nothing usable remains
    """
    if not raw:
        return ""
    # Drop anything that looks like HTML/control characters
    cleaned = "".join(
        c for c in raw if c.isalpha() or c in (" ", "-", "'", ".", "’")
    ).strip()
    cleaned = " ".join(cleaned.split())  # collapse multiple spaces
    if not cleaned:
        return ""
    cleaned = cleaned[:max_len].rstrip()
    # Title-case only if the input was all lower/upper — preserves "McDonald"
    if cleaned == cleaned.lower() or cleaned == cleaned.upper():
        cleaned = cleaned.title()
    return cleaned


def get_personalized_quote(smile_score: int, name: str) -> str:
    """
    Return a quote that weaves the user's name in naturally.
    Falls back to the anonymous quote if name is empty.
    """
    safe = _sanitize_name(name)
    if not safe:
        return get_fallback_quote(smile_score)

    first = safe.split()[0]
    import random

    if smile_score >= 90:
        templates = [
            f"{first}, your smile lights up the world!",
            f"Radiance captured perfectly, {first}!",
            f"Confidence looks beautiful on you, {first}!",
            f"{first}'s smile could launch a thousand ships!",
            f"Pure joy, {first} — perfectly framed.",
            f"{first}, you're glowing like the sun!",
        ]
    elif smile_score >= 80:
        templates = [
            f"{first}, your joy is contagious!",
            f"That smile is pure magic, {first}!",
            f"Keep shining bright, {first}!",
            f"Happiness looks fabulous on you, {first}.",
            f"{first} just made the world brighter.",
            f"A smile worth celebrating, {first}!",
        ]
    elif smile_score >= 70:
        templates = [
            f"Beautiful smile, beautiful {first}!",
            f"{first}'s happiness shows!",
            f"Warmth captured in a moment, {first}!",
            f"{first}, that twinkle in your eyes seals it.",
            f"A smile that invites connection, {first}.",
            f"Genuine and wonderful, {first}.",
        ]
    elif smile_score >= 60:
        templates = [
            f"Every smile tells a story, {first}!",
            f"You're glowing today, {first}!",
            f"Positivity looks good on you, {first}!",
            f"{first}, this is the beginning of brilliance.",
            f"A spark waiting to ignite, {first}.",
            f"{first}, every day is brighter with you.",
        ]
    else:
        templates = [
            f"Your best smile is yet to come, {first}!",
            f"Keep smiling, {first} — keep shining!",
            f"Every smile is a gift, {first}!",
            f"Practice makes perfect, {first} — keep grinning!",
            f"The world needs more smiles like yours, {first}.",
            f"{first}, smile — it's your superpower!",
        ]

    return random.choice(templates)


def get_fallback_quote(smile_score):
    """Fallback quotes if Ollama is unavailable"""
    quotes_map = {
        90: [
            "Your smile lights up the world!",
            "Radiance captured perfectly!",
            "Confidence looks beautiful on you!",
            "A smile that could launch a thousand ships!",
            "Pure joy, perfectly framed.",
            "You're glowing like the sun!",
        ],
        80: [
            "Your joy is contagious!",
            "That smile is pure magic!",
            "Keep shining bright!",
            "Happiness looks fabulous on you.",
            "You just made the world brighter.",
            "A smile worth celebrating!",
        ],
        70: [
            "Beautiful smile, beautiful you!",
            "Your happiness shows!",
            "Warmth captured in a moment!",
            "That twinkle in your eyes seals it.",
            "A smile that invites connection.",
            "Genuine and wonderful.",
        ],
        60: [
            "Every smile tells a story!",
            "You're glowing today!",
            "Positivity looks good on you!",
            "This is just the beginning of brilliance.",
            "A spark waiting to ignite.",
            "Every day is brighter with you.",
        ],
        0: [
            "Your best smile is yet to come!",
            "Keep smiling, keep shining!",
            "Every smile is a gift!",
            "Practice makes perfect – keep grinning!",
            "The world needs more smiles like yours.",
            "Smile, it's your superpower!",
        ],
    }

    for threshold in sorted(quotes_map.keys(), reverse=True):
        if smile_score >= threshold:
            import random

            return random.choice(quotes_map[threshold])

    return "Smile bright, shine bright!"


def decode_base64_image(data_url, keep_alpha=False):
    if not data_url:
        return None
    if "," in data_url:
        data = data_url.split(",", 1)[1]
    else:
        data = data_url
    try:
        image_bytes = base64.b64decode(data)
    except Exception as e:
        raise ValueError("Invalid base64 image data: " + str(e))
    nparr = np.frombuffer(image_bytes, np.uint8)
    flags = cv2.IMREAD_UNCHANGED if keep_alpha else cv2.IMREAD_COLOR
    img = cv2.imdecode(nparr, flags)
    return img


def compute_smile_score(landmarks, image_width, image_height):
    """
    Mouth-only smile score. No centering, no head angle, no eye checks.
    Two signals — both purely from the mouth landmarks.

    S1 (70%): mouth corner spread relative to inter-eye distance.
    S2 (30%): lip gap relative to mouth width (rewards open-mouth smiles).
    """
    try:
        def px(idx):
            x, y = landmarks[idx]
            return x * image_width, y * image_height

        lmx, lmy = px(LEFT_MOUTH)   # 61 — left corner
        rmx, rmy = px(RIGHT_MOUTH)  # 291 — right corner
        ulx, uly = px(UPPER_LIP)    # 13 — top of upper lip
        llx, lly = px(LOWER_LIP)    # 14 — bottom of lower lip

        # Face-size reference: inter-eye distance (stable, scale-invariant)
        lex, _ = px(33)
        rex, _ = px(263)
        face_ref = max(1.0, abs(rex - lex))

        # S1: mouth width vs face reference
        mouth_width = max(1.0, abs(rmx - lmx))
        width_ratio = mouth_width / face_ref
        # Neutral ~0.55, relaxed smile ~0.70, big smile ~0.90+
        s1 = int(min(100, max(0, ((width_ratio - 0.52) / 0.38) * 100)))

        # S2: lip gap vs mouth width
        lip_sep = max(0.0, lly - uly)
        lip_ratio = lip_sep / max(1.0, mouth_width)
        # Any visible gap (>0.05) starts scoring; wide open ~0.20 = 100
        s2 = int(min(100, max(0, ((lip_ratio - 0.02) / 0.18) * 100)))

        score = int(0.60 * s1 + 0.40 * s2)
        return min(100, max(0, score))

    except Exception as e:
        print(f"Error computing smile score: {e}")
        return 0


def _apply_sepia_blend(pil_img, amount):
    """Blend `amount` (0..1) of a classic sepia tone into the image —
    mirrors CSS `sepia(amount)`."""
    arr = np.array(pil_img, dtype=np.float32)
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    tr = 0.393 * r + 0.769 * g + 0.189 * b
    tg = 0.349 * r + 0.686 * g + 0.168 * b
    tb = 0.272 * r + 0.534 * g + 0.131 * b
    sepia = np.stack([tr, tg, tb], axis=-1)
    out = arr * (1 - amount) + sepia * amount
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))


def _apply_hue_rotate(pil_img, degrees):
    """Rotate hue by `degrees` — mirrors CSS `hue-rotate(Ndeg)`."""
    hsv = pil_img.convert("HSV")
    h, s, v = hsv.split()
    h_arr = np.array(h, dtype=np.int16)
    shift = int(round((degrees % 360) / 360.0 * 255))
    h_arr = (h_arr + shift) % 256
    h_new = Image.fromarray(h_arr.astype(np.uint8), mode="L")
    return Image.merge("HSV", (h_new, s, v)).convert("RGB")


def apply_filter_to_cv2_image(img_bgr, filter_type):
    """
    Apply Colgate brand-friendly filters to OpenCV BGR image
    Returns filtered BGR image
    """
    if filter_type == "none" or not filter_type:
        return img_bgr

    # Convert to PIL for easier manipulation
    img_rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
    pil_img = Image.fromarray(img_rgb)

    if filter_type == "warm":
        # Warm glow: golden tones, slightly enhanced color and contrast
        img_array = np.array(pil_img, dtype=np.float32)
        # Increase reds, slightly increase greens, decrease blues
        img_array[:, :, 0] = np.clip(img_array[:, :, 0] * 1.15 + 15, 0, 255)  # red
        img_array[:, :, 1] = np.clip(img_array[:, :, 1] * 1.05 + 10, 0, 255)  # green
        img_array[:, :, 2] = np.clip(img_array[:, :, 2] * 0.95, 0, 255)  # blue
        pil_img = Image.fromarray(img_array.astype(np.uint8))
        # Enhance color and contrast
        enhancer = ImageEnhance.Color(pil_img)
        pil_img = enhancer.enhance(1.3)
        enhancer = ImageEnhance.Contrast(pil_img)
        pil_img = enhancer.enhance(1.2)

    elif filter_type == "vibrant":
        # Vibrant: highly saturated, bright, and contrasty
        enhancer = ImageEnhance.Color(pil_img)
        pil_img = enhancer.enhance(1.7)
        enhancer = ImageEnhance.Brightness(pil_img)
        pil_img = enhancer.enhance(1.15)
        enhancer = ImageEnhance.Contrast(pil_img)
        pil_img = enhancer.enhance(1.2)

    elif filter_type == "bright":
        # Bright: increased brightness and clarity, slightly cooler
        enhancer = ImageEnhance.Brightness(pil_img)
        pil_img = enhancer.enhance(1.3)
        enhancer = ImageEnhance.Contrast(pil_img)
        pil_img = enhancer.enhance(1.25)
        # Add a touch of sharpness
        pil_img = pil_img.filter(
            ImageFilter.UnsharpMask(radius=1, percent=50, threshold=0)
        )

    elif filter_type == "natural":
        # Natural: balanced enhancement, true to life but with a little pop
        enhancer = ImageEnhance.Brightness(pil_img)
        pil_img = enhancer.enhance(1.1)
        enhancer = ImageEnhance.Contrast(pil_img)
        pil_img = enhancer.enhance(1.15)
        enhancer = ImageEnhance.Color(pil_img)
        pil_img = enhancer.enhance(1.2)
        # Slight sharpening for detail
        pil_img = pil_img.filter(ImageFilter.SHARPEN)

    elif filter_type == "bw":
        # Black & White: classic grayscale with enhanced contrast
        pil_img = pil_img.convert("L").convert("RGB")  # ensure RGB mode
        enhancer = ImageEnhance.Contrast(pil_img)
        pil_img = enhancer.enhance(1.4)

    elif filter_type == "glow":
        # "Sepia" in the UI — CSS: sepia(0.4) saturate(1.2) hue-rotate(-10deg)
        pil_img = _apply_sepia_blend(pil_img, 0.4)
        pil_img = ImageEnhance.Color(pil_img).enhance(1.2)
        pil_img = _apply_hue_rotate(pil_img, -10)

    elif filter_type == "rose":
        # CSS: brightness(1.08) saturate(1.35) hue-rotate(-10deg)
        pil_img = ImageEnhance.Brightness(pil_img).enhance(1.08)
        pil_img = ImageEnhance.Color(pil_img).enhance(1.35)
        pil_img = _apply_hue_rotate(pil_img, -10)

    elif filter_type == "mint":
        # CSS: contrast(1.1) saturate(1.25) sepia(0.08)
        pil_img = ImageEnhance.Contrast(pil_img).enhance(1.1)
        pil_img = ImageEnhance.Color(pil_img).enhance(1.25)
        pil_img = _apply_sepia_blend(pil_img, 0.08)

    elif filter_type == "dream":
        # CSS: brightness(1.05) saturate(1.4) contrast(1.08)
        pil_img = ImageEnhance.Brightness(pil_img).enhance(1.05)
        pil_img = ImageEnhance.Color(pil_img).enhance(1.4)
        pil_img = ImageEnhance.Contrast(pil_img).enhance(1.08)

    elif filter_type == "neon":
        # CSS: saturate(1.8) contrast(1.25) hue-rotate(210deg)
        pil_img = ImageEnhance.Color(pil_img).enhance(1.8)
        pil_img = ImageEnhance.Contrast(pil_img).enhance(1.25)
        pil_img = _apply_hue_rotate(pil_img, 210)

    elif filter_type == "vintage":
        # CSS: sepia(0.35) saturate(1.15) contrast(1.02)
        pil_img = _apply_sepia_blend(pil_img, 0.35)
        pil_img = ImageEnhance.Color(pil_img).enhance(1.15)
        pil_img = ImageEnhance.Contrast(pil_img).enhance(1.02)

    # Convert back to BGR for OpenCV
    filtered_rgb = np.array(pil_img)
    filtered_bgr = cv2.cvtColor(filtered_rgb, cv2.COLOR_RGB2BGR)
    return filtered_bgr


def whiten_teeth_mediapipe(img):
    original = img.copy()
    h, w, _ = img.shape

    with mp_face_mesh.FaceMesh(
        static_image_mode=True,
        max_num_faces=1,
        refine_landmarks=True,
        min_detection_confidence=0.5,
    ) as face_mesh:

        rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
        results = face_mesh.process(rgb)

        if not results.multi_face_landmarks:
            print("No face detected")
            return original

        INNER_MOUTH = [
            78,
            191,
            80,
            81,
            82,
            13,
            312,
            311,
            310,
            415,
            95,
            88,
            178,
            87,
            14,
            317,
            402,
            318,
            324,
            308,
        ]

        mouth_mask = np.zeros((h, w), dtype=np.uint8)

        for face in results.multi_face_landmarks:
            pts = []
            for idx in INNER_MOUTH:
                lm = face.landmark[idx]
                pts.append([int(lm.x * w), int(lm.y * h)])
            pts = np.array(pts, dtype=np.int32)
            cv2.fillPoly(mouth_mask, [pts], 255)

        mouth_mask = cv2.GaussianBlur(mouth_mask, (31, 31), 0)
        mouth_mask_f = mouth_mask.astype(np.float32) / 255.0

        hsv = cv2.cvtColor(original, cv2.COLOR_BGR2HSV)

        lower_tongue1 = np.array([0, 50, 30])
        upper_tongue1 = np.array([15, 255, 255])
        lower_tongue2 = np.array([160, 50, 30])
        upper_tongue2 = np.array([180, 255, 255])

        tongue_mask1 = cv2.inRange(hsv, lower_tongue1, upper_tongue1)
        tongue_mask2 = cv2.inRange(hsv, lower_tongue2, upper_tongue2)
        tongue_mask = cv2.bitwise_or(tongue_mask1, tongue_mask2)
        tongue_mask = cv2.bitwise_and(tongue_mask, mouth_mask)
        tongue_mask = cv2.GaussianBlur(tongue_mask, (25, 25), 0)
        tongue_f = tongue_mask.astype(np.float32) / 255.0

        teeth_mask_f = np.clip(mouth_mask_f - tongue_f, 0, 1)

        lab = cv2.cvtColor(original, cv2.COLOR_BGR2LAB)
        L, A, B = cv2.split(lab)

        clahe = cv2.createCLAHE(clipLimit=2.5, tileGridSize=(8, 8))
        L_eq = clahe.apply(L)

        lab_eq = cv2.merge([L_eq, A, B])
        eq_img = cv2.cvtColor(lab_eq, cv2.COLOR_LAB2BGR)

        lab2 = cv2.cvtColor(eq_img, cv2.COLOR_BGR2LAB)
        L2, A2, B2 = cv2.split(lab2)

        L2 = np.clip(L2 + 75 * teeth_mask_f, 0, 255)
        B2 = np.clip(B2 - 12 * teeth_mask_f, 0, 255)

        whitened_lab = cv2.merge(
            [L2.astype(np.uint8), A2.astype(np.uint8), B2.astype(np.uint8)]
        )

        whitened = cv2.cvtColor(whitened_lab, cv2.COLOR_LAB2BGR)

        blurred = cv2.GaussianBlur(whitened, (0, 0), 2.5)
        sharp = cv2.addWeighted(whitened, 1.6, blurred, -0.6, 0)

        mask3 = np.stack([teeth_mask_f] * 3, axis=2)
        final = (original * (1 - mask3) + sharp * mask3).astype(np.uint8)

        final = _add_teeth_shine(final, teeth_mask_f, pts, t=0.0)

        return final


def _add_teeth_shine(img, teeth_mask_f, pts, t):
    """
    Diamond/sunray glint on a single front tooth:
    - Subtle gloss streak across teeth
    - ONE hero sparkle with long radiating arms (like light hitting a gem)
    - Arms extend outside the teeth for a real sunray/diamond feel
    - Soft prism colour tint on diagonal arms
    """
    import numpy as np
    import cv2

    h, w = img.shape[:2]
    result = img.copy().astype(np.float32)

    x_min, y_min = pts.min(axis=0)
    x_max, y_max = pts.max(axis=0)
    teeth_w = max(1, int(x_max - x_min))
    teeth_h = max(1, int(y_max - y_min))

    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)

    # =========================
    # 1. SUBTLE GLOSS STREAK (kept gentle — hero sparkle is the star)
    # =========================
    norm_x = (xx - x_min) / teeth_w
    norm_y = (yy - y_min) / teeth_h
    diag_pos = norm_x - norm_y

    streak = np.exp(-((diag_pos - 0.10) ** 2) / (2 * 0.05**2))
    y_fade = np.clip(1.2 - norm_y / 0.5, 0, 1)
    streak = streak * y_fade * 0.35
    streak = cv2.GaussianBlur(streak.astype(np.float32), (11, 11), 0)
    streak *= teeth_mask_f

    for c in range(3):
        result[:, :, c] = np.clip(result[:, :, c] + streak * 180, 0, 255)

    # =========================
    # 2. SINGLE HERO DIAMOND GLINT — side tooth (left 18% or right 82%), smaller
    # =========================
    candidates = [
        (x_min + int(teeth_w * frac), y_min + int(teeth_h * 0.22))
        for frac in [0.18, 0.82]  # side tooth only — never centre
    ]
    best_sx, best_sy = candidates[0]
    best_brightness = -1
    for cx, cy in candidates:
        cx = int(np.clip(cx, 0, w - 1))
        cy = int(np.clip(cy, 0, h - 1))
        if teeth_mask_f[cy, cx] < 0.25:
            continue
        b = float(img[cy, cx, 0]) * 0.114 + float(img[cy, cx, 1]) * 0.587 + float(img[cy, cx, 2]) * 0.299
        if b > best_brightness:
            best_brightness = b
            best_sx, best_sy = cx, cy

    sx = int(np.clip(best_sx, 0, w - 1))
    sy = int(np.clip(best_sy, 0, h - 1))

    dx = xx - sx
    dy = yy - sy

    # Narrower, shorter arms — smaller sparkle
    arm_half_w = max(1.0, teeth_h * 0.025) ** 2
    ray_radius = max(teeth_w, teeth_h) * 0.45

    arm_diag = np.exp(-((dx - dy) ** 2) / arm_half_w)
    arm_vert = np.exp(-(dx**2) / arm_half_w)

    dist = np.sqrt(dx**2 + dy**2)
    ray_falloff = np.clip(1.0 - dist / ray_radius, 0, 1)

    # Smaller core + glow
    core_r = max(0.8, teeth_h * 0.03) ** 2
    core = np.exp(-(dx**2 + dy**2) / core_r)

    glow_r = max(2.0, teeth_h * 0.09) ** 2
    glow = np.exp(-(dx**2 + dy**2) / glow_r)

    ray_diag = arm_diag * ray_falloff * 0.45
    ray_vert = arm_vert * ray_falloff * 0.35

    ray_b = ray_diag * 1.0  + ray_vert
    ray_g = ray_diag * 0.88 + ray_vert
    ray_r = ray_diag * 0.65 + ray_vert

    ray_channels = [ray_b, ray_g, ray_r]

    core_glow = core * 2.8 + glow * 0.9

    for c, ray_c in enumerate(ray_channels):
        result[:, :, c] = np.clip(result[:, :, c] + ray_c * 200, 0, 255)

    for c in range(3):
        result[:, :, c] = np.clip(result[:, :, c] + core_glow * 240, 0, 255)

    glint_map = core_glow + (ray_diag + ray_vert) * 0.25
    bloom = cv2.GaussianBlur(glint_map.astype(np.float32), (21, 21), 0)
    for c in range(3):
        result[:, :, c] = np.clip(result[:, :, c] + bloom * 110, 0, 255)

    # =========================
    # 3. FINAL POLISH
    # =========================
    result = np.clip(result * 1.03, 0, 255)

    return result.astype(np.uint8)


def enhance_image_snapchat_style(image_path, output_path=None):
    if isinstance(image_path, str):
        img = cv2.imread(image_path)
        img_rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    else:
        # The input is a BGR numpy array
        img_rgb = cv2.cvtColor(image_path, cv2.COLOR_BGR2RGB)

    pil_img = Image.fromarray(img_rgb)

    brightness_enhancer = ImageEnhance.Brightness(pil_img)
    pil_img = brightness_enhancer.enhance(1.1)

    contrast_enhancer = ImageEnhance.Contrast(pil_img)
    pil_img = contrast_enhancer.enhance(1.15)

    color_enhancer = ImageEnhance.Color(pil_img)
    pil_img = color_enhancer.enhance(1.2)

    pil_img = pil_img.filter(
        ImageFilter.UnsharpMask(radius=1, percent=100, threshold=3)
    )

    enhanced = np.array(pil_img)
    enhanced = cv2.bilateralFilter(enhanced, d=5, sigmaColor=20, sigmaSpace=20)

    enhanced = enhanced.astype(np.float32)
    enhanced[:, :, 0] = np.clip(enhanced[:, :, 0] * 1.02, 0, 255)
    enhanced[:, :, 1] = np.clip(enhanced[:, :, 1] * 1.01, 0, 255)
    enhanced = enhanced.astype(np.uint8)

    if output_path:
        enhanced_bgr = cv2.cvtColor(enhanced, cv2.COLOR_RGB2BGR)
        cv2.imwrite(output_path, enhanced_bgr)

    return cv2.cvtColor(enhanced, cv2.COLOR_RGB2BGR)


def create_person_mask(img_bgr):
    """
    Build a soft person-vs-background mask. Returns a uint8 (H, W) array
    where 255 = person.

    REPLACED MediaPipe Selfie Segmentation with rembg (u2net) as the
    primary method. MediaPipe's confidence output turned out to be
    unreliable in a way parameter-tuning couldn't fix: on some real
    captures (bad lighting/exposure) its per-pixel confidence came back
    low across large INTERIOR regions of the person, not just at edges —
    producing a translucent/ghosted look across the whole subject after
    alpha-blending, not just a rough edge. That's a ceiling of a
    lightweight, real-time-oriented model, not something erosion/closing/
    threshold tuning can reliably fix.

    rembg (u2net) is a dedicated matting model — heavier, not real-time,
    but this only ever runs once per capture (not live), so the ~1-2s cost
    is a non-issue. Tested against a real photo with an extended arm
    holding a product (the exact pose that broke MediaPipe): full result,
    clean edges, no ghosting, no missing chunks. See chat for the
    comparison.

    The actual background-pasting step is UNCHANGED — this function still
    just returns a mask; composite_with_bg_ember still deterministically
    pastes the same bg_ember.png file every time. Swapping the matting
    model doesn't touch background consistency at all.

    Falls back to the previous MediaPipe approach only if rembg failed to
    install/load at startup (see _REMBG_AVAILABLE), or if a single matting
    attempt errors out or exceeds _REMBG_TIMEOUT_SECONDS — better than a
    hard crash or a hung request, though MediaPipe's quality ceiling still
    applies in that path.
    """
    if _REMBG_AVAILABLE:
        try:
            h0, w0 = img_bgr.shape[:2]
            long_edge = max(h0, w0)
            scale = min(1.0, _REMBG_MAX_EDGE / long_edge) if long_edge > 0 else 1.0
            if scale < 1.0:
                small = cv2.resize(
                    img_bgr, (max(1, int(w0 * scale)), max(1, int(h0 * scale))),
                    interpolation=cv2.INTER_AREA,
                )
            else:
                small = img_bgr

            rgb = cv2.cvtColor(small, cv2.COLOR_BGR2RGB)
            pil_img = Image.fromarray(rgb)
            buf = io.BytesIO()
            pil_img.save(buf, format="PNG")
            input_bytes = buf.getvalue()

            # Bounded concurrency: wait for a semaphore slot before
            # submitting inference, so at most _REMBG_MAX_CONCURRENT
            # mattings ever run at once — see the concurrency note above
            # _REMBG_AVAILABLE for why this matters at real event scale.
            # If even acquiring a slot takes too long, the system is
            # already saturated — fail fast to MediaPipe rather than
            # queuing indefinitely behind everyone else.
            got_slot = _rembg_semaphore.acquire(timeout=_REMBG_TIMEOUT_SECONDS)
            if not got_slot:
                print(
                    f"[bg] rembg at capacity ({_REMBG_MAX_CONCURRENT} concurrent) — "
                    f"no slot within {_REMBG_TIMEOUT_SECONDS}s, falling back to MediaPipe",
                    flush=True,
                )
                raise TimeoutError("rembg semaphore acquire timed out")

            try:
                # No lock around the inference call itself — see the
                # concurrency note above _REMBG_AVAILABLE for why concurrent
                # Run() calls on one shared session are safe here. Still
                # routed through the executor + future.result(timeout=...)
                # so one pathological request (corrupted frame, an unlucky
                # hang) can't block this thread indefinitely even once it
                # has its slot.
                future = _rembg_executor.submit(_rembg_remove, input_bytes, session=_rembg_session)
                try:
                    result_bytes = future.result(timeout=_REMBG_TIMEOUT_SECONDS)
                except _FutureTimeoutError:
                    print(
                        f"[bg] rembg matting exceeded {_REMBG_TIMEOUT_SECONDS}s — "
                        "falling back to MediaPipe for this capture",
                        flush=True,
                    )
                    raise
            finally:
                _rembg_semaphore.release()

            result_img = Image.open(io.BytesIO(result_bytes)).convert("RGBA")
            alpha = np.array(result_img)[:, :, 3]

            # Upscale back to the original resolution if we downscaled for
            # matting — the alpha gets feathered next anyway, so the
            # slightly softer upscaled edge costs nothing visually.
            if alpha.shape[:2] != (h0, w0):
                alpha = cv2.resize(alpha, (w0, h0), interpolation=cv2.INTER_LINEAR)

            # Hand reinforcement — see _get_hand_reinforcement_mask's
            # docstring. Union (max) with the rembg alpha so a detected
            # hand+held-object region is guaranteed to stay in the final
            # photo even if rembg's own saliency scoring decided it wasn't
            # part of "the subject". This is strictly additive — it can
            # only ADD confidence rembg was missing, never remove any.
            hand_mask = _get_hand_reinforcement_mask(img_bgr)
            if hand_mask.shape[:2] != alpha.shape[:2]:
                hand_mask = cv2.resize(hand_mask, (alpha.shape[1], alpha.shape[0]), interpolation=cv2.INTER_LINEAR)
            alpha = np.maximum(alpha, hand_mask)

            # Fill small interior holes — scattered low-confidence patches
            # WITHIN an otherwise-detected person region. Confirmed via a
            # real capture: a plain, low-texture white shirt got dark
            # blotchy "stains" where the black background bled through
            # small pockets of lower alpha confidence. u2net is a saliency
            # model — it's biased toward confidently finding "the
            # interesting subject" (face, held product, edges) and can be
            # less consistently confident about large flat, low-contrast
            # surfaces like plain clothing, even while correctly judging
            # the region is part of the person overall.
            # This only touches ENCLOSED gaps inside the silhouette —
            # verified on a synthetic test — not the true outer boundary,
            # which needs to stay soft/feathered as-is.
            binary = (alpha > 100).astype(np.uint8) * 255
            close_kernel = np.ones((9, 9), np.uint8)
            closed = cv2.morphologyEx(binary, cv2.MORPH_CLOSE, close_kernel, iterations=4)
            newly_filled = (closed > 0) & (binary == 0)
            alpha = np.where(newly_filled, 255, alpha).astype(np.uint8)

            # rembg's own alpha is already reasonably soft/anti-aliased —
            # this is just a little extra insurance smoothing, not doing
            # the heavy lifting the way the old Gaussian blur had to.
            alpha = cv2.GaussianBlur(alpha, (5, 5), 0)

            coverage = float((alpha > 128).sum()) / alpha.size
            print(f"[bg] person mask OK (rembg/u2net) — coverage {coverage:.1%}")

            # DEBUG INSTRUMENTATION — default ON right now (pre-event
            # testing period) specifically because of a real, still-
            # unexplained case: /detect-colgate clearly saw a held Colgate
            # box in the exact frame this function also processes, but the
            # box was missing from the final photo. Couldn't reproduce it
            # against test photos, which means the next real occurrence is
            # the only way to actually see what's happening — this saves
            # the raw input frame and the resulting alpha mask side by
            # side so it can be inspected directly instead of guessed at.
            # MUST be turned off (set DEBUG_SAVE_MASKS=0) before the live
            # event — this writes two extra files per capture and isn't
            # something you want running at real traffic volume.
            if os.environ.get("DEBUG_SAVE_MASKS", "1") == "1":
                try:
                    dbg_dir = os.path.join(BASE_DIR, ".uploads", "debug_masks")
                    os.makedirs(dbg_dir, exist_ok=True)
                    stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
                    cv2.imwrite(os.path.join(dbg_dir, f"{stamp}_input.jpg"), img_bgr)
                    cv2.imwrite(os.path.join(dbg_dir, f"{stamp}_alpha.png"), alpha)
                    print(f"[bg] debug: saved {stamp}_input.jpg / {stamp}_alpha.png to {dbg_dir}")
                except Exception as dbg_exc:
                    print(f"[bg] debug save failed (non-fatal): {dbg_exc}")

            return alpha
        except Exception as e:
            print(f"[bg] rembg matting failed ({e}) — falling back to MediaPipe for this capture")

    # ── Fallback: MediaPipe Selfie Segmentation ─────────────────────────
    try:
        import mediapipe as mp

        mp_selfie_segmentation = mp.solutions.selfie_segmentation

        with mp_selfie_segmentation.SelfieSegmentation(
            model_selection=0
        ) as selfie_seg:
            rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
            results = selfie_seg.process(rgb)

            if results.segmentation_mask is None:
                print("[bg] Selfie segmentation returned None — falling back to full mask")
                return (
                    np.ones((img_bgr.shape[0], img_bgr.shape[1]), dtype=np.uint8) * 255
                )

            raw = results.segmentation_mask
            mask = (raw > 0.45).astype(np.uint8) * 255

            close_kernel = np.ones((9, 9), np.uint8)
            mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, close_kernel, iterations=4)

            open_kernel = np.ones((3, 3), np.uint8)
            mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, open_kernel, iterations=1)

            # Same hand reinforcement as the rembg path above — this
            # fallback path can have the same "drops the held object"
            # failure mode, so it gets the same safety net.
            hand_mask = _get_hand_reinforcement_mask(img_bgr)
            if hand_mask.shape[:2] != mask.shape[:2]:
                hand_mask = cv2.resize(hand_mask, (mask.shape[1], mask.shape[0]), interpolation=cv2.INTER_LINEAR)
            mask = np.maximum(mask, hand_mask)

            mask = cv2.GaussianBlur(mask, (17, 17), 0)

            coverage = float((mask > 128).sum()) / mask.size
            print(f"[bg] person mask OK (mediapipe fallback) — coverage {coverage:.1%}")
            return mask

    except Exception as e:
        print(f"[bg] Error creating person mask: {e}")
        return np.ones((img_bgr.shape[0], img_bgr.shape[1]), dtype=np.uint8) * 255


def auto_expose(img_bgr, target_mean=135):
    """
    Lift underexposed webcam frames before filtering.

    Most laptop webcams crush shadows on dark skin — the raw frame comes in
    with mean luminance ~60 when it should be ~130, and everything
    downstream looks muddy. This function estimates the face region's
    brightness, and if it's low, applies a gamma lift + mild CLAHE to
    bring it up without blowing out highlights.

    Crucially this is *exposure correction*, not skin-lightening: it fixes
    a camera capture error, it doesn't change the subject's pigmentation.
    A well-lit photo of the same person would look the same.
    """
    try:
        lab = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2LAB)
        L = lab[:, :, 0]

        # Try to find a face via FaceMesh bounding box; fall back to center crop.
        # We use central 50% of the image as the "subject" region.
        h, w = img_bgr.shape[:2]
        cy0, cy1 = int(h * 0.2), int(h * 0.8)
        cx0, cx1 = int(w * 0.2), int(w * 0.8)
        subject_mean = float(L[cy0:cy1, cx0:cx1].mean())
        overall_mean = float(L.mean())

        # If subject is dark but overall frame has bright regions (window,
        # bright background), we MUST lift the subject. This is the
        # classic "backlit webcam" problem that wrecked the image we saw.
        if subject_mean >= target_mean * 0.9:
            print(f"[expose] subject L* mean={subject_mean:.0f} — no lift needed")
            return img_bgr

        # Gamma correction: out = in ^ (1/gamma) where gamma > 1 brightens.
        # We want subject_mean ^ (1/gamma) = target_mean in [0,1] space,
        # so gamma = log(sub_norm) / log(tgt_norm)  (both < 1, both logs < 0)
        sub_norm = max(1, subject_mean) / 255.0
        tgt_norm = target_mean / 255.0
        import math
        gamma = math.log(sub_norm) / math.log(tgt_norm)
        # Clamp so we don't over-brighten. gamma in [1.0, 2.2] — 2.2 is
        # already an aggressive lift, anything higher starts looking plasticky.
        gamma = max(1.0, min(gamma, 2.2))

        # Apply gamma LUT — out[i] = 255 * (i/255) ^ (1/gamma)
        inv_g = 1.0 / gamma
        table = np.array(
            [((i / 255.0) ** inv_g) * 255 for i in range(256)]
        ).astype(np.uint8)
        L_lifted = cv2.LUT(L, table)

        # Mild CLAHE on top to recover midtone contrast after the lift
        clahe = cv2.createCLAHE(clipLimit=1.5, tileGridSize=(8, 8))
        L_lifted = clahe.apply(L_lifted)

        lab[:, :, 0] = L_lifted
        out = cv2.cvtColor(lab, cv2.COLOR_LAB2BGR)

        new_mean = float(cv2.cvtColor(out, cv2.COLOR_BGR2LAB)[:, :, 0].mean())
        print(
            f"[expose] lifted: subject {subject_mean:.0f} → overall "
            f"{overall_mean:.0f} → {new_mean:.0f} (gamma={gamma:.2f})"
        )
        return out
    except Exception as exc:
        print(f"[expose] failed, using original frame: {exc}")
        return img_bgr


def composite_with_bg_ember(img_bgr, mask=None):
    """
    Composite the person (from mask) over the single approved background
    asset `static/assets/bg_ember.png` (the "ember" background). If mask
    is None, uses
    create_person_mask(img_bgr). Mask should be uint8 0..255.
    Returns composited BGR image (uint8) — this is a raw OpenCV numpy array,
    NOT a PIL Image. Callers must convert it back with
    Image.fromarray(cv2.cvtColor(result, cv2.COLOR_BGR2RGB)) before doing
    any PIL operations on it.
    """
    try:
        h, w = img_bgr.shape[:2]
        bg_path = os.path.join(BASE_DIR, "static", "assets", "bg_ember.png")
        if not os.path.exists(bg_path):
            print(f"[bg] background asset not found at {bg_path}; returning original image")
            return img_bgr

        bg_img = Image.open(bg_path).convert("RGB")
        bg_resized = bg_img.resize((w, h), Image.LANCZOS)
        bg_bgr = cv2.cvtColor(np.array(bg_resized), cv2.COLOR_RGB2BGR)

        if mask is None:
            try:
                person_mask = create_person_mask(img_bgr)
            except Exception as e:
                print(f"[bg] create_person_mask failed, using full person mask: {e}")
                person_mask = np.ones((h, w), dtype=np.uint8) * 255
        else:
            person_mask = mask.astype(np.uint8)

        # Ensure mask shape
        if person_mask.shape != (h, w):
            person_mask = cv2.resize(person_mask, (w, h))
            person_mask = (person_mask > 128).astype(np.uint8) * 255

        mask_f = (person_mask.astype(np.float32) / 255.0)[:, :, None]
        composited = (img_bgr.astype(np.float32) * mask_f + bg_bgr.astype(np.float32) * (1.0 - mask_f)).astype(np.uint8)
        return composited
    except Exception as exc:
        print(f"[bg] composite_with_bg_ember failed: {exc}")
        return img_bgr


def generate_colgate_output(
    img_bgr,
    smile_score,
    filter_type="none",
    background=None,
    quote=None,
    skin_filter="smooth",
    sticker_overlay="",
    skip_background_composite=False,
):
    """
    Creates the final Colgate-branded downloaded photo.
    Portrait output (3:4), quote overlaid on image, sparkle on tooth side.
    """
    # =========================================================================
    # CROP TO PORTRAIT (3:4) — centre-crop the landscape webcam frame.
    # Keep full height, crop width to h*(3/4) centred on the person.
    # e.g. 1280×720 → crop width to 540, centred → 540×720 portrait frame.
    # This preserves the person at natural size with no scaling or padding.
    # =========================================================================
    h, w = img_bgr.shape[:2]
    target_w = int(h * 3 / 4)
    if w > target_w:
        x0 = (w - target_w) // 2
        img_bgr = img_bgr[:, x0:x0 + target_w]

    # =========================================================================
    # SECTION 1: IMAGE PROCESSING
    # =========================================================================
    try:
        if filter_type and filter_type != "none":
            img_bgr = apply_filter_to_cv2_image(img_bgr, filter_type)

        # No local teeth whitening or face beautification — AI will handle those.
        result = img_bgr

        # Face beauty and skin enhancement are exclusively handled by the AI proxy.
        # No local skin smoothing or snapchat-style filters are applied here.
    except Exception as e:
        print(f"Error in processing: {e}")
        import traceback
        traceback.print_exc()
        result = img_bgr

    img = Image.fromarray(cv2.cvtColor(result, cv2.COLOR_BGR2RGB))
    W, H = img.size

    # =========================================================================
    # SECTION 2: BACKGROUND REMOVAL + SINGLE BACKGROUND COMPOSITION
    # Skipped entirely when skip_background_composite is True — that means
    # /ai-filter already composited a photoreal background via the
    # multi-image xAI call, and running the classical segmentation+alpha
    # composite on TOP of that would just paste a second, redundant
    # (and lower-quality) background pass over a background that's already
    # there, likely introducing the exact hard-edge artifact the AI path
    # exists to avoid.
    #
    # When it does run (AI enhancement wasn't used or failed), it composites
    # the single approved background asset ("ember" — static/assets/
    # bg_ember.png) as a fallback so the background swap doesn't just
    # silently disappear.
    #
    # composite_with_bg_ember() returns a raw OpenCV BGR numpy array, not a
    # PIL Image. Convert it back with Image.fromarray(cv2.cvtColor(...))
    # the same way SECTION 1 does above before doing any PIL operations.
    # =========================================================================
    if skip_background_composite:
        print("[bg] Skipping classical composite — background already applied via AI.")
    else:
        try:
            composited = composite_with_bg_ember(result)
            img = Image.fromarray(cv2.cvtColor(composited, cv2.COLOR_BGR2RGB))
        except Exception as e:
            print(f"[bg] Unexpected error during background compositing: {e}")

    # =========================================================================
    # SECTION 2.5: STICKER OVERLAY
    # =========================================================================
    if sticker_overlay and len(sticker_overlay) > 50:
        try:
            overlay_bgr = decode_base64_image(sticker_overlay, keep_alpha=True)
            if overlay_bgr is not None and overlay_bgr.shape[2] == 4:
                overlay_pil = Image.fromarray(cv2.cvtColor(overlay_bgr, cv2.COLOR_BGRA2RGBA))
                overlay_resized = overlay_pil.resize((W, H), Image.LANCZOS)
                r, g, b, a = overlay_resized.split()
                img.paste(overlay_resized, (0, 0), mask=a)
                print("[bg] Composited sticker overlay successfully")
        except Exception as e:
            print(f"[bg] Error applying sticker overlay: {e}")

    # =========================================================================
    # SECTION 3: QUOTE OVERLAID ON THE PHOTO (bottom of image area)
    # =========================================================================
    draw_img = ImageDraw.Draw(img)

    try:
        quote_overlay_font = ImageFont.truetype(
            os.path.join(BASE_DIR, "static", "fonts", "Inter-Medium.ttf"), int(W * 0.042)
        )
    except Exception:
        quote_overlay_font = ImageFont.load_default()

    def get_font_height(font):
        bbox = font.getbbox("Ay")
        return bbox[3] - bbox[1]

    if quote:
        margin_q = int(W * 0.06)
        max_q_w = W - 2 * margin_q
        # Word-wrap
        words = quote.split()
        lines, cur = [], []
        for word in words:
            test = " ".join(cur + [word])
            bb = draw_img.textbbox((0, 0), test, font=quote_overlay_font)
            if bb[2] - bb[0] <= max_q_w:
                cur.append(word)
            else:
                if cur:
                    lines.append(" ".join(cur))
                cur = [word]
        if cur:
            lines.append(" ".join(cur))

        line_h = get_font_height(quote_overlay_font) + 4
        block_h = len(lines) * line_h + int(W * 0.04)  # padding top+bottom
        block_w = W
        block_y = H - block_h - int(H * 0.04)

        # Semi-transparent dark pill behind the quote
        overlay_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        overlay_draw = ImageDraw.Draw(overlay_layer)
        overlay_draw.rounded_rectangle(
            [margin_q - 12, block_y, W - margin_q + 12, block_y + block_h],
            radius=16,
            fill=(0, 0, 0, 155),
        )
        img = img.convert("RGBA")
        img = Image.alpha_composite(img, overlay_layer)
        img = img.convert("RGB")
        draw_img = ImageDraw.Draw(img)

        text_y = block_y + int(W * 0.02)
        for i, line in enumerate(lines):
            text_to_draw = f'"{line}"' if i == 0 else line
            bb = draw_img.textbbox((0, 0), text_to_draw, font=quote_overlay_font)
            tw = bb[2] - bb[0]
            draw_img.text(
                ((W - tw) / 2, text_y + i * line_h),
                text_to_draw,
                fill="white",
                font=quote_overlay_font,
            )

    # =========================================================================
    # SECTION 4: (frame removed per request — the photo is used as-is, at
    # its natural 3:4 portrait crop, with no charcoal template overlay and
    # no re-crop to the template's near-square aspect ratio)
    # =========================================================================
    final = img.convert("RGB")
    draw = ImageDraw.Draw(final)

    # =========================================================================
    # SECTION 5: SCORE BADGE (top-right, nudged below the swirl icon)
    # =========================================================================
    badge_r = int(W * 0.13)
    bx = W - badge_r - int(W * 0.05)
    by = int(W * 0.16)
    draw.ellipse(
        [bx, by, bx + badge_r, by + badge_r],
        fill="white",
        outline="#E30000",
        width=6,
    )
    try:
        score_font = ImageFont.truetype(os.path.join(BASE_DIR, "static", "fonts", "Inter-Bold.ttf"), int(badge_r * 0.33))
        score_label_font = ImageFont.truetype(os.path.join(BASE_DIR, "static", "fonts", "Inter-Regular.ttf"), int(badge_r * 0.18))
    except Exception:
        score_font = score_label_font = ImageFont.load_default()

    lbl_bb = draw.textbbox((0, 0), "SCORE", font=score_label_font)
    lbl_w = lbl_bb[2] - lbl_bb[0]
    draw.text(
        (bx + (badge_r - lbl_w) / 2, by + badge_r * 0.20),
        "SCORE", fill="#E30000", font=score_label_font,
    )
    pct_text = f"{smile_score}%"
    pct_bb = draw.textbbox((0, 0), pct_text, font=score_font)
    pct_w = pct_bb[2] - pct_bb[0]
    draw.text(
        (bx + (badge_r - pct_w) / 2, by + badge_r * 0.43),
        pct_text, fill="#E30000", font=score_font,
    )

    return final


# ─── Pydantic request models ─────────────────────────────────────────────────


class AnalyzeFrameRequest(BaseModel):
    image: str = ""


class CapturePhotoRequest(BaseModel):
    image: str = ""
    filter: str = "none"
    background: str = "smiles"
    # Skin-enhancement preset. "none" disables it entirely.
    # Other values: smooth (default / gentle), warm, glow, cool, melanin, glass
    skin_filter: str = "smooth"
    # Optional: if provided, the quote on the final photo is personalized
    # with this name. Collected from the user only at share time, not upfront.
    user_name: str = ""
    sticker_overlay: str = ""
    # True when /ai-filter already composited the background photoreal-
    # istically via the multi-image xAI call (see _AI_PROMPT). When true,
    # generate_colgate_output's classical segmentation+alpha-blend pass
    # (composite_with_bg_ember) is skipped entirely — running it on top of
    # an already-AI-composited image would just re-introduce the exact
    # hard-edge/fringe artifact the AI pass exists to avoid. When false
    # (AI enhancement was skipped or failed), the classical composite still
    # runs as a fallback so the background swap doesn't just silently
    # disappear.
    ai_background_applied: bool = False


class ShareLeadRequest(BaseModel):
    """
    Lead-capture payload collected at share time.

    The assumption is that a user is happy enough with their photo to want
    to share it, and will exchange their contact details to do so. All fields
    are sanitized server-side; consent is explicit and required.
    """
    name: str = ""
    phone: str = ""
    email: str = ""            # optional
    consent: bool = False      # must be True for the lead to be stored
    photo_id: str = ""         # ties the lead to a specific capture
    smile_score: int = 0


class AdminLoginRequest(BaseModel):
    username: str = ""
    password: str = ""


# Lead store — simple append-only JSONL. One line per captured lead.
# TODO(Subash): before any real Tolaram rollout, wire this to a governed
# store — HubSpot, Salesforce, or at minimum a Google Sheet via webhook.
# Collecting PII from Nigerian consumers has NDPR / LFDPA implications;
# a flat file on the host isn't compliant for production.
LEADS_FILE = os.path.join(os.path.dirname(__file__), "leads.jsonl")


# ─── Analytics helpers ─────────────────────────────────────────────────────

def _get_analytics_connection(db_path=None):
    target_path = db_path or ANALYTICS_DB_PATH
    conn = sqlite3.connect(target_path)
    conn.row_factory = sqlite3.Row
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS analytics_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            photo_id TEXT UNIQUE NOT NULL,
            smile_score INTEGER NOT NULL,
            quote TEXT,
            filter TEXT,
            background TEXT,
            skin_filter TEXT,
            user_name TEXT,
            user_id TEXT,
            photo_path TEXT,
            created_at TEXT NOT NULL
        )
        """
    )
    conn.commit()
    return conn


def record_capture_event(payload, db_path=None):
    conn = _get_analytics_connection(db_path)
    try:
        cursor = conn.execute(
            """
            INSERT INTO analytics_events (
                photo_id, smile_score, quote, filter, background,
                skin_filter, user_name, user_id, photo_path, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.get("photo_id", ""),
                int(payload.get("smile_score", 0)),
                payload.get("quote", ""),
                payload.get("filter", "none"),
                payload.get("background", "none"),
                payload.get("skin_filter", "none"),
                payload.get("user_name", ""),
                payload.get("user_id", ""),
                payload.get("photo_path", ""),
                payload.get("created_at") or datetime.now().isoformat(),
            ),
        )
        conn.commit()
        event_id = cursor.lastrowid
        row = conn.execute("SELECT * FROM analytics_events WHERE id = ?", (event_id,)).fetchone()
        return dict(row) if row else {}
    finally:
        conn.close()


def get_analytics_summary(db_path=None):
    conn = _get_analytics_connection(db_path)
    try:
        rows = conn.execute(
            """
            SELECT photo_id, smile_score, quote, filter, background, skin_filter,
                   user_name, user_id, photo_path, created_at
            FROM analytics_events
            ORDER BY created_at DESC, id DESC
            LIMIT 10
            """
        ).fetchall()
        all_rows = conn.execute("SELECT smile_score FROM analytics_events").fetchall()
    finally:
        conn.close()

    scores = [int(row["smile_score"]) for row in all_rows]
    count = len(scores)
    average = round(sum(scores) / count, 2) if count else 0.0
    highest = max(scores) if scores else 0
    return {
        "total_captures": count,
        "average_smile_score": average,
        "highest_smile_score": highest,
        "latest": [dict(row) for row in rows],
    }


# ─── Routes ──────────────────────────────────────────────────────────────────


@app.get("/")
def index(request: Request):
    return FileResponse("dist/index.html")


@app.get("/api")
def index_api(request: Request):
    if "user_id" not in request.session:
        request.session["user_id"] = str(uuid.uuid4())
        request.session["attempts"] = 0
        request.session["highest_score"] = 0

    logo_path = os.path.join(BASE_DIR, "static", "assets", "colgate_logo.png")
    tooth_icon_path = os.path.join(BASE_DIR, "static", "assets", "tooth_graphic.png")

    return {
        "logo_path": logo_path,
        "tooth_path": tooth_icon_path,
        "session": dict(request.session),
    }


@app.post("/analyze-frame")
def analyze_frame(request: Request, body: AnalyzeFrameRequest):
    try:
        image = decode_base64_image(body.image)
        if image is None:
            raise HTTPException(status_code=400, detail="No image")
        h, w = image.shape[:2]

        rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
        with _face_mesh_lock:
            results = _face_mesh_analyzer.process(rgb)

        # DEBUG — remove once smile meter is confirmed working
        num_faces = len(results.multi_face_landmarks) if results and results.multi_face_landmarks else 0
        print(f"[analyze] image={w}x{h}  faces_detected={num_faces}  ", end="")

        quality_checks = {
            "face_detected": False,
            "all_passed": False,
            "centered": True,
            "head_straight": True,
        }
        smile_score = 0

        if results and results.multi_face_landmarks:
            lm = results.multi_face_landmarks[0].landmark
            landmarks = {idx: (p.x, p.y) for idx, p in enumerate(lm)}
            quality_checks["face_detected"] = True

            if (
                LEFT_MOUTH in landmarks
                and RIGHT_MOUTH in landmarks
                and UPPER_LIP in landmarks
                and LOWER_LIP in landmarks
            ):
                smile_score = compute_smile_score(landmarks, w, h)

            print(f"smile_score={smile_score}")
            # Gate only on: face visible + smile score
            quality_checks["all_passed"] = (
                quality_checks["face_detected"]
                and smile_score >= SMILE_THRESHOLD
            )

        request.session["attempts"] = request.session.get("attempts", 0) + 1
        request.session["highest_score"] = max(
            request.session.get("highest_score", 0), int(smile_score)
        )

        if not quality_checks["face_detected"]:
            print("no_face")
            message = "Position your face in the frame 🙂"
        elif smile_score < SMILE_THRESHOLD:
            message = "Smile wider! Show those teeth 😁"
        else:
            message = "Beautiful smile! Ready to capture ✨"

        return {
            "smile_score": int(smile_score),
            "quality_checks": quality_checks,
            "message": message,
            "can_capture": quality_checks.get("all_passed", False),
        }
    except HTTPException:
        raise
    except Exception as e:
        print(f"Error in analyze_frame: {e}")
        import traceback

        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/capture-photo")
async def capture_photo(request: Request, body: CapturePhotoRequest):
    try:
        filter_type = body.filter
        selected_bg = body.background
        skin_filter = body.skin_filter
        user_name = body.user_name

        image = decode_base64_image(body.image)
        if image is None:
            raise HTTPException(status_code=400, detail="No image")

        rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
        with _face_mesh_lock:
            results = _face_mesh_analyzer.process(rgb)

        smile_score = 0

        if results and results.multi_face_landmarks:
            lm = results.multi_face_landmarks[0].landmark
            landmarks = {idx: (p.x, p.y) for idx, p in enumerate(lm)}
            if LEFT_MOUTH in landmarks:
                smile_score = compute_smile_score(
                    landmarks, image.shape[1], image.shape[0]
                )

        print(f"Smile score: {smile_score}")
        print(f"Generating personalized quote...")

        # Generate quote — personalized if the user gave a name, anonymous otherwise
        if user_name and _sanitize_name(user_name):
            quote = get_personalized_quote(smile_score, user_name)
        else:
            quote = get_fallback_quote(smile_score)
        print(f"Generated quote: {quote}")

        # Generate final output with filter, background, and quote
        final_img = generate_colgate_output(
            image,
            smile_score,
            filter_type=filter_type,
            background=selected_bg,
            quote=quote,
            skin_filter=skin_filter,
            sticker_overlay=body.sticker_overlay,
            skip_background_composite=body.ai_background_applied,
        )

        # Save to file
        photo_id = str(uuid.uuid4())
        filename = f"colgate_{photo_id}.jpg"
        filepath = os.path.join(UPLOAD_FOLDER, filename)
        final_img.save(filepath, "JPEG", quality=95)

        # Store metadata in session
        request.session["last_photo"] = {
            "id": photo_id,
            "smile_score": int(smile_score),
            "timestamp": datetime.now().isoformat(),
            "filter": filter_type,
            "background": selected_bg,
            "skin_filter": skin_filter,
            "user_name": _sanitize_name(user_name),
            "quote": quote,
        }

        record_capture_event(
            {
                "photo_id": photo_id,
                "smile_score": int(smile_score),
                "quote": quote,
                "filter": filter_type,
                "background": selected_bg,
                "skin_filter": skin_filter,
                "user_name": _sanitize_name(user_name),
                "user_id": request.session.get("user_id", ""),
                "photo_path": filepath,
                "created_at": datetime.now().isoformat(),
            }
        )

        request.session["attempts"] = request.session.get("attempts", 0) + 1
        request.session["highest_score"] = max(
            request.session.get("highest_score", 0), int(smile_score)
        )

        print(f"Photo saved: {filename}")

        return {
            "success": True,
            "photo_id": photo_id,
            "smile_score": int(smile_score),
            "filter": filter_type,
            "background": selected_bg,
            "skin_filter": skin_filter,
            "user_name": _sanitize_name(user_name),
            "quote": quote,
            "message": "Photo captured successfully!",
        }

    except HTTPException:
        raise
    except Exception as e:
        print(f"Error in capture_photo: {e}")
        import traceback

        traceback.print_exc()
        with open(os.path.join(BASE_DIR, "debug_error.log"), "w") as f:
            f.write(f"Error in capture_photo: {e}\n")
            traceback.print_exc(file=f)
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/share-lead")
async def share_lead(request: Request, body: ShareLeadRequest):
    """
    Record a marketing lead captured at share time.

    The frontend calls this after the user confirms they want to share
    a photo AND has provided name + phone (and optionally email) with
    explicit consent. On success, returns the photo_id so the frontend
    can then trigger download / Web Share with a personalized re-capture.

    Validation:
      - consent must be True
      - name + phone must be non-empty after sanitization
      - email is optional; if provided it must look valid

    Storage is append-only JSONL at backend/leads.jsonl. See the
    TODO(Subash) note at the top of the file — this is a placeholder,
    not a production-grade lead store.
    """
    if not body.consent:
        raise HTTPException(status_code=400, detail="Consent is required to share")

    name = _sanitize_name(body.name)
    phone = _sanitize_phone(body.phone)
    email = _sanitize_email(body.email) if body.email else ""

    if not name:
        raise HTTPException(status_code=400, detail="Please enter your name")
    if not phone:
        raise HTTPException(status_code=400, detail="Please enter a valid phone number")
    if body.email and not email:
        raise HTTPException(status_code=400, detail="Please enter a valid email or leave it blank")

    lead = {
        "ts": datetime.now().isoformat(),
        "name": name,
        "phone": phone,
        "email": email,
        "photo_id": body.photo_id,
        "smile_score": int(body.smile_score),
        "session_user_id": request.session.get("user_id", ""),
    }

    try:
        with open(LEADS_FILE, "a", encoding="utf-8") as fh:
            fh.write(json.dumps(lead, ensure_ascii=False) + "\n")
        print(f"[lead] Captured: {name} / {phone[:4]}…{phone[-3:] if len(phone) > 7 else ''}")
    except Exception as e:
        # Don't block the user's share if storage fails — log loudly and
        # continue. The brand team can cross-reference from uvicorn logs.
        print(f"[lead] WARNING: failed to append lead to {LEADS_FILE}: {e}")

    # Stash on session so the UI can short-circuit the form on repeat shares
    request.session["lead"] = {"name": name, "phone": phone, "email": email}

    return {
        "success": True,
        "name": name,
        "message": f"Thanks {name.split()[0]}! Preparing your shareable photo...",
    }


@app.get("/download/{photo_id}")
def download_photo(photo_id: str):
    """Download endpoint for captured photos"""
    filename = f"colgate_{photo_id}.jpg"
    filepath = os.path.join(UPLOAD_FOLDER, filename)

    if not os.path.exists(filepath):
        raise HTTPException(status_code=404, detail="Photo not found")

    return FileResponse(
        filepath,
        media_type="image/jpeg",
        filename=filename,
    )


@app.get("/skin-filters")
def get_skin_filters():
    """
    Return available skin-enhancement presets.

    Response shape: { "available": bool, "filters": { id: { "label": str } } }
    If BiSeNet isn't installed or weights are missing, `available` is False
    and `filters` is empty — frontends should hide the skin-filter UI.
    """
    if not _SKIN_ENHANCE_AVAILABLE:
        return {"available": False, "filters": {}}
    return {
        "available": skin_enhance.is_available(),
        "filters": skin_enhance.list_filters(),
        "default": skin_enhance.DEFAULT_FILTER_ID,
    }


@app.post("/admin/login")
def admin_login(request: Request, body: AdminLoginRequest):
    """
    Verify admin dashboard credentials server-side (username + password)
    rather than checking a password hardcoded in the JS bundle. Uses
    `secrets.compare_digest` for a timing-safe comparison.
    """
    username_ok = secrets.compare_digest(body.username or "", ADMIN_USERNAME)
    password_ok = secrets.compare_digest(body.password or "", ADMIN_PASSWORD)
    if not (username_ok and password_ok):
        raise HTTPException(status_code=401, detail="Invalid username or password")
    request.session["is_admin"] = True
    return {"success": True}


@app.get("/stats")
def get_stats(request: Request):
    """Get user statistics and recent capture analytics."""
    analytics = get_analytics_summary()
    return {
        "attempts": request.session.get("attempts", 0),
        "highest_score": request.session.get("highest_score", 0),
        "user_id": request.session.get("user_id", "unknown"),
        "analytics": analytics,
        "last_photo": request.session.get("last_photo"),
    }


@app.get("/last-photo")
def get_last_photo(request: Request):
    """Get metadata about the last captured photo"""
    last_photo = request.session.get("last_photo")

    if not last_photo:
        raise HTTPException(status_code=404, detail="No photos captured yet")

    return last_photo


# ─── Cleanup ─────────────────────────────────────────────────────────────────


def cleanup_old_photos():
    """Remove photos older than MAX_PHOTO_AGE_HOURS"""
    try:
        if not os.path.exists(UPLOAD_FOLDER):
            return

        cutoff_time = datetime.now() - timedelta(hours=MAX_PHOTO_AGE_HOURS)
        deleted_count = 0

        for filename in os.listdir(UPLOAD_FOLDER):
            filepath = os.path.join(UPLOAD_FOLDER, filename)

            if os.path.isfile(filepath):
                file_time = datetime.fromtimestamp(os.path.getmtime(filepath))

                if file_time < cutoff_time:
                    try:
                        os.remove(filepath)
                        deleted_count += 1
                        print(f"Deleted old photo: {filename}")
                    except Exception as e:
                        print(f"Error deleting {filename}: {e}")

        if deleted_count > 0:
            print(f"Cleanup: Removed {deleted_count} old photo(s)")

    except Exception as e:
        print(f"Error during cleanup: {e}")


# Run cleanup on startup
cleanup_old_photos()


if __name__ == "__main__":
    import uvicorn

    print("\n" + "=" * 60)
    print("COLGATE AI SMILE METER")
    print("=" * 60)
    print(f"Upload folder: {UPLOAD_FOLDER}")
    print(f"Smile threshold: {SMILE_THRESHOLD}%")
    print(f"Photo retention: {MAX_PHOTO_AGE_HOURS} hours")
    print("=" * 60)
    print("Starting FastAPI server...")
    print("=" * 60 + "\n")

    # NOTE: this file can be run two ways — `python app.py` (uses this
    # block) or `python main.py` (uses main.py's own uvicorn.run call).
    # Both must bind to 0.0.0.0, not 127.0.0.1 — the CORS config above
    # explicitly allows any private LAN IP so the app can be opened from a
    # phone on the same wifi, but that's meaningless if the server itself
    # only accepts connections from the exact same machine. Keep these two
    # in sync if either changes.
    uvicorn.run("app:app", host="0.0.0.0", port=2626, reload=True)


# ─── Colgate toothpaste detection gate (Gemini) ─────────────────────────────
# Runs BEFORE the expensive xAI /ai-filter call. If no Colgate toothpaste is
# visible in the shot, the frontend never calls /ai-filter or /capture-photo
# at all — no point spending that API budget on a photo that's getting
# rejected anyway.
#
# Adapted from a reference-based detection script the user provided. Two
# things were fixed from that original script:
#   1. The API calls (`client.interactions.create`, dict-shaped `input_parts`
#      with "type": "image"/"uri" keys) don't match the real google-genai
#      SDK — that shape doesn't exist in the actual library. The real SDK
#      call is `client.models.generate_content(model=..., contents=[...])`,
#      with `response_schema` taking a Pydantic model directly. Fixed below.
#   2. Reference-image comparison is optional here, not required. This app
#      needs a much simpler decision than the original script (which
#      returned every match plus per-item bounding boxes for auditing) — it
#      just needs one yes/no gate. If reference images ARE present on disk
#      (see COLGATE_REFERENCES below), they're used to make the match
#      stricter/more accurate. If they're missing, detection still works,
#      just from the strict text/logo rules alone.
import base64 as _base64_colgate
from typing import List as _List

try:
    from google import genai as _genai
    from google.genai import types as _genai_types
    _GENAI_AVAILABLE = True
except ImportError:
    _GENAI_AVAILABLE = False
    print(
        "[app] WARNING: google-genai is not installed — /detect-colgate will "
        "return 503 for every request until `pip install google-genai` is run.",
        flush=True,
    )

_GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "")
if not _GEMINI_API_KEY:
    print(
        "[app] WARNING: GEMINI_API_KEY is not set — /detect-colgate will "
        "return 503 for every request until this is configured.",
        flush=True,
    )

# ---- Reference bank: add new variants here as you get them ----
# Drop the actual image files in backend/colgate_references/. Entries whose
# file doesn't exist on disk are skipped automatically (with a warning) —
# they will NOT crash startup, detection just runs in logo-only mode.
COLGATE_REFERENCES_DIR = os.path.join(BASE_DIR, "colgate_references")
COLGATE_REFERENCES = [
    {
        "path": os.path.join(COLGATE_REFERENCES_DIR, "Colgate_Charcoal_120g.png"),
        "label": "Colgate Charcoal 120g (Gentle Clean, Mint Flavor)",
    },
    {
        "path": os.path.join(COLGATE_REFERENCES_DIR, "MCP_24hr_Pack_copy_1.png"),
        "label": "Colgate Maximum Cavity Protection (24h Protection, Fluoride + Calcium)",
    },
    # {
    #     "path": os.path.join(COLGATE_REFERENCES_DIR, "another_variant.png"),
    #     "label": "Colgate <New Variant Name>",
    # },
]
_available_references = [r for r in COLGATE_REFERENCES if os.path.exists(r["path"])]
if not _available_references:
    print(
        f"[app] NOTE: no Colgate reference images found in {COLGATE_REFERENCES_DIR} — "
        "/detect-colgate will run in logo-only mode (no side-by-side variant "
        "matching). Add the reference PNGs there to enable stricter matching.",
        flush=True,
    )


class _ColgateMatch(BaseModel):
    is_colgate: bool = Field(description="True ONLY if the Colgate brand name/logo is clearly legible on the packaging")
    matched_reference_label: str = Field(
        description="The exact label of the reference variant this matches, 'unknown Colgate variant' "
                    "if it's clearly Colgate but doesn't match any given reference, or 'not Colgate' if rejected"
    )
    is_exact_match: bool = Field(description="True only if it matches a specific reference variant's packaging design")
    confidence: str = Field(description="high, medium, or low")
    rejection_reason: str = Field(
        default="",
        description="If is_colgate is false, explain why it was rejected (e.g. 'no visible brand text', "
                    "'different logo/brand', 'too blurry to confirm'). Empty string if accepted."
    )


class ColgateDetectionResult(BaseModel):
    matches: _List[_ColgateMatch] = Field(default_factory=list)
    summary: str = Field(description="One-sentence summary of what was found in the image")


def _build_colgate_prompt(reference_labels: _List[str]) -> str:
    if reference_labels:
        labels_list = "\n".join(f"- {label}" for label in reference_labels)
        reference_block = (
            f"\nYou are also given REFERENCE images of known Colgate toothpaste packaging "
            f"variants, before the target image, for comparison:\n{labels_list}\n"
        )
    else:
        reference_block = ""

    return f"""
You are a strict product-authentication inspector. Look at the image and determine whether a
Colgate-branded toothpaste tube or box is visible.
{reference_block}
STRICT DETECTION RULES — follow these exactly, do not guess or assume:

1. ONLY report an item as Colgate (is_colgate: true) if the word "Colgate" or the distinctive
   Colgate wordmark/logo is CLEARLY legible on the packaging in the image. Brand color scheme,
   box shape, or "looks similar" is NOT sufficient evidence on its own.

2. If the packaging is blurry, partially hidden, too small, or at an angle where the logo/text
   cannot be confidently read, DO NOT classify it as Colgate. Instead set is_colgate: false,
   matched_reference_label: "not Colgate", and explain why in rejection_reason
   (e.g. "logo not legible due to angle/blur/occlusion").

3. If the item is a toothpaste (or toothpaste-like packaging) but the visible branding belongs
   to a DIFFERENT company (e.g. Sensodyne, Crest, Aquafresh, Close-Up, Pepsodent, generic/private
   label), you MUST reject it: is_colgate: false, matched_reference_label: "not Colgate",
   rejection_reason: "different brand: <brand name if identifiable>".

4. Do not hallucinate a match. When in doubt, REJECT rather than accept. False positives are
   worse than false negatives here — it is better to miss an ambiguous case than to wrongly
   confirm a non-Colgate product as Colgate.

5. For every item where is_colgate is true{", and reference images were provided," if reference_labels else ""}
   determine the variant:
   a. Compare it against the reference images on box color, product name text, tagline, and
      graphics.
   b. If it clearly matches one of the given references, set matched_reference_label to that
      EXACT label text and is_exact_match: true.
   c. If it is clearly Colgate but does not match any reference provided, set
      matched_reference_label to "unknown Colgate variant" and is_exact_match: false — do NOT
      force it into one of the given reference labels if it doesn't genuinely match.
   {"(No reference images were provided — set matched_reference_label to 'unknown Colgate variant' whenever is_colgate is true.)" if not reference_labels else ""}

6. A person HOLDING the toothpaste, or the toothpaste sitting in frame near them, both count —
   it does not need to be the main subject of the photo.

7. Only report items that are toothpaste packaging or toothpaste-adjacent products. Ignore
   unrelated objects entirely — do not create matches for them at all, accepted or rejected.

Return every toothpaste-like item you find, whether accepted or rejected, so the reasoning is
auditable. If nothing toothpaste-like is visible at all, return an empty matches list.
"""


def _detect_colgate_sync(image_bytes: bytes, mime_type: str = "image/jpeg") -> ColgateDetectionResult:
    client = _genai.Client(api_key=_GEMINI_API_KEY)
    prompt = _build_colgate_prompt([r["label"] for r in _available_references])

    contents = []
    for ref in _available_references:
        with open(ref["path"], "rb") as f:
            ref_bytes = f.read()
        ref_mime = "image/png" if ref["path"].lower().endswith(".png") else "image/jpeg"
        contents.append(f"Reference variant: {ref['label']}")
        contents.append(_genai_types.Part.from_bytes(data=ref_bytes, mime_type=ref_mime))

    contents.append("TARGET IMAGE (make the detection decision on this one):")
    contents.append(_genai_types.Part.from_bytes(data=image_bytes, mime_type=mime_type))
    contents.append(prompt)

    response = client.models.generate_content(
        model="gemini-3.6-flash",
        contents=contents,
        config=_genai_types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=ColgateDetectionResult,
        ),
    )
    return ColgateDetectionResult.model_validate_json(response.text)


class DetectColgateRequest(BaseModel):
    image: str = ""


@app.post("/detect-colgate")
async def detect_colgate(body: DetectColgateRequest):
    """
    Gate endpoint: does this photo have a visible Colgate toothpaste?
    Called by the frontend BEFORE /ai-filter, so the expensive AI
    enhancement never runs on a rejected shot.
    """
    _t0 = datetime.now()

    if not _GENAI_AVAILABLE:
        raise HTTPException(status_code=503, detail="Colgate detection unavailable — google-genai is not installed on server.")
    if not _GEMINI_API_KEY:
        raise HTTPException(status_code=503, detail="Colgate detection unavailable — API key not configured on server.")

    image_data = body.image
    if not image_data:
        raise HTTPException(status_code=400, detail="No image provided.")

    try:
        if "," in image_data and image_data.strip().startswith("data:"):
            header, b64_payload = image_data.split(",", 1)
            mime_type = "image/png" if "image/png" in header else "image/jpeg"
        else:
            b64_payload = image_data
            mime_type = "image/jpeg"
        image_bytes = _base64_colgate.b64decode(b64_payload)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not decode image: {exc}")

    try:
        result = await asyncio.to_thread(_detect_colgate_sync, image_bytes, mime_type)
    except Exception as exc:
        elapsed = (datetime.now() - _t0).total_seconds()
        print(f"[detect-colgate] Gemini call failed after {elapsed:.1f}s: {exc}", flush=True)
        raise HTTPException(status_code=502, detail=f"Detection service error: {exc}")

    detected = any(m.is_colgate for m in result.matches)
    best = next((m for m in result.matches if m.is_colgate), None)

    elapsed = (datetime.now() - _t0).total_seconds()
    print(
        f"[detect-colgate] detected={detected} "
        f"variant={best.matched_reference_label if best else None} "
        f"after {elapsed:.1f}s — {result.summary}",
        flush=True,
    )

    return {
        "detected": detected,
        "variant": best.matched_reference_label if best else None,
        "is_exact_match": best.is_exact_match if best else False,
        "confidence": best.confidence if best else None,
        "summary": result.summary,
        "matches": [m.model_dump() for m in result.matches],
    }


# ─── AI face enhancement proxy ───────────────────────────────────────────────
# Backend proxy keeps the external API key out of the browser bundle entirely.
# Frontend calls /ai-filter; this handler forwards to the image editing API.

import httpx as _httpx
from pydantic import BaseModel as _BM2

try:
    from dotenv import load_dotenv as _lde2
    _lde2()
except Exception:
    pass

_AI_API_KEY = os.environ.get("XAI_API_KEY", "")

# Fail loudly at startup, not silently on the first request. Missing this
# key was one of the two real causes of "AI enhancement isn't doing anything".
if not _AI_API_KEY:
    print(
        "[app] WARNING: XAI_API_KEY is not set — /ai-filter will return "
        "503 for every request until this is configured.",
        flush=True,
    )

# ONE prompt, always applied automatically — no selection, no button, no
# variants.
# NOTE (2nd revision): the previous version hedged so heavily with
# "mild"/"gentle"/"subtle" repeated multiple times that the model
# appears to have taken it as license to barely change anything at all —
# a real capture came back with no visible smoothing or whitening
# whatsoever. This version keeps the RESULT tasteful (not a dramatic
# transformation) but makes the INSTRUCTION assertive and unambiguous —
# "clearly visible," "noticeably," "obvious" — so there's no room for the
# model to interpret it as "do almost nothing."
#
# NOTE (3rd revision, REVERTED): briefly folded background replacement
# into this call via a multi-image edit (person photo + bg_ember.png as a
# scene reference). Reverted — a generative model given a reference image
# doesn't reproduce it, it reimagines a new scene "inspired by" it every
# single call, so the background came out different each time. That's a
# hard property of generative image models, not a prompt-wording problem,
# and it directly conflicts with wanting the exact same background image
# every time. Background replacement is back to being handled ONLY by the
# classical composite in generate_colgate_output (composite_with_bg_ember),
# which literally pastes the same file every time — perfectly consistent,
# at the cost of the mask-edge quality ceiling described in
# create_person_mask's docstring (mitigated there via erosion+feathering,
# not eliminated).
_AI_PROMPT = (
    "Apply a Snapchat/Instagram-style beauty filter to this EXACT "
    "portrait — same person, same identity, same facial structure, same "
    "pose, same expression, same camera framing/crop, same background. Do "
    "not regenerate the scene or change who this is. "
    "SKIN: apply a CLEARLY VISIBLE beauty-filter smoothing effect — "
    "noticeably softer and more even than the original photo, blur out "
    "visible skin texture, blemishes, and shine spots, add a soft "
    "all-over glow, gently brighten the face. This should look like a "
    "typical Snapchat/Instagram beauty filter result — the smoothing "
    "must be obvious when compared side-by-side with the original, not a "
    "barely-there touch-up. Keep it realistic (don't go fully plastic/"
    "airbrushed) but the effect should be unmistakable. "
    "TEETH: whiten NOTICEABLY — the teeth should look clearly, obviously "
    "whiter and cleaner than the original photo, a clear step up in "
    "brightness (short of a dramatic Hollywood-white transformation), no "
    "blue/grey tint. Also add a crisp, clearly visible sparkle/glint "
    "highlight on the front teeth, like a camera-flash catch-light. "
    "Enhancement only, not a new image."
)


class AiFilterRequest(_BM2):
    image: str = ""
    filter_type: str = ""  # accepted but ignored — see _AI_PROMPT above
    sticker_overlay: str = ""


@app.post("/ai-filter")
async def ai_filter(body: AiFilterRequest):
    """
    Proxy for AI face/skin enhancement only. Background replacement is
    handled separately and exclusively by the classical composite in
    generate_colgate_output — see the NOTE above _AI_PROMPT for why.
    Returns the enhanced image as a base64 JPEG data URI.
    """
    _t0 = datetime.now()
    print(
        f"[ai-filter] REQUEST RECEIVED at {_t0.isoformat()} "
        f"(image payload ~{len(body.image)} chars, filter={body.filter_type})",
        flush=True,
    )

    if not _AI_API_KEY:
        print("[ai-filter] REJECTED — no XAI_API_KEY configured", flush=True)
        raise HTTPException(
            status_code=503,
            detail="AI enhancement unavailable — API key not configured on server.",
        )

    image_data = body.image
    if not image_data.startswith("data:"):
        image_data = f"data:image/jpeg;base64,{image_data}"

    request_payload = {
        "model": "grok-imagine-image-quality",
        "prompt": _AI_PROMPT,
        "image": {"url": image_data, "type": "image_url"},
        # THE FIX: without this, xAI defaults to returning a temporary
        # hosted `url` instead of inline image bytes, which forced a
        # fragile second network hop to fetch it.
        "response_format": "b64_json",
    }

    try:
        print("[ai-filter] Calling https://api.x.ai/v1/images/edits ...", flush=True)
        try:
            async with _httpx.AsyncClient(timeout=120) as client:
                response = await client.post(
                    "https://api.x.ai/v1/images/edits",
                    headers={
                        "Authorization": f"Bearer {_AI_API_KEY}",
                        "Content-Type": "application/json",
                    },
                    json=request_payload,
                )
        except _httpx.RequestError as net_exc:
            # This is the server itself failing to reach api.x.ai — e.g. no
            # outbound internet route, DNS failure, or a corporate proxy
            # blocking egress. Distinct from the browser's own "Network
            # Error" — if you see THIS in the terminal, the request DID
            # reach your backend; the backend just couldn't reach xAI.
            elapsed = (datetime.now() - _t0).total_seconds()
            print(f"[ai-filter] FAILED to reach api.x.ai after {elapsed:.1f}s: {type(net_exc).__name__}: {net_exc}", flush=True)
            raise HTTPException(status_code=502, detail=f"Could not reach the AI service: {net_exc}")

        elapsed = (datetime.now() - _t0).total_seconds()
        print(f"[ai-filter] xAI responded with status {response.status_code} after {elapsed:.1f}s", flush=True)

        if response.status_code != 200:
            raise HTTPException(status_code=502, detail=f"Enhancement API error {response.status_code}: {response.text}")

        data = response.json()
        items = data.get("data") or [{}]
        first = items[0] if items else {}

        # With response_format=b64_json set above, xAI returns the enhanced
        # image inline — no second network hop needed to fetch a temporary
        # hosted URL. That URL-fetch branch was the extra failure point in
        # the previous version of this file.
        b64 = first.get("b64_json")
        if not b64:
            print(f"[ai-filter] xAI response missing b64_json: {data}", flush=True)
            raise HTTPException(status_code=502, detail="Enhancement API returned no image data.")

        try:
            import base64 as _base64
            img_bytes = _base64.b64decode(b64)
            nparr = np.frombuffer(img_bytes, np.uint8)
            ai_img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
            if ai_img is None:
                raise ValueError("Decoded AI image is None")
        except Exception as exc:
            print(f"[ai-filter] failed to decode AI response: {exc}")
            raise HTTPException(status_code=502, detail="Failed to decode AI-enhanced image.")

        # No local teeth whitening or face beautification here — AI handles it.
        # Re-encode AI image and return it unchanged.
        try:
            is_success, buf = cv2.imencode('.jpg', ai_img, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
            if not is_success:
                raise ValueError("cv2.imencode failed")
            import base64 as _base642

            b64_out = _base642.b64encode(buf.tobytes()).decode('ascii')
            total_elapsed = (datetime.now() - _t0).total_seconds()
            print(f"[ai-filter] SUCCESS — enhanced image returned after {total_elapsed:.1f}s total", flush=True)
            return {"success": True, "image": f"data:image/jpeg;base64,{b64_out}"}
        except Exception as exc:
            print(f"[ai-filter] failed to re-encode image: {exc}")
            raise HTTPException(status_code=500, detail="Failed to encode enhanced image.")

    except HTTPException:
        raise
    except Exception as exc:
        print(f"[ai-filter] Error: {exc}")
        raise HTTPException(status_code=500, detail=str(exc))

# ─── Frontend static assets (merged single-server deployment) ──────────────
# Serves the built React app's JS/CSS/image bundle and any other static
# files (vite.svg, etc). Mounted last so it only catches paths not already
# claimed by an API route above — it never shadows /capture, /ai-filter,
# /analyze, /download/{id}, etc.
app.mount("/", StaticFiles(directory=os.path.join(BASE_DIR, "dist"), html=True), name="frontend")