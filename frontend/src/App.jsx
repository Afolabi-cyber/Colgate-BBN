import { FaceLandmarker, ImageSegmenter, FilesetResolver } from "@mediapipe/tasks-vision";
import { useCallback, useEffect, useRef, useState } from "react";
import CameraSection from "./components/CameraSection";
import LensTray from "./components/LensTray";
import AdminPage from "./components/AdminPage";
import PreviewModal from "./components/PreviewModal";
import ShareModal from "./components/ShareModal";
import ShutterSection from "./components/ShutterSection";
import { API_BASE_URL } from "./utils/axios";
import { analyzeFrame, applyAiFilter, capturePhoto, detectColgate, greet, shareLead } from "./utils/endpoints";
import { garland, charcoalGlasses, ninjaMask, bossGlasses, bossChain } from "./utils/images";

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
  const gw = eyeDist * 2.1, gh = gw * (img.naturalHeight / img.naturalWidth);
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(headAngle);
  ctx.drawImage(img, -gw / 2, -gh / 2, gw, gh);
  ctx.restore();
}

// Protected Ninja — eye mask whose two eye-holes are genuinely transparent
// in the source PNG (confirmed: cutting through to real background, not just
// white). Positioned using the mask's actual hole-center coordinates (found
// once, offline, by locating the transparent regions enclosed inside the
// mask silhouette) rather than naive image-center placement, so the two
// holes land on the wearer's actual pupils instead of just "centered on the
// face" and hoping the proportions line up.
//   Source PNG: 537 x 151
//   Left hole center:  (126.8, 80.2)
//   Right hole center: (339.2, 84.7)
function drawProtectedNinja(ctx, imgs, lm, ct, mirror) {
  const img = imgs.ninjaMask; if (!img.complete || !img.naturalWidth) return;
  const { leftEye, rightEye, eyeDist, headAngle } = faceRegions(lm, ct, mirror);

  const NATIVE_W = 537, NATIVE_H = 151;
  const HOLE_L = { x: 126.8, y: 80.2 };
  const HOLE_R = { x: 339.2, y: 84.7 };
  const holeDistPx = Math.hypot(HOLE_R.x - HOLE_L.x, HOLE_R.y - HOLE_L.y);
  const holeMid = { x: (HOLE_L.x + HOLE_R.x) / 2, y: (HOLE_L.y + HOLE_R.y) / 2 };

  // Scale so the image's own hole-to-hole distance matches the wearer's
  // actual pupil distance (with a small allowance since eyes should sit
  // just inside the holes, not edge-to-edge).
  const scale = (eyeDist * 1.08) / holeDistPx;
  const gw = NATIVE_W * scale, gh = NATIVE_H * scale;

  // Account for the mask's own slight hole-tilt in addition to the head's
  // rotation, and for the hole midpoint not being the image's own center.
  const holeTiltRad = Math.atan2(HOLE_R.y - HOLE_L.y, HOLE_R.x - HOLE_L.x);

  const cx = (leftEye.x + rightEye.x) / 2, cy = (leftEye.y + rightEye.y) / 2;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(headAngle - holeTiltRad);
  ctx.drawImage(img, -holeMid.x * scale, -holeMid.y * scale, gw, gh);
  ctx.restore();
}

// Fresh Boss — bejeweled rectangular sunglasses + a "BOSS" cuban-link chain
// hanging below the chin. There's no shoulder/torso landmark data available
// (face mesh only), so the chain's position and width are estimated
// proportionally from face size (faceH/eyeDist) rather than true body
// tracking — good enough for a selfie-framed shot, but it's the one part of
// this sticker that's a deliberate approximation rather than a precise fit.
function drawFreshBoss(ctx, imgs, lm, ct, mirror) {
  const glasses = imgs.bossGlasses, chain = imgs.bossChain;
  const { leftEye, rightEye, chin, eyeDist, faceH, headAngle } = faceRegions(lm, ct, mirror);
  const cx = (leftEye.x + rightEye.x) / 2, cy = (leftEye.y + rightEye.y) / 2;

  // Glasses — same centered-on-eyes approach as Dark Drip.
  if (glasses.complete && glasses.naturalWidth) {
    const gw = eyeDist * 2.3, gh = gw * (glasses.naturalHeight / glasses.naturalWidth);
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(headAngle);
    ctx.drawImage(glasses, -gw / 2, -gh / 2, gw, gh);
    ctx.restore();
  }

  // Chain — clipped to a jawline curve (traced from real face landmarks)
  // before drawing, so the upper corners of the chain graphic tuck behind
  // the jaw/neck sides instead of floating flat on top of the shirt collar.
  // That's what actually reads as "wrapped around the neck" rather than
  // "pasted on top of the photo" — the pendant and main drape stay fully
  // visible since they sit below the chin/jaw, only the parts that would
  // stray above the jawline get hidden.
  if (chain.complete && chain.naturalWidth) {
    const jawIdx = [454, 397, 378, 377, 152, 148, 176, 149, 172, 234];
    const jawPts = jawIdx.map((i) => lmPx(lm, i, ct, mirror));

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(jawPts[0].x, jawPts[0].y);
    for (let i = 1; i < jawPts.length; i++) ctx.lineTo(jawPts[i].x, jawPts[i].y);
    const bottomY = Math.max(jawPts[0].y, jawPts[jawPts.length - 1].y) + faceH * 6;
    ctx.lineTo(jawPts[jawPts.length - 1].x, bottomY);
    ctx.lineTo(jawPts[0].x, bottomY);
    ctx.closePath();
    ctx.clip();

    const cw = faceH * 0.65, ch = cw * (chain.naturalHeight / chain.naturalWidth);
    const neckY = chin.y + faceH * 0.08;
    ctx.translate(chin.x, neckY); ctx.rotate(headAngle);
    ctx.drawImage(chain, -cw / 2, 0, cw, ch);
    ctx.restore();
  }
}

