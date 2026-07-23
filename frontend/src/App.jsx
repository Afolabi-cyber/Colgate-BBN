import { FaceLandmarker, ImageSegmenter, FilesetResolver } from "@mediapipe/tasks-vision";
import { useCallback, useEffect, useRef, useState } from "react";
import CameraSection from "./components/CameraSection";
import LensTray from "./components/LensTray";
import AdminPage from "./components/AdminPage";
import PreviewModal from "./components/PreviewModal";
import ShareModal from "./components/ShareModal";
import ShutterSection from "./components/ShutterSection";
import { API_BASE_URL } from "./utils/axios";
import { analyzeFrame, applyAiFilter, capturePhoto, greet, shareLead } from "./utils/endpoints";
import { eyepatchMascot, garland, helmet, charcoalGlasses, germBlob, cavityTooth } from "./utils/images";

const filterStyles = {
  none: "none",
  glow: "brightness(1.1) contrast(1.05) saturate(1.1)",
  warm: "sepia(0.4) saturate(1.2) hue-rotate(-10deg)",
  vibrant: "saturate(1.6) contrast(1.2)",
  bright: "brightness(1.3) contrast(1.05)",
  natural: "contrast(1.05) saturate(1.05)",
  bw: "grayscale(1)",
  rose: "brightness(1.08) saturate(1.35) hue-rotate(-10deg)",
  mint: "contrast(1.1) saturate(1.25) sepia(0.08)",
  dream: "brightness(1.05) saturate(1.4) contrast(1.08)",
  neon: "saturate(1.8) contrast(1.25) hue-rotate(210deg)",
  vintage: "sepia(0.35) saturate(1.15) contrast(1.02)",
};

async function performSocialShare(platform, photoUrl, quote, photoId) {
  const shareText = `${quote || "Check out my Colgate smile!"} #ColgateSmileMeter`;
  if (platform === "webshare" || !platform) {
    if (navigator.canShare && navigator.share) {
      try {
        const blob = await fetch(photoUrl, { credentials: "include" }).then(r => r.blob());
        const file = new File([blob], `colgate_${photoId}.jpg`, { type: blob.type || "image/jpeg" });
        if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: "My Colgate Smile", text: shareText }); return true; }
        await navigator.share({ url: photoUrl, title: "My Colgate Smile", text: shareText }); return true;
      } catch (_) { }
    }
    return false;
  }
  if (platform === "whatsapp") { window.open(`https://wa.me/?text=${encodeURIComponent(shareText + "\n" + photoUrl)}`, "_blank"); return true; }
  if (platform === "facebook") { window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(photoUrl)}&quote=${encodeURIComponent(shareText)}`, "_blank"); return true; }
  if (platform === "twitter") { window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(photoUrl)}`, "_blank"); return true; }
  return false;
}

function lmPx(lm, i, ct, mirror) {
  const p = lm[i]; return { x: (mirror ? 1 - p.x : p.x) * ct.w + ct.ox, y: p.y * ct.h + ct.oy };
}
function faceRegions(lm, ct, mirror) {
  const p = i => lmPx(lm, i, ct, mirror);
  const e1 = p(468), e2 = p(473);
  const leftEye = e1.x <= e2.x ? e1 : e2, rightEye = e1.x <= e2.x ? e2 : e1;
  const m1 = p(61), m2 = p(291);
  const mouthL = m1.x <= m2.x ? m1 : m2, mouthR = m1.x <= m2.x ? m2 : m1;
  const mouthTop = p(13), mouthBot = p(14), philtrum = p(164), noseBridge = p(6);
  const chin = p(152), foreheadTop = p(10);
  const browL = p(105), browR = p(334);
  const browY = (browL.y + browR.y) / 2;
  const eyeDist = Math.hypot(rightEye.x - leftEye.x, rightEye.y - leftEye.y);
  const mouthW = Math.hypot(mouthR.x - mouthL.x, mouthR.y - mouthL.y);
  const mouthH = Math.max(4, Math.hypot(mouthBot.y - mouthTop.y, mouthBot.x - mouthTop.x));
  const faceH = Math.hypot(chin.x - foreheadTop.x, chin.y - foreheadTop.y);
  const headAngle = Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x);
  const mouthAngle = Math.atan2(mouthR.y - mouthL.y, mouthR.x - mouthL.x);
  return { leftEye, rightEye, mouthL, mouthR, mouthTop, mouthBot, philtrum, noseBridge, chin, foreheadTop, browY, eyeDist, mouthW, mouthH, faceH, headAngle, mouthAngle };
}

// Beauty Baddie — small tooth-mascot sticker placed below the eye to act like an eye patch
// Move the patch in toward the eye and up from the cheekbone to sit under the eye bag area.
function drawBeautyBaddie(ctx, imgs, lm, ct, mirror) {
  const img = imgs.eyepatchMascot; if (!img.complete || !img.naturalWidth) return;
  const { leftEye, eyeDist, headAngle } = faceRegions(lm, ct, mirror);
  const t = performance.now() / 450;
  const bob = Math.sin(t) * eyeDist * 0.02;
  const w = eyeDist * 0.85, h = w * (img.naturalHeight / img.naturalWidth);
  ctx.save();
  ctx.translate(leftEye.x - eyeDist * 0.18, leftEye.y + eyeDist * 0.28 + bob);
  ctx.rotate(headAngle);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  ctx.restore();
  const twinkle = 0.6 + 0.4 * Math.sin(t * 1.6);
  drawStarShape(ctx, leftEye.x + eyeDist * 0.12, leftEye.y + eyeDist * 0.35 + bob * 0.4, eyeDist * 0.08 * twinkle, headAngle);
}

