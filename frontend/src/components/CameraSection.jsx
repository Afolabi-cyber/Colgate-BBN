import { useEffect, useRef } from "react";
import Webcam from "react-webcam";
import { IoIosFlash, IoIosFlashOff } from "react-icons/io";
import { IoCameraReverse } from "react-icons/io5";

export default function CameraSection({
  flash, setFlash, camera, setCamera,
  captureRef, activeFilter, filterStyles,
  progress, guideText, overlayCanvasRef, smoothingCanvasRef,
  onCameraError,
}) {
  const isBackCamera = camera === "environment";
  const scorePct = Math.min(100, Math.max(0, progress));
  const R = 17;
  const C = 2 * Math.PI * R;

  // Camera constraints — deliberately modest. A previous version asked
  // for up to 4K (width ideal 3840, height ideal 2160) with a HARD
  // MINIMUM of 1280x720 and up to 60fps. Most laptop built-in webcams
  // can't hit that, and when a driver can't cleanly negotiate an
  // aggressive min/ideal/max combination like that, "AbortError: Timeout
  // starting video source" — the browser giving up waiting for the
  // driver — is a well-documented real-world failure mode. This is
  // "ideal" preferences only, no hard min/max, so it degrades gracefully
  // to whatever the actual hardware supports instead of failing outright.
  const videoConstraints = {
    width: { ideal: 1920 },
    height: { ideal: 1080 },
    aspectRatio: 16 / 9,
    frameRate: { ideal: 30 },
    facingMode: { ideal: camera },
  };

  useEffect(() => {
    const stream = captureRef.current?.stream;
    if (!stream) return;
    const track = stream.getVideoTracks()[0];
    track?.applyConstraints({ advanced: [{ torch: flash }] }).catch(() => { });
  }, [flash, captureRef, camera]);

  // Once the stream is live, try to squeeze out the sharpest settings
  // the hardware supports (not all browsers expose these — fails silently)
  const applyMaxQualityConstraints = () => {
    const stream = captureRef.current?.stream;
    const track = stream?.getVideoTracks()?.[0];
    if (!track) return;

    const caps = track.getCapabilities?.();
    if (!caps) return;

    const advanced = {};
    if (caps.sharpness) {
      advanced.sharpness = caps.sharpness.max;
    }
    if (caps.focusMode?.includes("continuous")) {
      advanced.focusMode = "continuous";
    }
    if (caps.exposureMode?.includes("continuous")) {
      advanced.exposureMode = "continuous";
    }
    if (caps.whiteBalanceMode?.includes("continuous")) {
      advanced.whiteBalanceMode = "continuous";
    }
    if (Object.keys(advanced).length) {
      track.applyConstraints({ advanced: [advanced] }).catch(() => { });
    }
  };

  // Keep overlay canvases pixel-perfect on retina/high-DPI screens
  useEffect(() => {
    const setupCanvas = (canvasRef) => {
      const canvas = canvasRef?.current;
      if (!canvas) return;
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;

      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.scale(dpr, dpr);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
      }
    };

    setupCanvas(overlayCanvasRef);
    setupCanvas(smoothingCanvasRef);

    const handleResize = () => {
      setupCanvas(overlayCanvasRef);
      setupCanvas(smoothingCanvasRef);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [overlayCanvasRef, smoothingCanvasRef]);

  // Score color — red → orange → green
  const scoreColor =
    scorePct >= 80 ? "#22c55e" : scorePct >= 50 ? "#f97316" : "#E30000";

  const guideEmoji =
    scorePct >= 80 ? "✨" : scorePct >= 50 ? "😊" : "👤";

  // Perceptual sharpening — the same trick Snapchat/IG use on live video:
  // real unsharp-masking per frame is too expensive, so a slight contrast +
  // saturation lift makes edges read as "crisper" without any blur.
  const sharpenLayer =
    "contrast(1.12) saturate(1.15) brightness(1.02)";

  const baseFilter =
    typeof filterStyles === "object" && !Array.isArray(filterStyles)
      ? filterStyles[activeFilter] || "none"
      : filterStyles[activeFilter] || "none";

  const combinedFilter =
    baseFilter === "none" ? sharpenLayer : `${baseFilter} ${sharpenLayer}`;

  return (
    <div className="absolute inset-0 overflow-hidden bg-black">
      {/* Full-bleed webcam */}
      <Webcam
        audio={false}
        ref={captureRef}
        screenshotFormat="image/jpeg"
        screenshotQuality={1}
        videoConstraints={videoConstraints}
        mirrored={camera === "user"}
        className="absolute inset-0 w-full h-full object-cover"
        style={{
          filter: combinedFilter,
          imageRendering: "auto",
          WebkitBackfaceVisibility: "hidden",
          backfaceVisibility: "hidden",
          transform: "translateZ(0)",
        }}
        onUserMediaError={(err) => {
          // This is the ONLY place the camera stream is requested now (see
          // the cameraKey/restartCamera comment in App.jsx) — so this is
          // also the only place a real camera error can originate from.
          // Previously this only logged to console and never told App.jsx
          // anything went wrong, so the "camera access denied" / "no
          // camera found" error screen never actually triggered from a
          // real webcam failure.
          console.error("Webcam error:", err);
          if (onCameraError) onCameraError(err);
        }}
        onUserMedia={() => {
          applyMaxQualityConstraints();
          if (flash && captureRef.current?.stream) {
            captureRef.current.stream
              .getVideoTracks()[0]
              ?.applyConstraints({ advanced: [{ torch: true }] })
              .catch(() => { });
          }
        }}
      />

      {/* Smoothing canvas overlay (if active) */}
      {smoothingCanvasRef && (
        <canvas
          ref={smoothingCanvasRef}
          className="absolute inset-0 w-full h-full pointer-events-none"
          style={{ zIndex: 9 }}
        />
      )}

      {/* AR sticker overlay */}
      <canvas
        ref={overlayCanvasRef}
        className="absolute inset-0 w-full h-full pointer-events-none"
        style={{ zIndex: 10 }}
      />

      {/* Top gradient scrim */}
      <div
        className="absolute top-0 inset-x-0 h-32 pointer-events-none"
        style={{
          background: "linear-gradient(to bottom, rgba(0,0,0,0.65) 0%, transparent 100%)",
          zIndex: 15,
        }}
      />

      {/* Top bar floating navigation */}
      <div className="absolute top-0 inset-x-0 flex items-center justify-between px-5 pt-6" style={{ zIndex: 20 }}>
        {/* Score circular badge (Left) */}
        <div className="relative w-13 h-13 rounded-full flex items-center justify-center bg-black/55 backdrop-blur-md border border-white/15 shadow-lg">
          {scorePct >= 80 && (
            <div
              className="absolute inset-0 rounded-full"
              style={{
                border: `2px solid ${scoreColor}`,
                animation: "pulseRing 1.5s ease-out infinite",
              }}
            />
          )}
          <svg viewBox="0 0 40 40" className="absolute inset-0 w-full h-full -rotate-90">
            <circle cx="20" cy="20" r={R} fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="2.5" />
            <circle
              cx="20" cy="20" r={R} fill="none"
              stroke={scoreColor}
              strokeWidth="3" strokeLinecap="round"
              strokeDasharray={C}
              strokeDashoffset={C * (1 - scorePct / 100)}
              style={{ transition: "stroke-dashoffset 0.4s ease, stroke 0.4s ease" }}
            />
          </svg>
          <div className="flex flex-col items-center justify-center z-10 select-none">
            <span className="text-white font-extrabold text-sm leading-none tracking-tight">
              {Math.round(scorePct)}
            </span>
            <span className="text-white/70 font-semibold tracking-wider leading-none mt-0.5" style={{ fontSize: 7 }}>
              SCORE
            </span>
          </div>
        </div>
        <div><img src="/colgateRedLogo.png" alt="Colgate" style={{ height: "54px" }} /></div>

        {/* Top Right Circular Controls */}
        <div className="flex items-center gap-3">
          {/* Flash toggle */}
          <button
            className={`w-11 h-11 rounded-full flex items-center justify-center transition-all active:scale-90 bg-black/55 backdrop-blur-md border border-white/15 shadow-lg text-white
              ${isBackCamera ? "opacity-100 cursor-pointer hover:bg-black/70" : "opacity-40 cursor-not-allowed"}`}
            onClick={() => isBackCamera && setFlash(!flash)}
            disabled={!isBackCamera}
            aria-label={flash ? "Turn flash off" : "Turn flash on"}
          >
            {flash
              ? <IoIosFlash className="text-xl text-yellow-300" />
              : <IoIosFlashOff className="text-xl text-white" />
            }
          </button>
        </div>
      </div>

      {/* Guide text pill */}
      {guideText && (
        <div
          className="absolute top-22 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-black/60 backdrop-blur-md border border-white/15 shadow-lg"
          style={{ zIndex: 20, animation: "fadeIn 0.3s ease" }}
        >
          <span className="text-white text-xs font-medium tracking-wide flex items-center gap-1.5">
            <span>{guideEmoji}</span>
            <span>{guideText}</span>
          </span>
        </div>
      )}
    </div>
  );
}