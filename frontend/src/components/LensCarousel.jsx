import React, { useRef, useEffect } from "react";

const LENSES = [
    { id: "hearts", label: "Hearts", filter: "glow", sticker: "hearts", icon: "❤️", category: "For you" },
    { id: "lovesmile", label: "Love", filter: "warm", sticker: "lovesmile", icon: "😍", category: "For you" },
    { id: "king", label: "King", filter: "glow", sticker: "crown", icon: "👑", category: "Aesthetic" },
    { id: "nature", label: "Nature", filter: "natural", sticker: "none", background: "waves", icon: "🌳", category: "Aesthetic" },
    { id: "star", label: "Star", filter: "vibrant", sticker: "glasses", icon: "🕶️", category: "Gems" },
    { id: "gent", label: "Gent", filter: "natural", sticker: "mustache", icon: "👨", category: "Gems" },
];

function LensCarousel({ activeLensIndex, setActiveLensIndex, capture, canCapture }) {
    const scrollRef = useRef(null);

    const handleScroll = () => {
        if (!scrollRef.current) return;
        const scrollLeft = scrollRef.current.scrollLeft;
        const itemWidth = 80; // Approximate width of a lens icon item
        const newIndex = Math.round(scrollLeft / itemWidth);
        if (newIndex !== activeLensIndex && newIndex >= 0 && newIndex < LENSES.length) {
            setActiveLensIndex(newIndex);
        }
    };

    const scrollToLens = (index) => {
        if (!scrollRef.current) return;
        scrollRef.current.scrollTo({
            left: index * 80,
            behavior: "smooth",
        });
    };

    useEffect(() => {
        scrollToLens(activeLensIndex);
    }, [activeLensIndex]);

    return (
        <div className="w-full flex flex-col items-center bg-transparent pb-8 pt-2">
            {/* Category Tabs */}
            <div className="flex gap-4 mb-4">
                {["For you", "Aesthetic", "Gems"].map((cat) => (
                    <span
                        key={cat}
                        className={`text-xs font-bold uppercase tracking-wider transition-opacity ${LENSES[activeLensIndex].category === cat ? "text-white opacity-100" : "text-white/50"
                            }`}
                    >
                        {cat}
                    </span>
                ))}
            </div>

            {/* Lens Carousel */}
            <div className="relative w-full h-24 flex items-center justify-center">
                {/* Center Ring (Target) */}
                <div className="absolute w-20 h-20 rounded-full border-[3px] border-white z-20 pointer-events-none" />

                <div
                    ref={scrollRef}
                    onScroll={handleScroll}
                    className="flex items-center overflow-x-auto no-scrollbar snap-x snap-mandatory w-full h-full px-[calc(50%-40px)]"
                    style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                >
                    {LENSES.map((lens, index) => {
                        const isActive = index === activeLensIndex;
                        return (
                            <div
                                key={lens.id}
                                onClick={() => scrollToLens(index)}
                                className="flex-shrink-0 w-20 h-20 flex items-center justify-center snap-center cursor-pointer transition-all duration-300"
                                style={{
                                    transform: isActive ? "scale(1)" : "scale(0.7)",
                                    opacity: isActive ? 1 : 0.4,
                                }}
                            >
                                <div className={`w-16 h-16 rounded-full flex items-center justify-center text-3xl shadow-lg border-2 border-white/20 bg-white/10 backdrop-blur-md`}>
                                    {lens.icon}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* Capture Button (Transparent Overlay on selected lens) */}
            <button
                disabled={!canCapture}
                onClick={capture}
                className={`absolute bottom-8 w-20 h-20 z-30 rounded-full cursor-pointer transition-opacity ${canCapture ? "opacity-100" : "opacity-0 pointer-events-none"
                    }`}
                aria-label="Capture"
            />
        </div>
    );
}

export { LensCarousel, LENSES };
export default LensCarousel;