// Garland Slay — floral/ginger garland worn across the forehead/hairline
function drawGarlandSlay(ctx, imgs, lm, ct, mirror) {
  const img = imgs.garland; if (!img.complete || !img.naturalWidth) return;
  const { leftEye, rightEye, browY, foreheadTop, eyeDist, faceH, headAngle } = faceRegions(lm, ct, mirror);
  const gw = faceH * 1.05, gh = gw * (img.naturalHeight / img.naturalWidth);
  const cx = (leftEye.x + rightEye.x) / 2;
  // shift the garland lower on the forehead for a more natural crown placement
  const topY = foreheadTop.y + (browY - foreheadTop.y) * 0.92;
  ctx.save(); ctx.translate(cx, topY - gh * 0.2); ctx.rotate(headAngle);
  ctx.drawImage(img, -gw / 2, -gh / 2, gw, gh); ctx.restore();
}

const GERM_TINTS = { 0: "#ff6fa8", 2: "#e0472f" };
function drawGerm(ctx, imgs, x, y, type, size, rotation, alpha) {
  const isBlob = type !== 1;
  const img = isBlob ? imgs.germBlob : imgs.cavityTooth;
  if (!img.complete || !img.naturalWidth) return;
  const w = size, h = w * (img.naturalHeight / img.naturalWidth);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  const tint = GERM_TINTS[type];
  if (tint) {
    ctx.globalCompositeOperation = "source-atop";
    ctx.globalAlpha = alpha * 0.65;
    ctx.fillStyle = tint;
    ctx.fillRect(-w / 2, -h / 2, w, h);
  }
  ctx.restore();
}

const GERM_SPOTS = [
  { dx: -1.1, dy: -0.35, type: 0, delay: 0 }, { dx: 1.05, dy: -0.2, type: 1, delay: 60 },
  { dx: -0.8, dy: 0.15, type: 2, delay: 120 }, { dx: 0.85, dy: 0.35, type: 0, delay: 40 },
  { dx: 0.05, dy: -0.6, type: 1, delay: 100 }, { dx: -0.5, dy: -0.55, type: 2, delay: 160 },
  { dx: 0.55, dy: -0.55, type: 0, delay: 20 }, { dx: -1.25, dy: 0.05, type: 1, delay: 140 },
  { dx: 1.3, dy: 0.05, type: 2, delay: 80 }, { dx: -0.3, dy: 0.55, type: 0, delay: 180 },
  { dx: 0.35, dy: 0.6, type: 1, delay: 10 }, { dx: -0.95, dy: 0.65, type: 2, delay: 130 },
  { dx: 0.95, dy: 0.7, type: 0, delay: 90 }, { dx: 0, dy: 0.85, type: 1, delay: 50 },
  { dx: -0.15, dy: -0.85, type: 2, delay: 170 }, { dx: 1.4, dy: -0.55, type: 0, delay: 30 },
  { dx: -1.4, dy: -0.6, type: 1, delay: 150 }, { dx: 0.2, dy: 0.2, type: 2, delay: 70 },
];

function drawTwentyFourLocked(ctx, imgs, lm, ct, mirror, shakeState) {
  const { leftEye, rightEye, foreheadTop, mouthTop, mouthBot, faceH, headAngle } = faceRegions(lm, ct, mirror);
  const cx = (leftEye.x + rightEye.x) / 2;
  const img = imgs.helmet;
  if (img.complete && img.naturalWidth) {
    const hw = faceH * 1.10, hh = hw * (img.naturalHeight / img.naturalWidth);
    ctx.save(); ctx.translate(cx, foreheadTop.y - hh * 0.30); ctx.rotate(headAngle);
    ctx.drawImage(img, -hw / 2, -hh / 2, hw, hh); ctx.restore();
  }

  const visible = !shakeState || shakeState.visible;
  if (!visible) return;
  const falling = !!shakeState?.falling;
  const now = performance.now();
  const elapsedBase = falling ? now - shakeState.fallStart : 0;

  GERM_SPOTS.forEach((s, i) => {
    const mouthCx = (mouthTop.x + mouthBot.x) / 2;
    const mouthCy = (mouthTop.y + mouthBot.y) / 2;
    const bx0 = mouthCx + s.dx * faceH * 0.35;
    const by0 = mouthCy + s.dy * faceH * 0.35;
    const bob = Math.sin(now / 300 + i * 1.3) * faceH * 0.02;

    let bx = bx0, by = by0 + bob, alpha = 1, rot = 0;
    if (falling) {
      const elapsed = Math.max(0, elapsedBase - s.delay);
      const progress = Math.min(1, elapsed / 900);
      by = by0 + progress * progress * faceH * 2.2;
      bx = bx0 + Math.sin(i * 2.1) * progress * faceH * 0.45;
      rot = progress * 2.2 * (i % 2 ? 1 : -1);
      alpha = elapsed <= 0 ? 1 : 1 - progress;
      if (alpha <= 0) return;
    }

    drawGerm(ctx, imgs, bx, by, s.type, faceH * 0.15, rot, alpha);
  });
}

function drawMintLeaf(ctx, x, y, size, rotation) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.strokeStyle = "#2f8f3f";
  ctx.lineWidth = size * 0.05;
  ctx.beginPath(); ctx.moveTo(0, size * 0.3); ctx.lineTo(0, -size * 0.05); ctx.stroke();
  [-0.55, 0.55].forEach((tilt) => {
    ctx.save();
    ctx.rotate(tilt);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(size * 0.4, -size * 0.35, 0, -size * 0.65);
    ctx.quadraticCurveTo(-size * 0.4, -size * 0.35, 0, 0);
    ctx.closePath();
    ctx.fillStyle = "#3fae4e";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.4)";
    ctx.lineWidth = size * 0.02;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -size * 0.65); ctx.stroke();
    ctx.restore();
  });
  ctx.restore();
}

