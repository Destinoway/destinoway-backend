import { rotateUserSession } from "../session.service.js";

export const refreshAccessToken = async (req, res) => {
  const { refreshToken } = req.body ?? {};
  if (!refreshToken) return res.status(401).json({ success: false, message: "Refresh token required" });
  try {
    const tokens = await rotateUserSession(refreshToken);
    return res.json({ success: true, ...tokens });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode ? error.message : "Refresh failed",
    });
  }
};
