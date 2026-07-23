"""
Standalone test of xAI's /v1/images/edits endpoint.

Purpose: isolate whether "AI enhancement wasn't applied: Network Error" is
caused by (a) a missing/bad XAI_API_KEY, (b) your machine/network not being
able to reach api.x.ai, or (c) something inside app.py / the FastAPI proxy.
This script talks to xAI directly with no FastAPI, no CORS, no proxy layer
in between — if THIS fails, the problem is your key or your network's
egress to api.x.ai, not your backend code. If THIS succeeds but the app
still fails, the problem is specifically inside app.py's /ai-filter route
or in the frontend's call to it.

Usage:
    pip install httpx python-dotenv
    set XAI_API_KEY (or put it in a .env file next to this script)
    python test.py path/to/some_photo.jpg

If no path is given, it defaults to a bundled test image.
"""

import base64
import os
import sys
import time

import httpx

try:
    from dotenv import load_dotenv
    load_dotenv()
except Exception:
    pass

XAI_API_KEY = os.environ.get("XAI_API_KEY", "")
DEFAULT_IMAGE = "test.jpg"  # replace with any real photo on your machine


def main():
    print("=" * 60)
    print("xAI /v1/images/edits — direct connectivity test")
    print("=" * 60)

    # ── Step 1: key present? ────────────────────────────────────────────
    if not XAI_API_KEY:
        print("[FAIL] XAI_API_KEY is not set in your environment.")
        print("       Set it with:  set XAI_API_KEY=your-key-here   (Windows)")
        print("       or:           export XAI_API_KEY=your-key-here (Mac/Linux)")
        print("       or put it in a .env file next to this script.")
        sys.exit(1)
    print(f"[OK]   XAI_API_KEY found (starts with {XAI_API_KEY[:6]}..., "
          f"length {len(XAI_API_KEY)})")

    # ── Step 2: image file present? ─────────────────────────────────────
    image_path = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_IMAGE
    if not os.path.exists(image_path):
        print(f"[FAIL] Image file not found: {image_path}")
        print("       Run:  python test.py path\\to\\your\\photo.jpg")
        sys.exit(1)

    with open(image_path, "rb") as f:
        raw = f.read()
    b64_in = base64.b64encode(raw).decode("utf-8")
    ext = os.path.splitext(image_path)[1].lstrip(".").lower() or "jpeg"
    mime = "png" if ext == "png" else "jpeg"
    image_data_uri = f"data:image/{mime};base64,{b64_in}"
    print(f"[OK]   Loaded {image_path} ({len(raw)/1024:.1f} KB)")

    # ── Step 3: call xAI directly ───────────────────────────────────────
    payload = {
        "model": "grok-imagine-image-quality",
        "prompt": (
            "Photo-realistic retouch of this exact portrait. Keep the same "
            "person, identity, facial structure, pose, expression, camera "
            "framing/crop, and background completely unchanged. Whiten the "
            "teeth to a bright natural white and add a subtle sparkle "
            "highlight on the front teeth. Enhancement only, not a new image."
        ),
        "image": {"url": image_data_uri, "type": "image_url"},
        "response_format": "b64_json",
    }

    print("\n[..]   Calling https://api.x.ai/v1/images/edits ...")
    t0 = time.time()
    try:
        with httpx.Client(timeout=120) as client:
            response = client.post(
                "https://api.x.ai/v1/images/edits",
                headers={
                    "Authorization": f"Bearer {XAI_API_KEY}",
                    "Content-Type": "application/json",
                },
                json=payload,
            )
    except httpx.RequestError as net_exc:
        elapsed = time.time() - t0
        print(f"[FAIL] Could not reach api.x.ai after {elapsed:.1f}s")
        print(f"       {type(net_exc).__name__}: {net_exc}")
        print("       This means YOUR MACHINE cannot reach api.x.ai at all —")
        print("       check firewall/proxy/VPN settings, or try from a")
        print("       different network. This is NOT an app.py bug.")
        sys.exit(1)

    elapsed = time.time() - t0
    print(f"[OK]   Got HTTP {response.status_code} after {elapsed:.1f}s")

    # ── Step 4: check the response ──────────────────────────────────────
    if response.status_code != 200:
        print(f"[FAIL] xAI returned an error status.")
        print(f"       Body: {response.text[:1000]}")
        if response.status_code == 401:
            print("       401 = your XAI_API_KEY is invalid or revoked.")
        elif response.status_code == 429:
            print("       429 = rate limited or out of credits/quota.")
        sys.exit(1)

    data = response.json()
    items = data.get("data") or [{}]
    b64_out = items[0].get("b64_json") if items else None

    if not b64_out:
        print("[FAIL] xAI responded 200 but with no b64_json field.")
        print(f"       Full response: {data}")
        sys.exit(1)

    # ── Step 5: save the result so you can look at it ───────────────────
    out_bytes = base64.b64decode(b64_out)
    out_path = "test_output.jpg"
    with open(out_path, "wb") as f:
        f.write(out_bytes)

    print(f"[OK]   SUCCESS — enhanced image saved to {out_path} "
          f"({len(out_bytes)/1024:.1f} KB)")
    print("\nConclusion: your API key and network connectivity to xAI are")
    print("fine. If the FastAPI app still shows 'Network Error', the issue")
    print("is inside app.py's /ai-filter route or the frontend's fetch call")
    print("to it — not xAI itself.")


if __name__ == "__main__":
    main()