function drawCharcoalSavage(ctx, imgs, lm, ct, mirror) {
  const img = imgs.charcoalGlasses; if (!img.complete || !img.naturalWidth) return;
  const { leftEye, rightEye, eyeDist, headAngle } = faceRegions(lm, ct, mirror);
  const cx = (leftEye.x + rightEye.x) / 2, cy = (leftEye.y + rightEye.y) / 2;
  const gw = eyeDist * 3.1, gh = gw * (img.naturalHeight / img.naturalWidth);
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(headAngle);
  ctx.drawImage(img, -gw / 2, -gh / 2, gw, gh);
  drawMintLeaf(ctx, gw * 0.42, -gh * 0.1, eyeDist * 0.55, -0.3);
  ctx.restore();
}

function drawStarShape(ctx, x, y, r, rotation = 0) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rotation);
  ctx.beginPath();
  ctx.moveTo(0, -r); ctx.quadraticCurveTo(r * 0.15, -r * 0.15, r, 0);
  ctx.quadraticCurveTo(r * 0.15, r * 0.15, 0, r);
  ctx.quadraticCurveTo(-r * 0.15, r * 0.15, -r, 0);
  ctx.quadraticCurveTo(-r * 0.15, -r * 0.15, 0, -r);
  ctx.closePath();
  ctx.fillStyle = "#ffffff"; ctx.shadowColor = "rgba(255,255,255,0.85)"; ctx.shadowBlur = r * 0.6;
  ctx.fill(); ctx.restore();
}

function drawSparkleDrip(ctx, imgs, lm, ct, mirror) {
  const { leftEye, rightEye, foreheadTop, faceH, headAngle } = faceRegions(lm, ct, mirror);
  const cx = (leftEye.x + rightEye.x) / 2;
  const t = performance.now() / 500;
  const spots = [
    { dx: -1.1, dy: -0.5, s: 0.9 }, { dx: 1.05, dy: -0.4, s: 0.7 }, { dx: -0.8, dy: 0.9, s: 0.6 },
    { dx: 0.9, dy: 0.85, s: 0.8 }, { dx: 0, dy: -0.85, s: 0.65 }, { dx: -0.3, dy: 1.1, s: 0.5 }, { dx: 0.35, dy: 1.05, s: 0.55 },
  ];
  ctx.save(); ctx.translate(cx, foreheadTop.y); ctx.rotate(headAngle);
  spots.forEach((s, i) => {
    const twinkle = 0.6 + 0.4 * Math.sin(t + i * 1.3);
    drawStarShape(ctx, s.dx * faceH * 0.6, s.dy * faceH * 0.6, faceH * 0.05 * s.s * twinkle, t * 0.3 + i);
  });
  ctx.restore();
}

const DRAWERS = {
  beautybaddie: drawBeautyBaddie,
  garlandslay: drawGarlandSlay,
  twentyfourlocked: drawTwentyFourLocked,
  charcoalsavage: drawCharcoalSavage,
  sparkledrip: drawSparkleDrip,
};

// Must match the backend's SMILE_THRESHOLD (app.py) so the button unlocks
// at exactly the score the user sees on screen.
const SMILE_CAPTURE_THRESHOLD = 50;

function computeRealtimeSmileScore(lm) {
  try {
    const lmx = lm[61].x, rmx = lm[291].x;
    const uly = lm[13].y, lly = lm[14].y;
    const lex = lm[33].x, rex = lm[263].x;
    const faceRef = Math.max(0.001, Math.abs(rex - lex));
    const mouthWidth = Math.max(0.001, Math.abs(rmx - lmx));
    const widthRatio = mouthWidth / faceRef;
    const s1 = Math.min(100, Math.max(0, ((widthRatio - 0.52) / 0.38) * 100));
    const lipSep = Math.max(0, lly - uly);
    const lipRatio = lipSep / mouthWidth;
    const s2 = Math.min(100, Math.max(0, ((lipRatio - 0.02) / 0.18) * 100));
    return Math.min(100, Math.max(0, Math.round(0.60 * s1 + 0.40 * s2)));
  } catch (_) { return 0; }
}

// Top-level component only decides which "page" to show. It intentionally
// contains no other hooks so that visiting /admin never runs any of the
// camera/AI-tracking hooks below (no camera permission prompt on the
// dashboard, and no risk of a hooks-order crash between the two pages).
export default function App() {
  const isAdminRoute = window.location.pathname === "/admin";
  if (isAdminRoute) {
    return <AdminPage />;
  }
  return <CameraApp />;
}

