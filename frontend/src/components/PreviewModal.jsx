import { useState, useRef } from "react";
import { IoArrowBack, IoDownloadOutline, IoShareSocialOutline } from "react-icons/io5";

export default function PreviewModal({
  photoUrl,
  localUrl,
  quote,
  smileScore = 0,
  onSave,
  onShare,
  onRetake,
  aiLoading = false,
  aiApplied = false,
  aiError = null,
  loadingLabel = "Enhancing your smile…",
  rejected = false,
  rejectedMessage = "",
}) {
  // photoUrl is the REAL final photo — background swap, quote, and score
  // badge are all applied server-side. localUrl is just the raw
  // client-side capture (post-AI-enhancement, but with no background
  // compositing at all) — it exists only as a placeholder to show while
  // photoUrl is still being generated, or as a fallback if that call
  // failed outright. Previously this was backwards (localUrl always won
  // when present, which was basically always), so the preview never
  // actually showed the background-swapped photo even when the server
  // had generated it correctly.
  const displaySrc = photoUrl || localUrl || null;

  const [imageLoaded, setImageLoaded] = useState(!!localUrl);
  const [imageError, setImageError] = useState(null);

  // Reset the loaded/error state synchronously during render (not in a
  // useEffect) whenever the actual displayed source changes. This is the
  // fix for a real bug: the previous version did this reset in a
  // useEffect keyed on `photoUrl` alone, which runs AFTER the new <img>
  // is committed to the DOM. Since a base64 data URI decodes almost
  // instantly (no network round-trip), `onLoad` could fire and set
  // imageLoaded=true, and then this effect would run moments later and
  // reset it straight back to false — permanently hiding an image that
  // had already loaded successfully. Confirmed via devtools: the <img>
  // had naturalWidth=864 and complete=true (fully loaded) while opacity
  // was still 0 (imageLoaded stuck false). Doing the reset here, during
  // render, means it always happens *before* the new src is committed to
  // the DOM, so there's no window left for onLoad to fire and then get
  // clobbered.
  const prevDisplaySrcRef = useRef(displaySrc);
  if (displaySrc !== prevDisplaySrcRef.current) {
    prevDisplaySrcRef.current = displaySrc;
    setImageLoaded(false);
    setImageError(null);
  }

  const scoreColor = smileScore >= 80 ? "#22c55e" : smileScore >= 60 ? "#f97316" : "#E30000";
  const scoreLabel =
    smileScore >= 90 ? "Perfect Smile! 🌟" :
      smileScore >= 80 ? "Amazing Smile! ✨" :
        smileScore >= 70 ? "Great Smile! 😊" :
          smileScore >= 60 ? "Good Smile! 👍" : "Nice Try! 💪";

  const activeFilter = null;

  if (rejected) {
    return (
      <div className="absolute inset-0 z-40 bg-black flex flex-col items-center justify-center overflow-hidden animate-fade-in select-none px-6">
        <div className="flex flex-col items-center gap-4 text-center max-w-xs">
          <div className="w-16 h-16 rounded-full bg-rose-950/60 border border-rose-400/30 flex items-center justify-center text-3xl">
            🦷
          </div>
          <span className="text-white font-extrabold text-lg leading-snug">
            Colgate toothpaste not detected
          </span>
          <span className="text-white/60 text-sm leading-snug">
            {rejectedMessage || "Hold your Colgate toothpaste up so it's clearly visible, then try again."}
          </span>
          <button
            onClick={onRetake}
            className="mt-2 w-full h-12 rounded-xl bg-white text-black font-extrabold text-sm shadow-xl flex items-center justify-center hover:shadow-2xl active:scale-95 transition cursor-pointer"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="absolute inset-0 z-40 bg-black flex flex-col justify-between overflow-hidden animate-fade-in select-none">
      {/* Header Bar */}
      <div className="absolute top-0 inset-x-0 z-20 flex items-center justify-between px-5 pt-6 pb-4 bg-gradient-to-b from-black/80 via-black/40 to-transparent pointer-events-auto">
        <button
          onClick={onRetake}
          disabled={aiLoading}
          aria-label="Retake photo"
          className="w-11 h-11 rounded-full bg-black/60 backdrop-blur-md border border-white/15 shadow-lg flex items-center justify-center text-white active:scale-90 transition-all hover:bg-black/80 cursor-pointer"
        >
          <IoArrowBack className="text-xl text-white" />
        </button>

        {smileScore > 0 && (
          <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-black/60 backdrop-blur-md border border-white/15 shadow-lg">
            <span className="font-extrabold text-white text-xs">{smileScore}%</span>
            <span className="text-xs font-semibold" style={{ color: scoreColor }}>
              {scoreLabel}
            </span>
          </div>
        )}

        <div className="w-11" />
      </div>

      {/* Main Captured Photo Display */}
      <div className="relative flex-1 w-full h-full bg-black flex items-center justify-center overflow-hidden">
        {(!imageLoaded && !displaySrc) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
            <div className="flex gap-1.5">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="w-2 h-2 rounded-full bg-white/50 animate-bounce"
                  style={{ animationDelay: `${i * 0.15}s` }}
                />
              ))}
            </div>
            <span className="text-white/50 text-xs font-medium">
              {aiLoading ? loadingLabel : "Preparing photo…"}
            </span>
          </div>
        )}

        {displaySrc && (
          <img
            src={displaySrc}
            alt="Your captured smile"
            onLoad={() => {
              setImageLoaded(true);
              setImageError(null);
            }}
            onError={(e) => {
              // Don't leave the UI stuck forever on a failed image — this is
              // what was causing the black screen AND the permanently
              // disabled Save/Share buttons (both are gated on
              // `imageLoaded`, which previously only ever got set by
              // onLoad — if the image never loaded, nothing else recovered).
              const failedSrc = e.target?.src || "";
              console.error(
                "[PreviewModal] Image failed to load.",
                "src length:", failedSrc.length,
                "src prefix:", failedSrc.slice(0, 80)
              );
              setImageError("Couldn't display the photo, but you can still save it.");
              setImageLoaded(true);
            }}
            className={`absolute inset-0 w-full h-full object-contain transition-opacity duration-300 ${imageLoaded ? "opacity-100" : "opacity-0"}`}
            style={{ filter: aiLoading ? "blur(4px)" : "none" }}
          />
        )}

        {/* Image Load Failure Notice */}
        {imageError && imageLoaded && !aiLoading && (
          <div className="absolute top-32 left-5 right-5 z-20 flex items-start gap-2 px-3 py-2 rounded-2xl bg-amber-950/80 backdrop-blur-md border border-amber-400/30 shadow-lg">
            <span className="text-xs mt-0.5">⚠️</span>
            <span className="font-medium text-xs text-amber-100 leading-snug">
              {imageError}
            </span>
          </div>
        )}

        {/* AI Loading Overlay */}
        {aiLoading && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 backdrop-blur-md">
            <div className="flex flex-col items-center gap-3 text-center px-6">
              <div className="relative w-14 h-14">
                <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-purple-400 border-r-purple-400 animate-spin" />
                <div className="absolute inset-0 flex items-center justify-center text-xl">🪄</div>
              </div>
              <span className="text-white font-bold text-sm">{loadingLabel}</span>
            </div>
          </div>
        )}

        {/* AI Applied Badge */}
        {aiApplied && imageLoaded && !aiLoading && (
          <div className="absolute top-20 left-5 z-20 flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/70 backdrop-blur-md border border-white/20 shadow-lg">
            <span className="text-xs">🪄</span>
            <span className="font-semibold text-xs text-white">AI Enhanced</span>
          </div>
        )}

        {/* AI Failure Notice — surfaces *why* enhancement didn't apply instead
            of silently showing the unenhanced photo with no explanation. */}
        {!aiApplied && !aiLoading && aiError && imageLoaded && (
          <div className="absolute top-20 left-5 right-5 z-20 flex items-start gap-2 px-3 py-2 rounded-2xl bg-rose-950/80 backdrop-blur-md border border-rose-400/30 shadow-lg">
            <span className="text-xs mt-0.5">⚠️</span>
            <span className="font-medium text-xs text-rose-100 leading-snug">
              AI enhancement wasn't applied: {aiError}
            </span>
          </div>
        )}
      </div>


      {/* Bottom Action Controls (Retake & Download/Save) - polished UI */}
      <div className="absolute bottom-0 inset-x-0 z-30 pt-10 pb-2 bg-gradient-to-t from-black/70 via-black/30 to-transparent flex items-center justify-center">
        <div
          className="w-full max-w-3xl mx-auto px-4 flex items-center gap-3"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}
        >
          <button
            onClick={onRetake}
            disabled={aiLoading}
            className="flex-none w-28 cursor-pointer  h-11 rounded-xl bg-gray-800/80 text-white font-bold text-sm flex items-center justify-center gap-2 hover:bg-gray-700 active:scale-95 transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Retake
          </button>

          <button
            onClick={onSave}
            disabled={!imageLoaded || aiLoading}
            className="flex-1 h-11  cursor-pointer rounded-xl bg-white text-black font-extrabold text-sm shadow-xl flex items-center justify-center gap-3 hover:shadow-2xl active:scale-95 transition disabled:opacity-50 disabled:cursor-not-allowed"
            aria-label="Save photo"
          >
            <IoDownloadOutline className="text-lg text-black" />
            Save
          </button>

          {onShare && (
            <button
              onClick={onShare}
              disabled={!imageLoaded || aiLoading}
              className="flex-none cursor-pointer  w-28 h-11 rounded-xl bg-red-600 text-white font-extrabold text-sm flex items-center justify-center gap-2 hover:bg-red-700 active:scale-95 transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <IoShareSocialOutline className="text-lg" />
              Share
            </button>
          )}
        </div>
      </div>
    </div>
  );
}