const DRAWERS = {
  garlandslay: drawGarlandSlay,
  charcoalsavage: drawCharcoalSavage,
  protectedninja: drawProtectedNinja,
  freshboss: drawFreshBoss,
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
  const [canCapture, setCanCapture] = useState(false);
  const [colgateChecking, setColgateChecking] = useState(false);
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
  const [aiLoadingLabel, setAiLoadingLabel] = useState("Enhancing your smile…");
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
    garland: new Image(), charcoalGlasses: new Image(),
    ninjaMask: new Image(), bossGlasses: new Image(), bossChain: new Image(),
  });
  useEffect(() => {
    imgs.current.garland.src = garland;
    imgs.current.charcoalGlasses.src = charcoalGlasses;
    imgs.current.ninjaMask.src = ninjaMask;
    imgs.current.bossGlasses.src = bossGlasses;
    imgs.current.bossChain.src = bossChain;
  }, []);

  // Real-time background replacement is intentionally disabled: the live
  // camera view should show the person's actual/normal background, not a
  // composited one. backgroundAssetRef.current is left null on purpose —
  // the draw loop below falls back to drawing the plain video whenever
  // it's null. The background swap now only happens server-side, once, on
  // the final generated photo (see backend/app.py composite_with_bg_ember).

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
          DRAWERS[sticker](ctx, imgs.current, lm, ct, mirror);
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
      DRAWERS[stickerKey](sctx, imgs.current, landmarksRef.current, ct, mirror);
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
    setColgateChecking(true);
    setAiLoadingLabel("Checking for your Colgate toothpaste…");
    // show preview modal in loading/processing state immediately — Colgate
    // detection and AI enhancement both happen "inside" this same
    // processing screen, one after the other, not before it.
    setPreview({ photoId: null, quote: null, smileScore: 0, localUrl: null, stickerOverlay: null, rejected: false, rejectedMessage: "" });
    try {
      // ── Colgate toothpaste detection gate ────────────────────────────
      // Checked first, while the preview is showing its processing state.
      // Only proceed to the (expensive) AI enhancement call if a Colgate
      // toothpaste was actually detected in the shot. FAIL CLOSED: any
      // failure to positively confirm detection — genuinely not found, OR
      // the check itself erroring (missing GEMINI_API_KEY, google-genai
      // not installed, network issue, anything) — blocks the capture. This
      // is deliberate: the previous version failed OPEN on errors, which
      // is exactly what let a non-Colgate photo through silently.
      let colgateOk = false;
      let colgateMsg = "Hold your Colgate toothpaste up so it's clearly visible, then try again.";
      try {
        const detection = await detectColgate(mergedDataUrl);
        colgateOk = !!detection?.detected;
      } catch (err) {
        console.error("[colgate-detect] check failed — blocking capture:", err?.response?.data?.detail || err?.message || err);
        colgateOk = false;
        colgateMsg = "Couldn't verify your Colgate toothpaste — please try again.";
      } finally {
        setColgateChecking(false);
      }

      if (!colgateOk) {
        setAiLoading(false);
        // Keep the preview mounted and switch it into an explicit
        // rejection screen (icon + message + "Try Again" button) instead
        // of a quick guideText banner behind the camera — that was easy to
        // miss, especially since Gemini calls can take 10+ seconds and a
        // fading 2.8s message right after isn't enough to register why the
        // capture didn't go through. resetToCamera() only runs once the
        // user actually taps "Try Again".
        setPreview(prev => prev ? { ...prev, rejected: true, rejectedMessage: colgateMsg } : prev);
        return;
      }

      setAiLoadingLabel("Enhancing your smile…");
      let finalImage = mergedDataUrl;
      let aiBackgroundApplied = false;
      try {
        const aiResult = await applyAiFilter(mergedDataUrl, "", "");
        if (aiResult?.success && aiResult.image) {
          finalImage = aiResult.image;
          lastDataUrlRef.current = finalImage;
          setAiApplied(true);
          // True only when /ai-filter actually composited the background
          // itself (the multi-image xAI call succeeded with the bg_ember
          // reference). If false, /capture-photo still runs its classical
          // segmentation composite as a fallback so the background swap
          // doesn't just silently disappear.
          aiBackgroundApplied = !!aiResult.background_applied;
        }
      } catch (err) {
        const reason = err?.response?.data?.detail || err?.message || "Unknown error";
        console.warn("AI enhancement failed, using unenhanced photo:", reason);
        setAiError(reason);
      }

      // send the final (AI-enhanced or merged) image to backend
      const res = await capturePhoto(finalImage, filterRef.current, bgRef.current, "", "", aiBackgroundApplied);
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
  }, [stopAnalyzeLoop, stopCameraStream, startAnalyzeLoop]);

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
        const res = await capturePhoto(result.image, filterRef.current, bgRef.current, "", stickerToSend, !!result.background_applied);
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
            loadingLabel={aiLoadingLabel}
            rejected={preview.rejected}
            rejectedMessage={preview.rejectedMessage}
          />
        )}

        {shareOpen && (
          <ShareModal onCancel={handleShareCancel} onShare={handleShareSubmit} busy={sharing} />
        )}
      </div>
    </div>
  );
}