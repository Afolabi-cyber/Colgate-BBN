import { useState } from "react";
import { IoCamera, IoCameraReverse } from "react-icons/io5";
import SnapchatCarousel from "./SnapchatCarousel";
import {
  eyepatchMascot,
  garland,
  helmet,
  charcoalGlasses,
} from "../utils/images";

const FILTERS = [
  { id: "none", label: "None", color: "#ffffff", isWhite: true },
  { id: "warm", label: "Warm", color: "linear-gradient(135deg, #f97316, #fb923c)" },
  { id: "glow", label: "Sepia", color: "linear-gradient(135deg, #d97706, #b45309)" },
  { id: "rose", label: "Rose", color: "linear-gradient(135deg, #f9a8d4, #fb7185)" },
  { id: "mint", label: "Mint", color: "linear-gradient(135deg, #4ade80, #22c55e)" },
  { id: "dream", label: "Dream", color: "linear-gradient(135deg, #818cf8, #a78bfa)" },
  { id: "neon", label: "Neon", color: "linear-gradient(135deg, #0ea5e9, #a855f7)" },
  { id: "vintage", label: "Vintage", color: "linear-gradient(135deg, #fde68a, #fbbf24)" },
  { id: "bw", label: "Noir", color: "linear-gradient(135deg, #475569, #1e293b)" },
  { id: "vibrant", label: "Cool", color: "linear-gradient(135deg, #3b82f6, #06b6d4)" },
  { id: "bright", label: "Bright", color: "linear-gradient(135deg, #fde047, #eab308)" },
  { id: "natural", label: "Natural", color: "linear-gradient(135deg, #4ade80, #16a34a)" },
];

const VIBES = [
  { id: "none", label: "None", icon: "◯", color: "#ffffff" },
  { id: "beautybaddie", label: "Beauty Baddie", icon: eyepatchMascot, isImg: true, color: "linear-gradient(135deg,#ff9a9e,#fecfef)" },
  { id: "garlandslay", label: "Fresh Aura", icon: garland, isImg: true, color: "linear-gradient(135deg,#86efac,#16a34a)" },
  { id: "twentyfourlocked", label: "24Hrs Locked In", icon: helmet, isImg: true, color: "linear-gradient(135deg,#a78bfa,#7c3aed)" },
  { id: "charcoalsavage", label: "Dark Drip", icon: charcoalGlasses, isImg: true, color: "linear-gradient(135deg, #F3F4F6, #D1D5DB)" },
  { id: "sparkledrip", label: "Glow Up", icon: "✨", color: "linear-gradient(135deg,#fce38a,#f38181)" },
];

const CATEGORIES = [
  { id: "filters", label: "FILTERS" },
  { id: "vibes", label: "VIBES" },
];

export default function LensTray({
  activeFilter,
  setActiveFilter,
  activeSticker,
  setActiveSticker,
  camera,
  setCamera,
  capture,
  canCapture = true,
}) {
  const [cat, setCat] = useState("filters");

  const isFilterTab = cat === "filters";
  const items = isFilterTab ? FILTERS : VIBES;
  const activeId = isFilterTab ? activeFilter : activeSticker;

  const orderedItems = [...items].sort((item, other) => {
    if (item.id === "none") return -1;
    if (other.id === "none") return 1;
    return 0;
  });

  const handleSelect = (id) => {
    if (isFilterTab) {
      setActiveFilter(id);
    } else {
      setActiveSticker(id);
    }
  };

  return (
    <div className="w-full flex flex-col items-center bg-transparent pt-2 pb-0">
      {/* Snapchat-style Carousel */}
      <SnapchatCarousel
        items={orderedItems}
        activeId={activeId}
        onSelect={handleSelect}
        onConfirm={capture}
        isFilterMode={isFilterTab}
      />

      {/* Bottom Navigation Bar */}
      <div className="w-full h-16 bg-black px-6 py-10 flex items-center justify-between shadow-2xl relative border-t border-white/10">
        {/* Centered Category Tabs (FILTERS / EFFECTS) */}
        <div className="absolute left-1/2 -translate-x-1/2 flex items-center gap-6 z-20">
          {CATEGORIES.map((c) => {
            const isActive = cat === c.id;
            return (
              <button
                key={c.id}
                onClick={() => setCat(c.id)}
                className="focus:outline-none  transition-colors duration-200 cursor-pointer"
              >
                <span
                  className={`text-xs  font-extrabold tracking-widest uppercase transition-colors ${isActive ? "text-amber-400" : "text-gray-400 hover:text-white/80"
                    }`}
                  style={{ color: isActive ? "#EAB308" : "#9CA3AF" }}
                >
                  {c.label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Right Side: Camera Flip + Capture */}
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