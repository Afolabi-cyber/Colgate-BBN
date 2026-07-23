import React, { useRef, useEffect, useCallback } from "react";

export default function SnapchatCarousel({
  items,
  activeId,
  onSelect,
  isFilterMode = false,
  onConfirm,
}) {
  const scrollRef = useRef(null);
  const itemRefs = useRef([]);
  const scrollTimeoutRef = useRef(null);

  const orderedItems = [...items].sort((a, b) => {
    if (a.id === "none") return -1;
    if (b.id === "none") return 1;
    return 0;
  });

  const activeIndex = Math.max(0, orderedItems.findIndex((it) => it.id === activeId));
  const activeItem = orderedItems[activeIndex] || orderedItems[0];
  const activeItemId = activeItem?.id || "none";

  const scrollToItem = useCallback((index, smooth = true) => {
    const node = itemRefs.current[index];
    const container = scrollRef.current;
    if (!node || !container) return;

    const containerWidth = container.clientWidth || window.innerWidth;
    const nodeWidth = node.offsetWidth || 60;
    const targetLeft = Math.max(0, node.offsetLeft - (containerWidth / 2 - nodeWidth / 2));

    container.scrollTo({
      left: targetLeft,
      behavior: smooth ? "smooth" : "auto",
    });
  }, []);

  useEffect(() => {
    const targetIndex = activeIndex >= 0 ? activeIndex : 0;
    const timer = window.setTimeout(() => scrollToItem(targetIndex, false), 20);
    return () => window.clearTimeout(timer);
  }, [activeId, activeIndex, scrollToItem]);

  const handleScroll = () => {
    if (!scrollRef.current) return;
    if (scrollTimeoutRef.current) window.clearTimeout(scrollTimeoutRef.current);

    scrollTimeoutRef.current = window.setTimeout(() => {
      const container = scrollRef.current;
      if (!container) return;

      const containerCenter = container.scrollLeft + container.clientWidth / 2;
      let closestIndex = 0;
      let closestDistance = Number.POSITIVE_INFINITY;

      orderedItems.forEach((item, index) => {
        const node = itemRefs.current[index];
        if (!node) return;
        const nodeCenter = node.offsetLeft + node.offsetWidth / 2;
        const distance = Math.abs(nodeCenter - containerCenter);
        if (distance < closestDistance) {
          closestDistance = distance;
          closestIndex = index;
        }
      });

      const selectedItem = orderedItems[closestIndex];
      if (selectedItem && selectedItem.id !== activeItemId) {
        onSelect(selectedItem.id);
      }
    }, 80);
  };

  const handleItemTap = (item, index) => {
    const wasActive = item.id === activeItemId;
    // Always select (keeps state in sync)
    onSelect(item.id);
    scrollToItem(index, true);

    // If the user tapped the already-active item, treat as confirm/shutter
    if (wasActive && typeof onConfirm === "function") {
      // allow a short delay for the UI to center the item
      setTimeout(() => onConfirm(), 180);
    }
  };

  return (
    <div className="w-full flex flex-col items-center select-none">
      <div className="mb-3 z-20">
        <div className="px-3 py-2 rounded-full bg-black/75 backdrop-blur-md border border-white/15 shadow-xl transition-all duration-200">
          <span className="text-white  text-xs  font-semibold tracking-wide">
            {activeItem?.label || "None"}
          </span>
        </div>
      </div>

      <div className="relative w-full h-24 flex items-center justify-center overflow-hidden">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="flex items-center gap-4 overflow-x-auto no-scrollbar w-full h-full py-2 scroll-smooth"
          style={{
            paddingLeft: "calc(50% - 30px)",
            paddingRight: "calc(50% - 30px)",
            scrollbarWidth: "none",
            msOverflowStyle: "none",
            WebkitOverflowScrolling: "touch",
            scrollSnapType: "x mandatory",
          }}
        >
          {orderedItems.map((item, index) => {
            const isActive = item.id === activeItemId || (index === 0 && (!activeId || activeId === "none"));

            return (
              <button
                key={item.id}
                ref={(el) => {
                  itemRefs.current[index] = el;
                }}
                onClick={() => handleItemTap(item, index)}
                className="flex-shrink-0  snap-center cursor-pointer focus:outline-none transition-all duration-300"
                style={{
                  width: 60,
                  height: 60,
                  transform: isActive ? "scale(1.1)" : "scale(0.9)",
                  opacity: isActive ? 1 : 0.6,
                  transition: "transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.2s ease",
                }}
              >
                <div
                  className={`w-14 h-14 rounded-full flex items-center justify-center overflow-hidden shadow-lg transition-all duration-200 ${isActive
                    ? "ring-[3.5px] ring-white shadow-2xl"
                    : "border border-white/30 hover:border-white/60"
                    }`}
                  style={{
                    background: item.color || (isFilterMode ? "#ffffff" : "linear-gradient(135deg, rgba(255,255,255,0.06), rgba(255,255,255,0.03))"),
                    backdropFilter: isFilterMode ? "none" : "none",
                    color: "white",
                  }}
                >
                  {!isFilterMode && (
                    item.isImg ? (
                      <img
                        src={item.icon}
                        alt={item.label}
                        className="w-12 h-12 object-contain pointer-events-none"
                        draggable={false}
                      />
                    ) : (
                      <span className="text-2xl drop-shadow">{item.icon}</span>
                    )
                  )}
                  {isFilterMode && item.id === "none" && (
                    <div className="w-full h-full bg-white rounded-full flex items-center justify-center">
                      <span className="text-gray-400 font-bold text-xs">◯</span>
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
