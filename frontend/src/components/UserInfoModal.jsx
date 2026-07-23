import { useState, useEffect } from "react";

export default function UserInfoModal({ onSubmit }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [touched, setTouched] = useState(false);
  const [focusedField, setFocusedField] = useState(null);
  const [width, setWidth] = useState(window.innerWidth);

  useEffect(() => {
    const handleResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const isMobile = width < 1024; // Standard breakpoint matching desktop/mobile split

  const nameOk = name.trim().length >= 1;
  const phoneDigits = phone.replace(/\D/g, "");
  const phoneOk = phoneDigits.length >= 7 && phoneDigits.length <= 15;
  const emailOk = email.trim() === "" || /^\S+@\S+\.\S+$/.test(email.trim());
  const canSubmit = nameOk && phoneOk && emailOk && consent;

  const handleSubmit = () => {
    setTouched(true);
    if (!canSubmit) return;
    onSubmit({ name: name.trim(), phone: phone.trim(), email: email.trim(), consent: true });
  };


  return (
    <div style={{
      position: "fixed",
      top: 0,
      left: 0,
      width: "100vw",
      height: "100dvh",
      background: "radial-gradient(circle at 85% 20%, #ff1f1f 0%, #D30000 100%)",
      zIndex: 99999,
      display: "flex",
      flexDirection: "column",
      fontFamily: '"Plus Jakarta Sans", "DM Sans", sans-serif',
      color: "white",
      overflowY: isMobile ? "auto" : "hidden",
      overflowX: "hidden",
      boxSizing: "border-box"
    }}>

      {/* Background Smile Logo Outline (Top Right) */}
      <img
        src="/colgateSmileLogo.png"
        alt=""
        style={{
          position: "absolute",
          top: "4%",
          right: "-5%",
          width: isMobile ? "45%" : "35%",
          maxWidth: "400px",
          opacity: 0.15,
          pointerEvents: "none",
          transform: "rotate(-10deg)",
          zIndex: 0
        }}
      />

      {/* Background Sparkles */}
      <svg width="30" height="30" viewBox="0 0 24 24" fill="white" style={{ position: "absolute", top: "25%", right: "15%", opacity: 0.6, pointerEvents: "none" }}>
        <path d="M12 0L14.6 9.4L24 12L14.6 14.6L12 24L9.4 14.6L0 12L9.4 9.4Z" />
      </svg>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="white" style={{ position: "absolute", top: "50%", right: "8%", opacity: 0.4, pointerEvents: "none" }}>
        <path d="M12 0L14.6 9.4L24 12L14.6 14.6L12 24L9.4 14.6L0 12L9.4 9.4Z" />
      </svg>

      {/* Top Left Colgate Logo */}
      <div style={{ position: "absolute", top: "3%", left: "4%", zIndex: 10 }}>
        <img
          src="/colgateRedLogo.png"
          alt="Colgate"
          style={{
            height: isMobile ? "44px" : "66px",
            filter: "brightness(0) invert(1)",
            objectFit: "contain"
          }}
        />
      </div>

      {/* Main Content Area */}
      <div style={{
        flex: 1,
        display: "flex",
        flexDirection: isMobile ? "column" : "row",
        width: "100%",
        padding: isMobile ? "16px" : "0 6%",
        boxSizing: "border-box",
        alignItems: "center",
        justifyContent: "space-between",
        position: "relative",
        minHeight: isMobile ? "max-content" : "auto",
        zIndex: 1
      }}>

        {/* Mobile Slogan Header (text + thumbnail image, side by side) */}
        {isMobile && (
          <div style={{
            display: "flex",
            alignItems: "flex-end",
            gap: "14px",
            marginTop: "58px",
            marginBottom: "18px",
            width: "100%",
            zIndex: 2,
            boxSizing: "border-box"
          }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <h1 style={{
                fontSize: "30px",
                fontWeight: "300",
                lineHeight: "1.02",
                margin: 0,
                fontFamily: "Georgia, serif"
              }}>
                <span style={{ fontStyle: "italic", display: "inline-block", position: "relative" }}>
                  Your smile
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="white" style={{ position: "absolute", top: "-6px", right: "-16px" }}>
                    <path d="M12 0L14.6 9.4L24 12L14.6 14.6L12 24L9.4 14.6L0 12L9.4 9.4Z" />
                  </svg>
                </span>
                <br />
                <span style={{ fontWeight: "800", fontFamily: '"Plus Jakarta Sans", sans-serif', position: "relative", display: "inline-block" }}>
                  starts here
                  <svg width="100%" height="10" viewBox="0 0 160 15" fill="none" preserveAspectRatio="none" style={{ position: "absolute", bottom: "-8px", left: 0, width: "100%" }}>
                    <path d="M5 2C50 14 110 14 155 2" stroke="white" strokeWidth="5" strokeLinecap="round" />
                  </svg>
                </span>
              </h1>

              <p style={{
                fontSize: "11.5px",
                lineHeight: "1.45",
                opacity: 0.9,
                margin: "14px 0 0 0",
                fontWeight: "400",
                maxWidth: "230px"
              }}>
                Tell us a little about yourself and take the first step toward a <strong>healthier, brighter smile.</strong>
              </p>
            </div>

            <img
              src="/girl.png"
              alt="Girl smiling"
              style={{
                height: "128px",
                width: "104px",
                flexShrink: 0,
                borderRadius: "22px",
                objectFit: "cover",
                objectPosition: "top",
                boxShadow: "0 14px 30px -6px rgba(0,0,0,0.35)",
                border: "2px solid rgba(255,255,255,0.25)"
              }}
            />
          </div>
        )}

        {/* Desktop Left Side: Girl & Slogan, side by side columns */}
        {!isMobile && (
          <div style={{
            flex: 1,
            height: "100%",
            display: "flex",
            alignItems: "flex-end",
            gap: "40px",
            paddingBottom: "6%",
            paddingRight: "24px",
            boxSizing: "border-box"
          }}>
            {/* Girl Image column */}
            <div style={{
              position: "relative",
              width: "44%",
              maxWidth: "420px",
              height: "86%",
              flexShrink: 0,
              overflow: "hidden",
            }}>
              <img
                src="/girl.png"
                alt="Girl smiling"
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  objectPosition: "top"
                }}
              />
            </div>

            {/* Slogan Text column */}
            <div style={{
              flex: 1,
              maxWidth: "380px",
              paddingBottom: "15%",
              boxSizing: "border-box"
            }}>
              <h1 style={{
                fontSize: "44px",
                fontWeight: "300",
                lineHeight: "1.05",
                margin: "0 0 16px 0",
                fontFamily: "Georgia, serif"
              }}>
                <span style={{ fontStyle: "italic", display: "inline-block", position: "relative" }}>
                  Your smile
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="white" style={{ position: "absolute", top: "-10px", right: "-30px" }}>
                    <path d="M12 0L14.6 9.4L24 12L14.6 14.6L12 24L9.4 14.6L0 12L9.4 9.4Z" />
                  </svg>
                </span>
                <br />
                <span style={{ fontWeight: "800", fontFamily: '"Plus Jakarta Sans", sans-serif', position: "relative", display: "inline-block" }}>
                  starts here
                  <svg width="100%" height="15" viewBox="0 0 220 15" fill="none" preserveAspectRatio="none" style={{ position: "absolute", bottom: "-12px", left: 0, width: "100%" }}>
                    <path d="M5 2C75 16 155 16 215 2" stroke="white" strokeWidth="4" strokeLinecap="round" />
                  </svg>
                </span>
              </h1>

              <p style={{
                fontSize: "15px",
                lineHeight: "1.6",
                opacity: 0.9,
                margin: "24px 0 0 0"
              }}>
                Tell us a little about yourself and take the first step toward a <strong>healthier, brighter smile.</strong>
              </p>
            </div>
          </div>
        )}

        {/* Right Side / Mobile Center: Form Card */}
        <div style={{
          flex: isMobile ? "none" : "0 0 460px",
          display: "flex",
          justifyContent: "center",
          zIndex: 999,
          marginBottom: isMobile ? "10px" : "7%",
          width: "100%"
        }}>
          <div style={{
            backgroundColor: "white",
            borderRadius: "28px",
            boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.35)",
            padding: isMobile ? "22px 18px" : "36px",
            width: "100%",
            zIndex: 999,
            maxWidth: "420px",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            boxSizing: "border-box",
            color: "#374151"
          }}>
            {/* Colgate Red Logo */}
            <img
              src="/colgateRedLogo.png"
              alt="Colgate"
              style={{ height: isMobile ? "44px" : "52px", marginBottom: "10px", objectFit: "contain" }}
            />

            {/* Form Title */}
            <h2 style={{
              fontSize: isMobile ? "15px" : "16px",
              fontWeight: "700",
              textAlign: "center",
              lineHeight: "1.35",
              margin: "0 0 20px 0"
            }}>
              Let's personalize your <span style={{ color: "#E30000" }}>smile experience</span>
            </h2>

            {/* Inputs Container */}
            <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: "14px" }}>

              {/* Name Input */}
              <div style={{ width: "100%" }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
                  <label style={{ color: "#E30000", fontSize: "10px", fontWeight: "800", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                    Full Name
                  </label>
                  {touched && !nameOk && <span style={{ color: "#ef4444", fontSize: "10px" }}>Required</span>}
                </div>
                <div style={{
                  display: "flex",
                  alignItems: "center",
                  border: `1.5px solid ${touched && !nameOk ? "#ef4444" : (focusedField === 'name' ? "#E30000" : "#E5E7EB")}`,
                  borderRadius: "12px",
                  padding: "0 14px",
                  backgroundColor: "#F9FAFB",
                  transition: "border-color 0.15s"
                }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={focusedField === 'name' ? "#E30000" : "#9CA3AF"} strokeWidth="2" style={{ marginRight: "10px", flexShrink: 0 }}>
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" />
                  </svg>
                  <input
                    type="text"
                    placeholder="Your full name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onFocus={() => setFocusedField('name')}
                    onBlur={() => setFocusedField(null)}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      padding: "11px 0",
                      fontSize: "14px",
                      border: "none",
                      outline: "none",
                      backgroundColor: "transparent",
                      color: "#374151"
                    }}
                  />
                </div>
              </div>

              {/* Phone Input */}
              <div style={{ width: "100%" }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
                  <label style={{ color: "#E30000", fontSize: "10px", fontWeight: "800", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                    Phone Number
                  </label>
                  {touched && !phoneOk && <span style={{ color: "#ef4444", fontSize: "10px" }}>Invalid number</span>}
                </div>
                <div style={{
                  display: "flex",
                  alignItems: "center",
                  border: `1.5px solid ${touched && !phoneOk ? "#ef4444" : (focusedField === 'phone' ? "#E30000" : "#E5E7EB")}`,
                  borderRadius: "12px",
                  padding: "0 14px",
                  backgroundColor: "#F9FAFB",
                  transition: "border-color 0.15s"
                }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={focusedField === 'phone' ? "#E30000" : "#9CA3AF"} strokeWidth="2" style={{ marginRight: "10px", flexShrink: 0 }}>
                    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                  </svg>
                  <input
                    type="tel"
                    placeholder="Enter your phone number"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    onFocus={() => setFocusedField('phone')}
                    onBlur={() => setFocusedField(null)}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      padding: "11px 0",
                      fontSize: "14px",
                      border: "none",
                      outline: "none",
                      backgroundColor: "transparent",
                      color: "#374151"
                    }}
                  />
                </div>
              </div>

              {/* Email Input */}
              <div style={{ width: "100%" }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
                  <label style={{ color: "#E30000", fontSize: "10px", fontWeight: "800", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                    Email Address
                  </label>
                  {touched && !emailOk && <span style={{ color: "#ef4444", fontSize: "10px" }}>Invalid email</span>}
                </div>
                <div style={{
                  display: "flex",
                  alignItems: "center",
                  border: `1.5px solid ${touched && !emailOk ? "#ef4444" : (focusedField === 'email' ? "#E30000" : "#E5E7EB")}`,
                  borderRadius: "12px",
                  padding: "0 14px",
                  backgroundColor: "#F9FAFB",
                  transition: "border-color 0.15s"
                }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={focusedField === 'email' ? "#E30000" : "#9CA3AF"} strokeWidth="2" style={{ marginRight: "10px", flexShrink: 0 }}>
                    <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" /><polyline points="22,6 12,13 2,6" />
                  </svg>
                  <input
                    type="email"
                    placeholder="yourname@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onFocus={() => setFocusedField('email')}
                    onBlur={() => setFocusedField(null)}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      padding: "11px 0",
                      fontSize: "14px",
                      border: "none",
                      outline: "none",
                      backgroundColor: "transparent",
                      color: "#374151"
                    }}
                  />
                </div>
              </div>

              {/* Consent Checkbox */}
              <div
                style={{ display: "flex", alignItems: "flex-start", marginTop: "4px", cursor: "pointer" }}
                onClick={() => setConsent(!consent)}
              >
                <div style={{
                  width: "18px", height: "18px", borderRadius: "4px",
                  border: consent ? "none" : `1.5px solid ${(touched && !consent) ? "#ef4444" : "#D1D5DB"}`,
                  backgroundColor: consent ? "#E30000" : "transparent",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  flexShrink: 0, marginTop: "2px",
                  transition: "background-color 0.15s, border-color 0.15s"
                }}>
                  {consent && (
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path d="M2 6l3 3 5-5" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </div>
                <p style={{ marginLeft: "10px", fontSize: "11px", color: "#6b7280", margin: "0 0 0 10px", lineHeight: "1.4" }}>
                  I agree to the <span style={{ color: "#E30000", fontWeight: "600" }}>Terms & Privacy Policy</span>
                </p>
              </div>

              {/* Submit Button */}
              <div style={{ paddingTop: "8px" }}>
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={!canSubmit}
                  style={{
                    width: "100%",
                    background: "linear-gradient(90deg, #E30000 0%, #a90000 100%)",
                    color: "white",
                    fontWeight: "bold",
                    padding: "13px",
                    borderRadius: "50px",
                    border: "none",
                    cursor: canSubmit ? "pointer" : "not-allowed",
                    fontSize: "15px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    boxShadow: "0 10px 20px rgba(227,0,0,0.25)",
                    opacity: (!canSubmit && touched) ? 0.7 : 1,
                    transition: "all 0.2s"
                  }}
                >
                  Start Smiling
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" style={{ marginLeft: "8px" }}>
                    <line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" />
                  </svg>
                </button>
              </div>

              {touched && !canSubmit && (
                <p style={{ textAlign: "center", color: "#ef4444", fontSize: "11px", margin: "4px 0 0 0" }}>
                  Please fill in all required fields and accept the terms.
                </p>
              )}

            </div>
          </div>
        </div>
      </div>

      {/* Bottom Info Lock Text (visible on mobile below card) */}
      {isMobile && (
        <div style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: "6px",
          padding: "16px 0 max(24px, env(safe-area-inset-bottom)) 0",
          fontSize: "11px",
          color: "rgba(255,255,255,0.85)",
          zIndex: 5,
          width: "100%",
          textAlign: "center"
        }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ flexShrink: 0 }}>
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
          Your information is 100% secure and confidential.
        </div>
      )}

      {/* Curved Smile Wave at the Bottom (Desktop Only) */}
      {!isMobile && (
        <div style={{
          position: "absolute",
          bottom: 0,
          left: 0,
          width: "100%",
          lineHeight: 0,
          zIndex: 1
        }}>
          <svg viewBox="0 0 1440 100" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ width: "100%", height: "auto" }}>
            <path d="M0,20 C360,85 1080,85 1440,20 L1440,100 L0,100 Z" fill="white" />
          </svg>
        </div>
      )}

    </div>
  );
}