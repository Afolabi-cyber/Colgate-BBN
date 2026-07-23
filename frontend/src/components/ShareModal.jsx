import { useState } from "react";

const SOCIAL_PLATFORMS = [
  {
    id: "webshare",
    label: "Share",
    icon: (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="18" cy="5" r="3" />
        <circle cx="6" cy="12" r="3" />
        <circle cx="18" cy="19" r="3" />
        <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
        <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
      </svg>
    ),
    color: "#475569",
  },
  {
    id: "whatsapp",
    label: "WhatsApp",
    color: "#25D366",
    icon: (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
        <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z" />
        <path d="M12 0C5.373 0 0 5.373 0 12c0 2.126.558 4.119 1.526 5.845L0 24l6.272-1.617A11.955 11.955 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 22c-1.891 0-3.659-.518-5.166-1.416L2 22l1.442-4.738A9.957 9.957 0 012 12C2 6.477 6.477 2 12 2s10 4.477 10 10-4.477 10-10 10z" />
      </svg>
    ),
  },
  {
    id: "facebook",
    label: "Facebook",
    color: "#1877F2",
    icon: (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
        <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
      </svg>
    ),
  },
  {
    id: "twitter",
    label: "X",
    color: "#1DA1F2",
    icon: (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
      </svg>
    ),
  },
  {
    id: "instagram",
    label: "Instagram",
    color: "#E1306C",
    note: "Download & share on Instagram",
    icon: (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
        <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" />
      </svg>
    ),
  },
  {
    id: "tiktok",
    label: "TikTok",
    color: "#010101",
    note: "Download & share on TikTok",
    icon: (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
        <path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-2.88 2.5 2.89 2.89 0 01-2.89-2.89 2.89 2.89 0 012.89-2.89c.28 0 .54.04.79.1V9.01a6.3 6.3 0 00-.79-.05 6.34 6.34 0 00-6.34 6.34 6.34 6.34 0 006.34 6.34 6.34 6.34 0 006.33-6.34V8.69a8.22 8.22 0 004.82 1.55V6.79a4.85 4.85 0 01-1.05-.1z" />
      </svg>
    ),
  },
];

