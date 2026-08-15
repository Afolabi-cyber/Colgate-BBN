import { axiosInstance } from "./axios";

export const analyzeFrame = async (imageSrc) => {
  const response = await axiosInstance.post("/analyze-frame", { image: imageSrc });
  return response.data;
};

export const fetchStats = async () => {
  const response = await axiosInstance.get("/stats");
  return response.data;
};

export const adminLogin = async (username, password) => {
  const response = await axiosInstance.post("/admin/login", { username, password });
  return response.data;
};

export const greet = async () => {
  const response = await axiosInstance.get("/api");
  return response.data;
};

export const capturePhoto = async (dataUrl, selectedFilter, selectedBackground, userName = "", stickerOverlay = "", aiBackgroundApplied = false) => {
  const response = await axiosInstance.post("/capture-photo", {
    image: dataUrl,
    filter: selectedFilter,
    background: selectedBackground,
    user_name: userName,
    sticker_overlay: stickerOverlay,
    ai_background_applied: aiBackgroundApplied,
  });
  return response.data;
};

export const shareLead = async ({ name, phone, email = "", consent, photoId, smileScore = 0 }) => {
  const response = await axiosInstance.post("/share-lead", {
    name, phone, email, consent,
    photo_id: photoId,
    smile_score: smileScore,
  });
  return response.data;
};

export const applyAiFilter = async (imageDataUri, filterType, stickerOverlay = "") => {
  const response = await axiosInstance.post("/ai-filter", {
    image: imageDataUri,
    filter_type: filterType,
    sticker_overlay: stickerOverlay,
  });
  return response.data;
};

export const detectColgate = async (imageDataUri) => {
  const response = await axiosInstance.post("/detect-colgate", {
    image: imageDataUri,
  });
  return response.data;
};