function CameraApp() {
  const [fatalError, setFatalError] = useState(null);
  useEffect(() => {
    const handleErr = (e) => setFatalError(e.message || String(e));
    window.addEventListener("error", handleErr);
    window.addEventListener("unhandledrejection", (e) => handleErr(e.reason));
    return () => {
      window.removeEventListener("error", handleErr);
      window.removeEventListener("unhandledrejection", (e) => handleErr(e.reason));
    };
  }, []);
  const [flash, setFlash] = useState(false);
  const [camera, setCamera] = useState("user");
  const captureRef = useRef(null);
  const canvasRef = useRef(null);
  const [activeFilter, setActiveFilter] = useState("none");
  const [activeSticker, setActiveSticker] = useState("none");
  const shakeStateRef = useRef({ visible: true, falling: false, fallStart: 0 });
  const shakeHistoryRef = useRef([]);
  const [canCapture, setCanCapture] = useState(false);
  const [progress, setProgress] = useState(0);
  const [guideText, setGuideText] = useState("");
  const [chosenBackground, setChosenBackground] = useState("none");
  const [captureFlash, setCaptureFlash] = useState(false);
  const [realtimeScore, setRealtimeScore] = useState(0);
  const [cameraError, setCameraError] = useState(null);
  const backendScoreRef = useRef(0);

  // Bumping this forces <CameraSection> (and the react-webcam instance
  // inside it) to fully remount, which makes react-webcam re-request the
  // camera stream itself using its own videoConstraints. This replaced a
  // second, manual getUserMedia() call that used to live in this file —
  // having two independent calls request the camera at the same time let
  // each one negotiate a different resolution/field-of-view with the
  // camera driver, and whichever one "won" last determined the framing/zoom
  // you saw. react-webcam is now the single source of truth for the stream.
  const [cameraKey, setCameraKey] = useState(0);

  const [preview, setPreview] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiApplied, setAiApplied] = useState(false);
  const [aiError, setAiError] = useState(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [sharing, setSharing] = useState(false);

  const userInfoRef = useRef(null);

  const analyzeRunningRef = useRef(false);
  const analyzeLoopRef = useRef(null);

  const lastDataUrlRef = useRef(null);
  const analyzeCanvasRef = useRef(document.createElement("canvas"));
  const overlayCanvasRef = useRef(null);
  const faceLandmarkerRef = useRef(null);
  const segmenterRef = useRef(null);
  const landmarksRef = useRef(null);
  const segmenterMaskRef = useRef(null);
  const offscreenCanvasRef = useRef(document.createElement("canvas"));
  const videoMaskCanvasRef = useRef(document.createElement("canvas"));
  const previewRef = useRef(null);
  const backgroundAssetRef = useRef(null);
  const canCaptureRef = useRef(false);

  const stickerRef = useRef(activeSticker);
  const cameraRef = useRef(camera);
  const filterRef = useRef(activeFilter);
  const bgRef = useRef(chosenBackground);
  useEffect(() => { stickerRef.current = activeSticker; }, [activeSticker]);
  useEffect(() => { cameraRef.current = camera; }, [camera]);
  useEffect(() => { filterRef.current = activeFilter; }, [activeFilter]);
  useEffect(() => { bgRef.current = chosenBackground; }, [chosenBackground]);
  useEffect(() => { previewRef.current = preview; }, [preview]);
  useEffect(() => { canCaptureRef.current = canCapture; }, [canCapture]);

  const imgs = useRef({
    eyepatchMascot: new Image(), garland: new Image(), helmet: new Image(),
    charcoalGlasses: new Image(), germBlob: new Image(), cavityTooth: new Image(),
  });
  useEffect(() => {
    imgs.current.eyepatchMascot.src = eyepatchMascot;
    imgs.current.garland.src = garland;
    imgs.current.helmet.src = helmet;
    imgs.current.charcoalGlasses.src = charcoalGlasses;
    imgs.current.germBlob.src = germBlob;
    imgs.current.cavityTooth.src = cavityTooth;
  }, []);

  useEffect(() => {
    const img = new Image();
    // No crossOrigin here on purpose: this image is only ever drawn onto
    // overlayCanvasRef with drawImage() for the live preview — we never
    // call getImageData()/toDataURL() on that canvas, so there's no
    // "tainted canvas" concern. Requiring crossOrigin="anonymous" was a
    // silent single point of failure: if the frontend/backend origins and
    // the backend's CORS allow-list ever mismatched even slightly, this
    // image would fail to load with zero visible error and the live
    // background would just never appear.
    // NOTE: frontend/src/assets/images/waves3.png is byte-identical to the
    // backend's bg_waves.png (no suffix) — confirmed by exact file size
    // match. That's the background asset, despite the confusing naming.
    img.src = `${API_BASE_URL}/static/assets/bg_waves.png`;
    img.onload = () => { backgroundAssetRef.current = img; };
    img.onerror = (err) => {
      console.error("Failed to load background asset (bg_waves.png):", err);
      backgroundAssetRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (activeSticker === "twentyfourlocked") {
      shakeStateRef.current = { visible: true, falling: false, fallStart: 0 };
      shakeHistoryRef.current = [];
    }
  }, [activeSticker]);

  const updateShakeState = useCallback((lm, ct, mirror) => {
    const state = shakeStateRef.current;
    if (!state.visible || state.falling) {
      if (state.falling && performance.now() - state.fallStart > 1300) {
        state.visible = false;
        state.falling = false;
      }
      return;
    }
    const { leftEye, rightEye, eyeDist } = faceRegions(lm, ct, mirror);
    const cx = (leftEye.x + rightEye.x) / 2;
    const now = performance.now();
    const hist = shakeHistoryRef.current;
    hist.push({ t: now, cx });
    while (hist.length && now - hist[0].t > 900) hist.shift();
    if (hist.length < 4) return;
    let reversals = 0, lastDir = 0, maxDelta = 0;
    for (let i = 1; i < hist.length; i++) {
      const d = hist[i].cx - hist[i - 1].cx;
      const dir = d > 1 ? 1 : d < -1 ? -1 : 0;
      if (dir !== 0) {
        if (lastDir !== 0 && dir !== lastDir) reversals++;
        lastDir = dir;
      }
      maxDelta = Math.max(maxDelta, Math.abs(hist[i].cx - hist[0].cx));
    }
    const amplitude = maxDelta / Math.max(1, eyeDist);
    if (reversals >= 2 && amplitude > 0.06) {
      state.falling = true;
      state.fallStart = now;
    }
  }, []);

  useEffect(() => {
    let animId;
    let cancelled = false;
    const setup = async () => {
      const vision = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm");

      // Each model loads independently — a failure in one (e.g. the
      // segmenter's CDN being briefly unreachable) must never take down
      // the whole camera. Previously this threw an unhandled rejection
      // that the app's global error handler treated as fatal, replacing
      // the entire screen with an error page even though the camera and
      // face tracking were working fine.
      try {
        faceLandmarkerRef.current = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task" },
          runningMode: "VIDEO", numFaces: 1,
        });
      } catch (err) {
        console.error("Face landmarker failed to load — smile scoring/stickers will be limited:", err);
      }

      try {
        segmenterRef.current = await ImageSegmenter.createFromOptions(vision, {
          baseOptions: {
            // NOTE: this model ships as a .tflite file (not .task) —
            // requesting the wrong extension 404s and used to crash the
            // whole app.
            modelAssetPath: "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite",
          },
          runningMode: "VIDEO",
          outputCategoryMask: false,
          outputConfidenceMasks: true
        });
      } catch (err) {
        // Real-time background replacement just won't be available this
        // session; the camera, filters, stickers, and capture still work.
        console.error("Selfie segmenter failed to load — live background replacement disabled:", err);
      }

      if (cancelled) return;
      let consecutiveErrors = 0;
      const loop = () => {
        const video = captureRef.current?.video;
        if (video && video.readyState === 4 && !previewRef.current) {
          try {
            if (faceLandmarkerRef.current) {
              const res = faceLandmarkerRef.current.detectForVideo(video, performance.now());
              landmarksRef.current = res.faceLandmarks[0] ?? null;
            }
            if (segmenterRef.current) {
              segmenterRef.current.segmentForVideo(video, performance.now(), (result) => {
                if (result.confidenceMasks && result.confidenceMasks.length > 0) {
                  const maskObj = result.confidenceMasks[0];
                  segmenterMaskRef.current = {
                    data: new Float32Array(maskObj.getAsFloat32Array()),
                    width: maskObj.width,
                    height: maskObj.height
                  };
                }
              });
            }
            consecutiveErrors = 0;
          } catch (err) {
            // This is the fix for "smile detection only works once": these
            // MediaPipe calls can throw (most commonly right after a
            // retake, when stopCameraStream/startCameraStream tears down
            // and recreates the getUserMedia stream, disrupting the
            // task's internal frame/timestamp tracking). Previously an
            // uncaught throw here aborted this function before it ever
            // reached requestAnimationFrame(loop) below — permanently
            // killing the whole detection loop for the rest of the
            // session, even though the camera preview itself kept playing
            // fine (react-webcam manages that independently). Catching it
            // here just skips this one frame and keeps the loop alive.
            consecutiveErrors++;
            if (consecutiveErrors === 1 || consecutiveErrors % 60 === 0) {
              console.warn(`[tracking] detectForVideo/segmentForVideo threw (${consecutiveErrors} consecutive) — skipping this frame:`, err);
            }
          }
        }
        animId = requestAnimationFrame(loop);
      };
      loop();
    };
    setup();
    return () => {
      cancelled = true;
      cancelAnimationFrame(animId);
    };
  }, []);

  const stopCameraStream = useCallback(() => {
    try {
      const stream = captureRef.current?.stream;
      if (stream) stream.getTracks().forEach(t => t.stop());
    } catch (_) { }
  }, []);

  // Forces react-webcam to fully remount and re-request the camera stream.
  // This is the ONLY way the camera is (re)started now — see the cameraKey
  // comment above for why the old manual getUserMedia() approach was
  // removed.
  const restartCamera = useCallback(() => {
    setCameraKey((k) => k + 1);
  }, []);

  const stopAnalyzeLoop = useCallback(() => {
    analyzeRunningRef.current = false;
  }, []);

  const startAnalyzeLoop = useCallback(() => {
    if (analyzeRunningRef.current) return;
    analyzeRunningRef.current = true;
    const loop = async () => {
      if (!analyzeRunningRef.current) return;
      try {
        const video = captureRef.current?.video;
        if (video && video.readyState === 4 && video.videoWidth > 0) {
          const ac = analyzeCanvasRef.current;
          const AW = 320, AH = 240;
          if (ac.width !== AW || ac.height !== AH) { ac.width = AW; ac.height = AH; }
          ac.getContext("2d").drawImage(video, 0, 0, AW, AH);
          const image = ac.toDataURL("image/jpeg", 0.8);
          const res = await analyzeFrame(image);
          if (!analyzeRunningRef.current) return;
          backendScoreRef.current = res.smile_score || 0;
          setProgress(res.smile_score || 0);
          // canCapture is no longer set from here — this only ran every
          // 300ms and used to OR itself into `true` without ever going
          // back to `false`, which meant capture stayed unlocked forever
          // after the very first time the threshold was hit, even once
          // the person stopped smiling. The client-side rAF loop below
          // recomputes this every frame and sets it directly (both ways),
          // so it's the single source of truth now.
          setGuideText(res.error ? "⚠️ " + res.error : res.message || "Position your face");
        }
      } catch (_) {
        // Backend unreachable — rely entirely on the client-side score
        // (set by the compositing loop) so the app still works offline.
      }
      if (analyzeRunningRef.current) analyzeLoopRef.current = setTimeout(loop, 300);
    };
    loop();
  }, []);

  useEffect(() => {
    // react-webcam (inside CameraSection) requests its own camera stream on
    // mount using its own videoConstraints — no manual getUserMedia call is
    // needed here anymore. Having both react-webcam AND a manual
    // getUserMedia call fighting over the same <video> element was the
    // cause of the framing/zoom inconsistency: each call could negotiate a
    // different resolution/field-of-view with the camera driver, and
    // whichever one "won" last determined what you saw on screen.
    startAnalyzeLoop();
    return () => {
      stopAnalyzeLoop();
      stopCameraStream();
    };
  }, [startAnalyzeLoop, stopAnalyzeLoop, stopCameraStream]);

  useEffect(() => {
    let animId;
    let lastScoreUpdate = 0;
    const loop = () => {
      const canvas = overlayCanvasRef.current;
      const video = captureRef.current?.video;
      const lm = landmarksRef.current;
      const sticker = stickerRef.current?.toLowerCase();
      const mirror = cameraRef.current === "user";
      if (previewRef.current) {
        if (canvas) canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
        animId = requestAnimationFrame(loop);
        return;
      }
      if (canvas && video && video.readyState === 4) {
        const dw = video.clientWidth || video.videoWidth;
        const dh = video.clientHeight || video.videoHeight;
        if (canvas.width !== dw || canvas.height !== dh) { canvas.width = dw; canvas.height = dh; }
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, dw, dh);

        const vw = video.videoWidth, vh = video.videoHeight;
        const portraitW = Math.min(vw, Math.floor(vh * 3 / 4));
        const cropX = Math.floor((vw - portraitW) / 2);
        const scaleX = dw / portraitW;
        const scaleY = dh / vh;
        const ct = { w: vw * scaleX, h: vh * scaleY, ox: -cropX * scaleX, oy: 0 };

        const bgImage = backgroundAssetRef.current;
        const maskObj = segmenterMaskRef.current;

        if (bgImage) {
          // Base layer: the background fills the whole visible frame.
          ctx.drawImage(bgImage, 0, 0, dw, dh);

          // Build the camera frame (cropped + mirrored, same as the normal
          // video draw below) on a separate canvas, then cut it down to
          // ONLY the person-shaped pixels, so painting it on top of the
          // background just drawn doesn't erase the background again.
          const videoMaskCanvas = videoMaskCanvasRef.current;
          if (videoMaskCanvas.width !== dw || videoMaskCanvas.height !== dh) {
            videoMaskCanvas.width = dw; videoMaskCanvas.height = dh;
          }
          const vmCtx = videoMaskCanvas.getContext("2d");
          vmCtx.clearRect(0, 0, dw, dh);
          vmCtx.save();
          if (mirror) {
            vmCtx.translate(dw, 0); vmCtx.scale(-1, 1);
            vmCtx.drawImage(video, cropX, 0, portraitW, vh, 0, 0, dw, dh);
          } else {
            vmCtx.drawImage(video, cropX, 0, portraitW, vh, 0, 0, dw, dh);
          }
          vmCtx.restore();

          if (maskObj) {
            const w = maskObj.width, h = maskObj.height;
            const off = offscreenCanvasRef.current;
            if (off.width !== w || off.height !== h) { off.width = w; off.height = h; }
            const offCtx = off.getContext("2d");
            const imgData = offCtx.createImageData(w, h);
            const data = imgData.data;
            const maskArr = maskObj.data;
            for (let i = 0; i < maskArr.length; i++) {
              data[i * 4] = 0;
              data[i * 4 + 1] = 0;
              data[i * 4 + 2] = 0;
              data[i * 4 + 3] = maskArr[i] * 255;
            }
            offCtx.putImageData(imgData, 0, 0);

            // Draw the alpha mask through the SAME crop/scale/mirror
            // transform used for the video above, so it lines up with the
            // person in frame, and use it to keep only those pixels of
            // the masked-video canvas (destination-in).
            const maskScaleX = w / vw;
            vmCtx.save();
            vmCtx.globalCompositeOperation = "destination-in";
            if (mirror) {
              vmCtx.translate(dw, 0); vmCtx.scale(-1, 1);
              vmCtx.drawImage(off, cropX * maskScaleX, 0, portraitW * maskScaleX, h, 0, 0, dw, dh);
            } else {
              vmCtx.drawImage(off, cropX * maskScaleX, 0, portraitW * maskScaleX, h, 0, 0, dw, dh);
            }
            vmCtx.restore();
          } else if (lm) {
            // No ML mask yet — rough ellipse around the face as a fallback
            // "this region is the person" guess.
            const { leftEye, rightEye, foreheadTop, chin, eyeDist } = faceRegions(lm, ct, mirror);
            const cx = (leftEye.x + rightEye.x) / 2;
            const cy = (foreheadTop.y + chin.y) / 2;
            const faceW = Math.max(eyeDist * 1.4, Math.abs(rightEye.x - leftEye.x) * 1.9, Math.abs(chin.x - foreheadTop.x) * 1.1);
            const faceH = Math.max(eyeDist * 2.0, Math.abs(chin.y - foreheadTop.y) * 1.0);
            vmCtx.save();
            vmCtx.globalCompositeOperation = "destination-in";
            vmCtx.beginPath();
            vmCtx.ellipse(cx, cy, faceW * 0.65, faceH * 0.7, 0, 0, Math.PI * 2);
            vmCtx.fill();
            vmCtx.restore();
          }
          // else: no mask and no landmarks yet — draw the whole frame as a
          // person for this one tick (better than a fully empty preview
          // while detection warms up); it'll snap to the real mask shape
          // within a frame or two once the segmenter/landmarker catches up.

          // Paint the masked person on top of the background — this only
          // covers the person-shaped region, so the background stays
          // visible everywhere else.
          ctx.drawImage(videoMaskCanvas, 0, 0);

          ctx.globalAlpha = 0.24;
          ctx.fillStyle = "#000";
          ctx.fillRect(0, 0, dw, dh);
          ctx.globalAlpha = 1;
        } else {
          if (mirror) {
            ctx.save(); ctx.translate(dw, 0); ctx.scale(-1, 1);
            ctx.drawImage(video, cropX, 0, portraitW, vh, 0, 0, dw, dh);
            ctx.restore();
          } else {
            ctx.drawImage(video, cropX, 0, portraitW, vh, 0, 0, dw, dh);
          }
        }

        if (lm && sticker && DRAWERS[sticker]) {
          if (sticker === "twentyfourlocked") updateShakeState(lm, ct, mirror);
          DRAWERS[sticker](ctx, imgs.current, lm, ct, mirror, shakeStateRef.current);
        }
        const now = performance.now();
        if (now - lastScoreUpdate > 33) {
          lastScoreUpdate = now;
          const rt = computeRealtimeSmileScore(lm);
          const blended = Math.round(rt * 0.75 + backendScoreRef.current * 0.25);
          setRealtimeScore(blended);
          // Drive the actual capture gate from the exact same score shown
          // on screen, and — importantly — both ways: unlock when smiling
          // enough, but re-lock as soon as the score drops back below
          // threshold. The previous version only ever set this to `true`
          // and never back to `false`, so once you smiled once, capture
          // stayed unlocked forever afterward even with a neutral face.
          setCanCapture(blended >= SMILE_CAPTURE_THRESHOLD);
        }
      } else if (canvas) {
        canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
        setRealtimeScore(prev => Math.max(0, prev - 3));
      }
      animId = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(animId);
  }, []);

  const capture = useCallback(async () => {
    const video = captureRef.current?.video;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    if (!canCaptureRef.current) {
      setGuideText("Smile bigger to unlock your capture ✨");
      return;
    }
    stopAnalyzeLoop();
    // Capture frame first, then stop camera stream to avoid drawing a black frame
    setCanCapture(false);
    setCaptureFlash(true);
    setTimeout(() => setCaptureFlash(false), 350);
    const vw = video.videoWidth, vh = video.videoHeight;
    const mirror = cameraRef.current === "user";
    const portraitW = Math.min(vw, Math.floor(vh * 3 / 4));
    const cropX = Math.floor((vw - portraitW) / 2);
    canvas.width = portraitW;
    canvas.height = vh;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    // apply selected CSS filter to the canvas draw so the captured image includes it
    try {
      ctx.filter = filterStyles[filterRef.current] || "none";
    } catch (_) { ctx.filter = "none"; }
    if (mirror) {
      ctx.save(); ctx.translate(portraitW, 0); ctx.scale(-1, 1);
      ctx.drawImage(video, cropX, 0, portraitW, vh, 0, 0, portraitW, vh);
      ctx.restore();
    } else {
      ctx.drawImage(video, cropX, 0, portraitW, vh, 0, 0, portraitW, vh);
    }
    // reset filter so subsequent drawing isn't affected
    try { ctx.filter = "none"; } catch (_) { }

    // draw sticker overlay onto the same canvas so preview shows filter+sticker
    const stickerCanvas = document.createElement("canvas");
    stickerCanvas.width = portraitW; stickerCanvas.height = vh;
    const sctx = stickerCanvas.getContext("2d");
    const stickerKey = stickerRef.current?.toLowerCase();
    if (landmarksRef.current && stickerKey && DRAWERS[stickerKey]) {
      const ct = { w: vw, h: vh, ox: -cropX, oy: 0 };
      DRAWERS[stickerKey](sctx, imgs.current, landmarksRef.current, ct, mirror, shakeStateRef.current);
    }
    // composite sticker onto main canvas
    ctx.drawImage(stickerCanvas, 0, 0);

    // final merged image (includes CSS filter + sticker)
    const mergedDataUrl = canvas.toDataURL("image/jpeg", 0.92);
    // stop camera after we've grabbed the frame
    stopCameraStream();

    lastDataUrlRef.current = mergedDataUrl;
    setAiApplied(false);
    setAiError(null);
    setAiLoading(true);
    // show preview modal in loading state while AI enhancement runs
    setPreview({ photoId: null, quote: null, smileScore: 0, localUrl: null, stickerOverlay: null });
    try {
      let finalImage = mergedDataUrl;
      try {
        const aiResult = await applyAiFilter(mergedDataUrl, "", "");
        if (aiResult?.success && aiResult.image) {
          finalImage = aiResult.image;
          lastDataUrlRef.current = finalImage;
          setAiApplied(true);
        }
      } catch (err) {
        const reason = err?.response?.data?.detail || err?.message || "Unknown error";
        console.warn("AI enhancement failed, using unenhanced photo:", reason);
        setAiError(reason);
      }

      // send the final (AI-enhanced or merged) image to backend
      const res = await capturePhoto(finalImage, filterRef.current, bgRef.current, "", "");
      if (res?.success) {
        setPreview(prev => prev ? { ...prev, photoId: res.photo_id, quote: res.quote, smileScore: res.smile_score, localUrl: finalImage } : null);
      } else {
        setPreview(prev => prev ? { ...prev, localUrl: finalImage } : null);
      }
    } catch (err) {
      console.error("Capture failed:", err);
      // fallback to merged image
      setPreview(prev => prev ? { ...prev, localUrl: mergedDataUrl } : null);
    } finally {
      setAiLoading(false);
    }
  }, [stopAnalyzeLoop, stopCameraStream]);

  const handleApplyAiFilter = useCallback(async (filterType, providedStickerOverlay = null) => {
    const dataUrl = lastDataUrlRef.current;
    if (!dataUrl || !filterType || filterType === "none") return;
    const currentPreview = previewRef.current;
    const stickerOverlay = providedStickerOverlay || currentPreview?.stickerOverlay;
    setAiLoading(true);
    try {
      const stickerToSend = stickerOverlay || "";
      const result = await applyAiFilter(dataUrl, filterType, stickerToSend);
      if (result?.success && result?.image) {
        lastDataUrlRef.current = result.image;
        const res = await capturePhoto(result.image, filterRef.current, bgRef.current, "", stickerToSend);
        if (res?.success) {
          setPreview(prev => prev ? { ...prev, photoId: res.photo_id, quote: res.quote, smileScore: res.smile_score } : null);
        }
        setAiApplied(true);
      }
    } catch (err) {
      console.warn("AI filter skipped:", err?.message || err);
    } finally {
      setAiLoading(false);
    }
  }, []);

  const triggerDownload = useCallback((photoId) => {
    const a = document.createElement("a");
    a.href = `${API_BASE_URL}/download/${photoId}`;
    a.download = `colgate_${photoId}.jpg`;
    document.body.appendChild(a); a.click(); a.remove();
  }, []);

  const resetToCamera = useCallback(() => {
    setPreview(null);
    setAiApplied(false);
    setAiError(null);
    setCanCapture(false);
    setProgress(0);
    landmarksRef.current = null;
    backendScoreRef.current = 0;
    // Force CameraSection (and the react-webcam instance inside it) to
    // fully remount, which makes react-webcam re-request the camera stream
    // itself — the single source of truth for camera constraints now,
    // instead of a second manual getUserMedia call racing it.
    restartCamera();
    startAnalyzeLoop();
  }, [startAnalyzeLoop, restartCamera]);

  const handleSave = useCallback(() => {
    if (preview?.photoId) {
      triggerDownload(preview.photoId);
    } else if (lastDataUrlRef.current) {
      const a = document.createElement("a");
      a.href = lastDataUrlRef.current;
      a.download = `colgate_smile_${Date.now()}.jpg`;
      document.body.appendChild(a); a.click(); a.remove();
    }
    resetToCamera();
  }, [preview, triggerDownload, resetToCamera]);

  const handleRetake = useCallback(() => resetToCamera(), [resetToCamera]);
  const handleShareOpen = useCallback(() => setShareOpen(true), []);
  const handleShareCancel = useCallback(() => { if (!sharing) setShareOpen(false); }, [sharing]);

  const handleShareSubmit = useCallback(async (details) => {
    const dataUrl = lastDataUrlRef.current;
    if (!dataUrl) return;
    const info = userInfoRef.current || {};
    const currentPreview = previewRef.current;
    setSharing(true);
    try {
      await shareLead({ name: info.name || "", phone: info.phone || "", email: info.email || "", consent: info.consent || true, photoId: currentPreview?.photoId || "", smileScore: currentPreview?.smileScore || 0 });
      const res = await capturePhoto(dataUrl, filterRef.current, bgRef.current, info.name || "");
      if (!res?.success) throw new Error("Personalised capture failed");
      const photoUrl = `${API_BASE_URL}/download/${res.photo_id}`;
      const shared = await performSocialShare(details?.platform || "webshare", photoUrl, res.quote, res.photo_id);
      if (!shared) triggerDownload(res.photo_id);
      setShareOpen(false);
      resetToCamera();
    } catch (err) {
      alert(err?.response?.data?.detail || err?.message || "Something went wrong. Try again?");
    } finally {
      setSharing(false);
    }
  }, [triggerDownload, resetToCamera]);

  const handleUserInfoSubmit = useCallback((info) => {
    userInfoRef.current = info;
    (async () => {
      try {
        await greet();
      } catch (err) {
        console.error(
          "[colgate-app] Could not reach the backend at",
          API_BASE_URL || "(same origin)",
          "— is it running, and on the right host/port? Full error:",
          err
        );
      }
    })();
  }, []);

  if (fatalError) {
    return (
      <div style={{ color: "red", background: "#000", padding: 20, zIndex: 99999, position: "fixed", inset: 0, overflow: "auto", fontFamily: "monospace" }}>
        <h3>Fatal Error:</h3>
        <pre>{fatalError}</pre>
        <button onClick={() => window.location.reload()} style={{ marginTop: 20, padding: "8px 16px", background: "red", color: "white", border: "none", cursor: "pointer" }}>Reload</button>
      </div>
    );
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "#000",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          position: "relative",
          height: "100%",
          width: "auto",
          aspectRatio: "3 / 4",
          maxWidth: "100%",
          background: "#000",
          overflow: "hidden",
        }}
      >
        {captureFlash && (
          <div
            style={{
              position: "absolute", inset: 0, zIndex: 50,
              background: "white", pointerEvents: "none",
              animation: "flashFade 0.35s ease-out forwards",
            }}
          />
        )}
        <canvas ref={canvasRef} style={{ display: "none" }} />

        {cameraError && (
          <div
            style={{
              position: "absolute", inset: 0, zIndex: 60,
              background: "rgba(0,0,0,0.92)", color: "white",
              display: "flex", flexDirection: "column", alignItems: "center",
              justifyContent: "center", gap: 16, padding: 24, textAlign: "center",
            }}
          >
            <span style={{ fontSize: 40 }}>📷</span>
            <p style={{ maxWidth: 320, fontSize: 14, lineHeight: 1.5 }}>{cameraError}</p>
            <button
              onClick={() => { setCameraError(null); restartCamera(); }}
              style={{
                padding: "10px 22px", borderRadius: 999, border: "none",
                background: "linear-gradient(135deg,#fbbf24,#f97316)",
                color: "black", fontWeight: 700, cursor: "pointer",
              }}
            >
              Try Again
            </button>
          </div>
        )}

        <CameraSection
          key={cameraKey}
          flash={flash} setFlash={setFlash}
          camera={camera} setCamera={setCamera}
          captureRef={captureRef}
          activeFilter={activeFilter}
          filterStyles={filterStyles}
          progress={realtimeScore}
          guideText={guideText}
          overlayCanvasRef={overlayCanvasRef}
          onCameraError={(err) => {
            setCameraError(
              err?.name === "NotAllowedError"
                ? "Camera access was denied. Please allow camera permission and reload."
                : err?.name === "NotFoundError"
                  ? "No camera was found on this device."
                  : err?.name === "OverconstrainedError"
                    ? "This camera doesn't support the requested settings. Retrying with lower quality…"
                    : "Couldn't start the camera. Please reload the page."
            );
          }}
        />

        <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, zIndex: 25 }}>
          <LensTray
            activeFilter={activeFilter} setActiveFilter={setActiveFilter}
            activeSticker={activeSticker} setActiveSticker={setActiveSticker}
            camera={camera} setCamera={setCamera}
            capture={capture} canCapture={canCapture}
          />

          <ShutterSection capture={capture} canCapture={canCapture} progress={realtimeScore} />
        </div>

        {preview && (
          <PreviewModal
            photoUrl={preview.photoId ? `${API_BASE_URL}/download/${preview.photoId}` : null}
            localUrl={preview.localUrl}
            quote={preview.quote}
            smileScore={preview.smileScore}
            onSave={handleSave}
            onShare={handleShareOpen}
            onRetake={handleRetake}
            aiLoading={aiLoading}
            aiApplied={aiApplied}
            aiError={aiError}
          />
        )}

        {shareOpen && (
          <ShareModal onCancel={handleShareCancel} onShare={handleShareSubmit} busy={sharing} />
        )}
      </div>
    </div>
  );
}