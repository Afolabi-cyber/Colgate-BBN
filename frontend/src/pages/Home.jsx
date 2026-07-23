import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import { useCallback, useEffect, useRef, useState } from "react";
import CameraSection from "../components/CameraSection";
import EffectListSection from "../components/EffectListSection";
import ShutterSection from "../components/ShutterSection";

import { API_BASE_URL } from "../utils/axios";
import {
  analyzeFrame,
  capturePhoto,
  fetchStats,
  greet,
} from "../utils/endpoints";
import { crown, glasses, mustache } from "../utils/images";

// MediaPipe face silhouette landmark indices (face oval boundary)
const FACE_OVAL_INDICES = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378,
  400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21,
  54, 103, 67, 109,
];

const filterStyles = [
  "none",
  "sepia(0.4) saturate(1.2) hue-rotate(-10deg)",
  "saturate(1.6) contrast(1.2)",
  "brightness(1.3) contrast(1.05)",
  "contrast(1.05) saturate(1.05)",
  "grayscale(1)",
];

const backendFilters = [
  "original",
  "warm",
  "vibrant",
  "bright",
  "natural",
  "bw",
];

function Home() {
  const [flash, setFlash] = useState(false);
  const [camera, setCamera] = useState("user");
  const captureRef = useRef(null);
  const canvasRef = useRef(null);
  const [imageSrc, setImageSrc] = useState(null);
  const [activeFilter, setActiveFilter] = useState(0);
  const [captureMessage, setCaptureMessage] = useState("");
  const [canCapture, setCanCapture] = useState(false);
  const [progress, setProgress] = useState(0);
  const [guideText, setGuideText] = useState("");
  const [totalAttempts, setTotalAttempts] = useState(0);
  const [highestScore, setHighestScore] = useState(0);
  const [chosenBackgroundName, setChosenBackgroundName] = useState("none");
  const [activeSticker, setActiveSticker] = useState("crown");

  const [smoothingEnabled, setSmoothingEnabled] = useState(true);
  const smoothingEnabledRef = useRef(true);

  const overlayCanvasRef = useRef(null);
  const smoothingCanvasRef = useRef(null);
  const faceLandmarkerRef = useRef(null);
  const landmarksRef = useRef(null);
  const smoothBlurredRef = useRef(null);
  const smoothMaskRef = useRef(null);

  // Keep smoothingEnabledRef in sync so the rAF loop always reads the latest value
  useEffect(() => {
    smoothingEnabledRef.current = smoothingEnabled;
  }, [smoothingEnabled]);
  const stickerRefs = {
    glasses: useRef(new Image()),
    crown: useRef(new Image()),
    mustache: useRef(new Image()),
  };

  // Load sticker images
  useEffect(() => {
    stickerRefs.glasses.current.src = glasses;
    stickerRefs.crown.current.src = crown;
    stickerRefs.mustache.current.src = mustache;
  }, []);

  // Face detection setup
  useEffect(() => {
    let animationId;

    const setupFaceTracking = async () => {
      const vision = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm",
      );

      faceLandmarkerRef.current = await FaceLandmarker.createFromOptions(
        vision,
        {
          baseOptions: {
            modelAssetPath:
              "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
          },
          runningMode: "VIDEO",
          numFaces: 1,
        },
      );

      detectLoop();
    };

    const detectLoop = () => {
      const video = captureRef.current?.video;

      if (video && video.readyState === 4 && faceLandmarkerRef.current) {
        const results = faceLandmarkerRef.current.detectForVideo(
          video,
          performance.now(),
        );

        if (results.faceLandmarks.length > 0) {
          landmarksRef.current = results.faceLandmarks[0];
        }
      }

      animationId = requestAnimationFrame(detectLoop);
    };

    setupFaceTracking();

    return () => cancelAnimationFrame(animationId);
  }, []);

  // Helper to compute face regions in pixels
  const getFaceRegions = (landmarks, width, height) => {
    const toPx = (p) => ({ x: p.x * width, y: p.y * height });

    // Eyes
    const leftEyeInner = toPx(landmarks[133]); // inner corner
    const leftEyeOuter = toPx(landmarks[33]); // outer corner (center better?)
    const rightEyeInner = toPx(landmarks[362]);
    const rightEyeOuter = toPx(landmarks[263]);
    const leftEyeCenter = toPx(landmarks[468]); // approximate center (left eye)
    const rightEyeCenter = toPx(landmarks[473]); // right eye center

    // Mouth
    const mouthLeft = toPx(landmarks[61]);
    const mouthRight = toPx(landmarks[291]);
    const mouthTop = toPx(landmarks[13]); // upper lip center
    const mouthBottom = toPx(landmarks[14]); // lower lip center

    // Head
    const foreheadTop = toPx(landmarks[10]); // top of forehead
    const chin = toPx(landmarks[152]); // chin tip

    // Nose
    const noseTip = toPx(landmarks[4]);

    // Distances
    const eyeDistance = Math.hypot(
      rightEyeCenter.x - leftEyeCenter.x,
      rightEyeCenter.y - leftEyeCenter.y,
    );
    const mouthWidth = Math.hypot(
      mouthRight.x - mouthLeft.x,
      mouthRight.y - mouthLeft.y,
    );
    const mouthHeight = Math.hypot(
      mouthBottom.y - mouthTop.y,
      mouthBottom.x - mouthTop.x,
    );
    const faceHeight = Math.hypot(
      chin.y - foreheadTop.y,
      chin.x - foreheadTop.x,
    );

    return {
      leftEye: leftEyeCenter,
      rightEye: rightEyeCenter,
      leftEyeOuter,
      leftEyeInner,
      rightEyeOuter,
      rightEyeInner,
      mouthLeft,
      mouthRight,
      mouthTop,
      mouthBottom,
      foreheadTop,
      chin,
      noseTip,
      eyeDistance,
      mouthWidth,
      mouthHeight,
      faceHeight,
    };
  };

  const computeSmileScore = (landmarks, width, height) => {
    if (!landmarks) return 0;
    const getPoint = (idx) => {
      const p = landmarks[idx];
      if (!p || typeof p.x !== "number" || typeof p.y !== "number") return null;
      return { x: p.x * width, y: p.y * height };
    };

    const leftMouth = getPoint(61);
    const rightMouth = getPoint(291);
    const upperLip = getPoint(13);
    const lowerLip = getPoint(14);
    if (!leftMouth || !rightMouth || !upperLip || !lowerLip) return 0;

    const mouthWidth = Math.max(1.0, Math.hypot(rightMouth.x - leftMouth.x, rightMouth.y - leftMouth.y));
    const lipGap = Math.max(0.0, lowerLip.y - upperLip.y);

    let faceRef = width * 0.18;
    const leftEye = getPoint(33);
    const rightEye = getPoint(263);
    if (leftEye && rightEye) {
      faceRef = Math.max(1.0, Math.abs(rightEye.x - leftEye.x));
    }

    const widthRatio = mouthWidth / faceRef;
    const s1 = Math.min(100, Math.max(0, ((widthRatio - 0.52) / 0.38) * 100));
    const s2 = Math.min(100, Math.max(0, ((lipGap / mouthWidth - 0.02) / 0.18) * 100));
    const score = Math.round(0.7 * s1 + 0.3 * s2);
    return Math.min(100, Math.max(0, score));
  };

  // Sticker drawing functions
  const drawCrown = (ctx, landmarks, width, height) => {
    const img = stickerRefs.crown.current;
    if (!img.complete) return;

    const { foreheadTop, leftEye, rightEye, eyeDistance } = getFaceRegions(
      landmarks,
      width,
      height,
    );

    const aspect =
      img.naturalWidth > 0 ? img.naturalHeight / img.naturalWidth : 0.55;
    const crownWidth = eyeDistance * 5;
    const crownHeight = crownWidth * aspect;

    // Center X between eyes; bottom of crown sits on the head
    const centerX = (leftEye.x + rightEye.x) / 2;
    const angle = Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x);

    ctx.save();
    ctx.translate(centerX, foreheadTop.y + crownHeight * 0.25);
    ctx.rotate(angle);
    ctx.drawImage(img, -crownWidth / 2, -crownHeight, crownWidth, crownHeight);
    ctx.restore();
  };

  const drawGlasses = (ctx, landmarks, width, height) => {
    const img = stickerRefs.glasses.current;
    if (!img.complete) return;

    const { leftEye, rightEye, eyeDistance } = getFaceRegions(
      landmarks,
      width,
      height,
    );

    const aspect =
      img.naturalWidth > 0 ? img.naturalHeight / img.naturalWidth : 0.38;
    const glassesWidth = eyeDistance * 2.9;
    const glassesHeight = glassesWidth * aspect;

    const centerX = (leftEye.x + rightEye.x) / 2;
    const centerY = (leftEye.y + rightEye.y) / 2;
    const angle = Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x);

    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.rotate(angle);
    ctx.drawImage(
      img,
      -glassesWidth / 2,
      -glassesHeight / 2,
      glassesWidth,
      glassesHeight,
    );
    ctx.restore();
  };

  const drawMustache = (ctx, landmarks, width, height) => {
    const img = stickerRefs.mustache.current;
    if (!img.complete) return;

    const { noseTip, mouthTop, mouthLeft, mouthRight, mouthWidth } =
      getFaceRegions(landmarks, width, height);

    const aspect =
      img.naturalWidth > 0 ? img.naturalHeight / img.naturalWidth : 0.4;
    const mustacheWidth = mouthWidth * 2.0;
    const mustacheHeight = mustacheWidth * aspect;

    // Place between nose tip and upper lip
    const centerX = (mouthLeft.x + mouthRight.x) / 2;
    const centerY = noseTip.y + (mouthTop.y - noseTip.y) * 0.65;
    const angle = Math.atan2(
      mouthRight.y - mouthLeft.y,
      mouthRight.x - mouthLeft.x,
    );

    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.rotate(angle);
    ctx.drawImage(
      img,
      -mustacheWidth / 2,
      -mustacheHeight / 2,
      mustacheWidth,
      mustacheHeight,
    );
    ctx.restore();
  };

  const STICKER_DRAWERS = {
    glasses: drawGlasses,
    crown: drawCrown,
    mustache: drawMustache,
  };

  // Applies a Snapchat-style skin-smoothing effect onto any canvas context.
  // Blurs the video within the face oval region with feathered edges.
  const applyFaceSmoothing = useCallback(
    (targetCtx, video, landmarks, width, height) => {
      if (!smoothBlurredRef.current)
        smoothBlurredRef.current = document.createElement("canvas");
      if (!smoothMaskRef.current)
        smoothMaskRef.current = document.createElement("canvas");

      const blurred = smoothBlurredRef.current;
      const mask = smoothMaskRef.current;
      blurred.width = width;
      blurred.height = height;
      mask.width = width;
      mask.height = height;

      // Step 1: draw softened/blurred video to offscreen canvas
      const blurCtx = blurred.getContext("2d");
      blurCtx.clearRect(0, 0, width, height);
      // blurCtx.filter = "blur(4px) brightness(1.04) contrast(0.88) saturate(0.96)";
      // blurCtx.filter =
      //   "blur(8px) brightness(1.06) contrast(0.85) saturate(0.95)";
      // blurCtx.drawImage(video, 0, 0, width, height);
      // blurCtx.filter = "none";

      // Strong layered blur
      blurCtx.clearRect(0, 0, width, height);

      // Pass 1
      blurCtx.filter = "blur(8px)";
      blurCtx.drawImage(video, 0, 0, width, height);

      // Pass 2
      blurCtx.filter = "blur(4px) brightness(1.05) contrast(0.9)";
      blurCtx.drawImage(blurred, 0, 0);

      blurCtx.filter = "none";

      // Step 2: draw face oval as a white filled shape with blurred edges (feathered mask)
      const maskCtx = mask.getContext("2d");
      maskCtx.clearRect(0, 0, width, height);
      maskCtx.fillStyle = "white";
      maskCtx.filter = "blur(14px)";
      maskCtx.beginPath();
      FACE_OVAL_INDICES.forEach((idx, i) => {
        const x = landmarks[idx].x * width;
        const y = landmarks[idx].y * height;
        i === 0 ? maskCtx.moveTo(x, y) : maskCtx.lineTo(x, y);
      });
      maskCtx.closePath();
      maskCtx.fill();
      maskCtx.filter = "none";

      // Step 3: use mask to cut the blurred canvas to the face oval only
      blurCtx.globalCompositeOperation = "destination-in";
      blurCtx.drawImage(mask, 0, 0);
      blurCtx.globalCompositeOperation = "source-over";

      // Step 4: composite onto target
      targetCtx.drawImage(blurred, 0, 0);
    },
    [],
  );

  useEffect(() => {
    let animationId;

    const drawLoop = () => {
      const stickerToUse = activeSticker.toLowerCase();
      const video = captureRef.current?.video;
      const canvas = overlayCanvasRef.current;
      const sCanvas = smoothingCanvasRef.current;

      if (video && video.readyState === 4) {
        const width = video.videoWidth;
        const height = video.videoHeight;

        // Smoothing canvas — sits between webcam and sticker overlay
        if (sCanvas) {
          sCanvas.width = width;
          sCanvas.height = height;
          const sCtx = sCanvas.getContext("2d");
          sCtx.clearRect(0, 0, width, height);
          if (smoothingEnabledRef.current && landmarksRef.current) {
            applyFaceSmoothing(
              sCtx,
              video,
              landmarksRef.current,
              width,
              height,
            );
          }
        }

        // Sticker overlay canvas
        if (canvas && landmarksRef.current) {
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.clearRect(0, 0, width, height);

          if (STICKER_DRAWERS[stickerToUse]) {
            STICKER_DRAWERS[stickerToUse](
              ctx,
              landmarksRef.current,
              width,
              height,
            );
          }
        }
      }

      animationId = requestAnimationFrame(drawLoop);
    };

    drawLoop();

    return () => cancelAnimationFrame(animationId);
  }, [activeSticker, applyFaceSmoothing]);

  const retake = () => {
    setImageSrc(null);
    setCanCapture(true);
  };

  // Capture photo (includes sticker and filter)
  const capture = useCallback(async () => {
    const video = captureRef.current?.video;
    const canvas = canvasRef.current;

    if (!video || !canvas) return;

    setCanCapture(false);

    const width = video.videoWidth;
    const height = video.videoHeight;

    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");
    ctx.filter = filterStyles[activeFilter]; // apply selected filter
    ctx.drawImage(video, 0, 0, width, height);
    ctx.filter = "none";

    // Apply face smoothing before stickers so stickers render on top
    if (smoothingEnabled && landmarksRef.current) {
      applyFaceSmoothing(ctx, video, landmarksRef.current, width, height);
    }

    if (landmarksRef.current && STICKER_DRAWERS[activeSticker]) {
      STICKER_DRAWERS[activeSticker](ctx, landmarksRef.current, width, height);
    }

    const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
    setImageSrc(dataUrl);

    const res = await capturePhoto(
      dataUrl,
      backendFilters[activeFilter],
      chosenBackgroundName,
    );

    if (res.success) {
      const a = document.createElement("a");
      a.href = `${API_BASE_URL}/download/${res.photo_id}`;
      a.download = `colgate_${res.photo_id}.jpg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }

    alert("Photo captured successfully");
    retake();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeFilter,
    activeSticker,
    chosenBackgroundName,
    smoothingEnabled,
    applyFaceSmoothing,
  ]);

  const handleStatsUpdate = async () => {
    const res = await fetchStats();
    setTotalAttempts(res.attempts);
    setHighestScore(res.highest_score);
  };

  useEffect(() => {
    let isRunning = true;

    const greetRes = async () => {
      await greet();
    };

    greetRes();

    const analyzeLoop = async () => {
      if (!isRunning) return;

      const image = captureRef.current?.getScreenshot({
        width: 320,
        height: 240,
      });

      if (image) {
        try {
          const res = await analyzeFrame(image);
          const localScore = computeSmileScore(landmarksRef.current, 320, 240);
          const displayedScore = Math.max(res.smile_score || 0, localScore);

          setCaptureMessage(res.message);
          setProgress(displayedScore);
          // Enable capture if backend says so OR local score is high enough
          setCanCapture(res.can_capture || displayedScore >= 60);

          if (res.error) {
            setGuideText("⚠️ " + res.error);
          } else {
            const faceDetected =
              res.quality_checks?.face_detected || Boolean(landmarksRef.current);

            if (!faceDetected) {
              setGuideText("👤 Position your face");
            } else if (!res.quality_checks?.centered) {
              setGuideText("↔️ Center your face");
            } else if (!res.quality_checks?.head_straight) {
              setGuideText("📏 Keep head straight");
            } else if (displayedScore < 60) {
              setGuideText("😊 Smile wider!");
            } else {
              setGuideText("✨ Perfect! Tap to capture");
            }
          }
        } catch {
          // swallow errors so the loop always continues
          // Fall back to local score only when backend fails
          const localScore = computeSmileScore(landmarksRef.current, 320, 240);
          setProgress(localScore);
          setCanCapture(localScore >= 60);
          if (localScore >= 60) {
            setGuideText("✨ Perfect! Tap to capture");
          } else {
            setGuideText("😊 Smile wider!");
          }
        }
      }

      requestAnimationFrame(analyzeLoop);
    };

    requestAnimationFrame(analyzeLoop);

    return () => {
      isRunning = false;
    };
  }, []);

  return (
    <div className="w-screen h-screen relative overflow-hidden">
      <canvas ref={canvasRef} className="hidden" />
      <CameraSection
        flash={flash}
        camera={camera}
        captureRef={captureRef}
        imageSrc={imageSrc}
        activeFilter={activeFilter}
        filterStyles={filterStyles}
        progress={progress}
        guideText={guideText}
        totalAttempts={totalAttempts}
        highestScore={highestScore}
        setChosenBackgroundName={setChosenBackgroundName}
        overlayCanvasRef={overlayCanvasRef}
        smoothingCanvasRef={smoothingCanvasRef}
      />
      <EffectListSection
        setActiveFilter={setActiveFilter}
        activeFilter={activeFilter}
        setActiveSticker={setActiveSticker}
        activeSticker={activeSticker}
        smoothingEnabled={smoothingEnabled}
        setSmoothingEnabled={setSmoothingEnabled}
      />
      <ShutterSection
        flash={flash}
        setFlash={setFlash}
        setCamera={setCamera}
        camera={camera}
        capture={capture}
        canCapture={canCapture}
      />
    </div>
  );
}

export default Home;
