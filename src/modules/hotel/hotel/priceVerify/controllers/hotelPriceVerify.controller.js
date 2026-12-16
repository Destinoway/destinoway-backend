import { verifyHotelPrice } from "../services/hotelPriceVerify.service.js";
import { getHotelErrorUserMessage } from "../../utils/hotelUserMessage.js";

export const hotelPriceVerifyController = async (req, res) => {
  try {
    const data = await verifyHotelPrice({
      searchId: req.params.searchId,
      hotelId: req.params.hotelId,
      recommendationId: req.body.recommendationId,
      userId: req.user._id,
    });

    return res.status(200).json({
      success: true,
      message: "Hotel pricing fetched successfully",
      data,
      meta: null,
    });
  } catch (error) {

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || "Failed to verify hotel price",
      userMessage: getHotelErrorUserMessage(error, "price"),
      data: null,
      meta: null,
    });
  }
};
