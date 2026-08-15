import { IoCamera, IoCameraReverse } from "react-icons/io5";
import SnapchatCarousel from "./SnapchatCarousel";
import {
  garland,
  charcoalGlasses,
  ninjaMask,
  bossGlasses,
} from "../utils/images";

const VIBES = [
  { id: "none", label: "None", icon: "◯", color: "#ffffff" },
  { id: "garlandslay", label: "Fresh Aura", icon: garland, isImg: true, color: "linear-gradient(135deg,#86efac,#16a34a)" },
  { id: "charcoalsavage", label: "Dark Drip", icon: charcoalGlasses, isImg: true, color: "linear-gradient(135deg, #F3F4F6, #D1D5DB)" },
  { id: "protectedninja", label: "Protected Ninja", icon: ninjaMask, isImg: true, color: "linear-gradient(135deg,#7f1d1d,#dc2626)" },
  { id: "freshboss", label: "Fresh Boss", icon: bossGlasses, isImg: true, color: "linear-gradient(135deg,#e5e7eb,#9ca3af)" },
];

// The FILTERS tab/category has been removed — the tray now only shows the
// Vibes (sticker/AR overlay) carousel. Color filtering is no longer
// user-selectable from the UI; activeFilter stays at its "none" default
// for the whole session (see App.jsx).
export default function LensTray({
  activeSticker,
  setActiveSticker,
  camera,
  setCamera,
  capture,
  canCapture = true,
}) {
  const orderedItems = [...VIBES].sort((item, other) => {
    if (item.id === "none") return -1;
    if (other.id === "none") return 1;
    return 0;
  });

  const handleSelect = (id) => setActiveSticker(id);

  return (
    <div className="w-full flex flex-col items-center bg-transparent pt-2 pb-0">
      {/* Snapchat-style Carousel — Vibes only */}
      <SnapchatCarousel
        items={orderedItems}
        activeId={activeSticker}
        onSelect={handleSelect}
        onConfirm={capture}
        isFilterMode={false}
      />

      {/* Bottom Navigation Bar */}
      <div className="w-full h-16 bg-black px-6 py-10 flex items-center justify-end shadow-2xl relative border-t border-white/10">
        {/* Camera Flip + Capture */}
        <div className="flex translate-x-4 items-center gap-3">
          <button
            onClick={() => setCamera(camera === "user" ? "environment" : "user")}
            aria-label="Switch camera"
            className={`w-8 h-8 rounded-full flex items-center justify-center transition-all active:scale-90 bg-white  border border-white shadow-lg text-white cursor-pointer hover:bg-white/70 ${canCapture ? "opacity-100" : "opacity-50"}`}
          >
            <IoCameraReverse className="text-xl text-black" />
          </button>

          <button
            onClick={capture}
            disabled={!canCapture}
            aria-label="Take photo"
            className={`w-12 h-12 rounded-full flex items-center justify-center transition-all active:scale-95 bg-gradient-to-br from-amber-400 to-orange-500 border border-white shadow-xl text-black ${canCapture ? "opacity-100" : "opacity-40 cursor-not-allowed"}`}
          >
            <IoCamera className="text-2xl" />
          </button>
        </div>
      </div>
    </div>
  );
}