export default function ShareModal({ onCancel, onShare, busy = false }) {
  const [selectedPlatform, setSelectedPlatform] = useState("webshare");

  const handleShare = () => {
    if (busy) return;
    onShare({ platform: selectedPlatform });
  };

  const containerStyle = {
    position: 'absolute',
    inset: 0,
    zIndex: 50,
    display: 'flex',
    alignItems: 'flex-end',
    justifyContent: 'center',
    background: 'rgba(0, 0, 0, 0.78)',
    backdropFilter: 'blur(12px)',
    WebkitBackdropFilter: 'blur(12px)',
  };

  // Fixed to viewport height (not parent height) so it's reliable on mobile,
  // and capped low enough that every element fits with zero scrolling.
  const panelStyle = {
    width: '100%',
    maxWidth: 480,
    height: 'auto',
    maxHeight: '38vh',
    borderRadius: '22px 22px 0 0',
    padding: '14px 16px 12px',
    background: 'linear-gradient(180deg, #141414 0%, #090909 100%)',
    border: '1px solid rgba(255, 255, 255, 0.1)',
    boxShadow: '0 34px 80px rgba(0, 0, 0, 0.45)',
    display: 'flex',
    flexDirection: 'column',
    boxSizing: 'border-box',
    overflow: 'hidden',
  };

  const titleStyle = {
    margin: 0,
    color: '#ffffff',
    fontSize: 16,
    fontWeight: 800,
    lineHeight: 1.1,
  };

  const subtitleStyle = {
    margin: '4px 0 0',
    color: 'rgba(255, 255, 255, 0.72)',
    fontSize: 11,
    lineHeight: 1.3,
  };

  const pillStyle = {
    width: 36,
    height: 4,
    borderRadius: 999,
    background: 'rgba(255, 255, 255, 0.16)',
    margin: '0 auto 10px',
    flexShrink: 0,
  };

  const rowStyle = {
    display: 'flex',
    justifyContent: 'space-between',
    gap: 6,
    marginTop: 12,
  };

  const optionButtonBase = {
    display: 'flex',
    flex: 1,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '6px 2px',
    borderRadius: 12,
    border: '1px solid rgba(255, 255, 255, 0.08)',
    background: 'rgba(255, 255, 255, 0.03)',
    color: '#ffffff',
    cursor: busy ? 'not-allowed' : 'pointer',
    minWidth: 0,
    transition: 'transform 120ms ease, box-shadow 120ms ease, background 120ms ease, border-color 120ms ease',
  };

  const footerStyle = {
    display: 'flex',
    gap: 8,
    marginTop: 10,
    flexShrink: 0,
  };

  const cancelButtonStyle = {
    flex: 1,
    padding: '9px 12px',
    borderRadius: 14,
    border: '1px solid rgba(255, 255, 255, 0.14)',
    background: 'rgba(255, 255, 255, 0.07)',
    color: '#f8fafc',
    fontSize: 12.5,
    fontWeight: 700,
    cursor: busy ? 'not-allowed' : 'pointer',
    opacity: busy ? 0.55 : 1,
  };

  const shareButtonStyle = {
    flex: 1.3,
    padding: '9px 12px',
    borderRadius: 14,
    border: 'none',
    background: 'linear-gradient(90deg, #e11d48 0%, #ef4444 100%)',
    color: '#ffffff',
    fontSize: 12.5,
    fontWeight: 800,
    cursor: busy ? 'not-allowed' : 'pointer',
    opacity: busy ? 0.83 : 1,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  };

  const noteStyle = {
    margin: '6px 0 0',
    color: 'rgba(255, 255, 255, 0.6)',
    fontSize: 9.5,
    textAlign: 'center',
  };

  return (
    <div style={containerStyle} onClick={() => !busy && onCancel()}>
      <div style={panelStyle} onClick={(e) => e.stopPropagation()}>
        <div style={pillStyle} />

        <div style={{ flexShrink: 0 }}>
          <h2 style={titleStyle}>Share your smile 🎉</h2>
          <p style={subtitleStyle}>Pick where you want to share your photo.</p>
        </div>

        <div style={rowStyle}>
          {SOCIAL_PLATFORMS.map((platform) => {
            const selected = selectedPlatform === platform.id;
            return (
              <button
                key={platform.id}
                type="button"
                onClick={() => !busy && setSelectedPlatform(platform.id)}
                disabled={busy}
                aria-pressed={selected}
                title={platform.label}
                style={{
                  ...optionButtonBase,
                  border: selected ? `1.4px solid ${platform.color}` : optionButtonBase.border,
                  background: selected ? `rgba(255, 255, 255, 0.06)` : optionButtonBase.background,
                  boxShadow: selected ? `0 8px 16px ${platform.color}22` : 'none',
                }}
              >
                <div
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 9,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: selected ? platform.color : 'rgba(255, 255, 255, 0.08)',
                  }}
                >
                  <span style={{ color: selected ? '#fff' : platform.color, display: 'flex', lineHeight: 0 }}>{platform.icon}</span>
                </div>
                <span
                  style={{
                    marginTop: 5,
                    fontSize: 9,
                    fontWeight: 700,
                    color: selected ? '#fff' : 'rgba(255, 255, 255, 0.88)',
                    textAlign: 'center',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    maxWidth: '100%',
                  }}
                >
                  {platform.label}
                </span>
              </button>
            );
          })}
        </div>

        {(() => {
          const selected = SOCIAL_PLATFORMS.find((platform) => platform.id === selectedPlatform);
          return selected?.note ? <p style={noteStyle}>ℹ️ {selected.note}</p> : null;
        })()}

        <div style={footerStyle}>
          <button type="button" onClick={() => !busy && onCancel()} disabled={busy} style={cancelButtonStyle}>
            Cancel
          </button>
          <button type="button" onClick={handleShare} disabled={busy} style={shareButtonStyle}>
            {busy ? 'Sharing…' : 'Share 🎉'}
          </button>
        </div>
      </div>
    </div>
  );
}