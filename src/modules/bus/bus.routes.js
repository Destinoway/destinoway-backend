import express from "express";
import signatureRoutes from "./signature/signature.routes.js";
import stationsRoutes from "./stations/stations.routes.js";
import searchRoutes from "./search/search.routes.js";
import popularRoutes from "./popularRoutes/popularRoute.routes.js";
import cancellationPolicyRoutes from "./cancellationPolicy/cancellationPolicy.routes.js";
import amenitiesRoutes from "./amenities/amenities.routes.js";
import seatLayoutRoutes from "./seatLayout/seatLayout.routes.js";
import travelItineraryRoutes from "./travelItinerary/travelItinerary.routes.js";
import busBookingRoutes from "./bookings/busBooking.routes.js";
import busPaymentRoutes from "./payments/busPayment.routes.js";
import { captureBusCertificationRequest } from "./utils/busLogger.js";
import { addBusUserMessage } from "./utils/busUserMessage.js";

// Only mounts each bus sub-module. Routes are defined inside
// each folder's own *.routes.js file.
const router = express.Router();

router.use(captureBusCertificationRequest);
router.use("/signature", signatureRoutes);
router.use("/stations", stationsRoutes);
router.use("/search", searchRoutes);
router.use("/popular-routes", popularRoutes);
router.use("/cancellation-policy", cancellationPolicyRoutes);
router.use("/amenities", amenitiesRoutes);
router.use("/seat-layout", seatLayoutRoutes);
router.use("/travel-itinerary", travelItineraryRoutes);
router.use("/payments", busPaymentRoutes);

router.use("/bookings", busBookingRoutes);

// Must stay last so it sees errors from every bus route above.
router.use(addBusUserMessage);

export default router;
