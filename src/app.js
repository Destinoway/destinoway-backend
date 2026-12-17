import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { apiTimingMiddleware } from "./utils/apiTiming.js";
//import "./cron/hotelCache.cron.js";
import { currencyMiddleware } from "./middleware/currency.middleware.js";
import {
  apiErrorHandler,
  apiErrorResponses,
  apiNotFound,
  defaultRequestBody,
} from "./middleware/apiErrors.js";
import addBalanceRoute from "./modules/addPayment/addPaymentRoutes.js";
import authRoutes from "./modules/auth/admin-auth/auth.routes.js";
import internalAuthRoutes from "./modules/internalAuth/internalAuth.routes.js";
import internalAuthV2Routes from "./modules/internalAuth/internalAuthV2.routes.js";
import internalActorRoutes from "./modules/internalActors/internalActors.routes.js";
import internalIdentityRoutes from "./modules/internalIdentity/captainIdentityRegistration.routes.js";
import otpRoutes from "./modules/auth/customer-auth/auth.routes.js";
import destination from "./modules/hotel/hotel/destination/destination.routes.js";
import customerProfileRoutes from "./modules/auth/customer-auth/customer-documents/customerDocument.routes.js";
import profileRoutes from "./modules/auth/customer-auth/customerProfile/profile.routes.js";
import cmsRoutes from "./modules/cms/cms.routes.js";
import newsletter from "./modules/contactUsForm/newsletter.routes.js";
import currencyRoutes from "./modules/currencyConverter/currency.route.js";
import hotelSearch from "./modules/hotel/hotel/hotelSearch/routes/hotelSearch.routes.js";
import busRoutes from "./modules/bus/bus.routes.js";
import { adminBusBookingRoutes } from "./modules/bus/bookings/busBooking.routes.js";
import adminBusMarkupRoutes from "./modules/bus/busMarkup.routes.js";
import { adminPopularBusRoutes } from "./modules/bus/popularRoutes/popularRoute.routes.js";
import popularHotelDestinations, { adminPopularHotelDestinations } from "./modules/hotel/hotel/popularDestinations/popularDestination.routes.js";
//import dashboardhotelsearch from "./modules/dashboardHotels/hotel.routes.js";
import masterRoutes from "./modules/master-data/masterData.routes.js";

import hotelDetailsRoutes from "./modules/hotel/hotel/hotelDetail/routes/hotelDetails.routes.js";
import hotelPriceVerifyRoutes from "./modules/hotel/hotel/priceVerify/routes/hotelPriceVerify.routes.js";
import hotelItineraryRoutes from "./modules/hotel/hotel/itinerary/hotelItinerary.routes.js";
import hotelItineraryPricingRoutes from "./modules/hotel/hotel/itinerary/hotelItineraryPricing.routes.js";
import hotelRequeryRoutes from "./modules/hotel/hotel/hotelRequery/requery.route.js";
import hotelPaymentRoutes from "./modules/hotel/hotel/payments/hotelPayment.routes.js";
import adminHotelBookingRoutes from "./modules/hotel/adminBookings/adminHotelBookings.routes.js";
import gatewayroutewebhook from "./modules/gateways/routes/webhook.routes.js";
import paymentGatewayRoutes from "./modules/gateways/routes/paymentGateway.routes.js";
import homecontent from "./modules/HomeContent/homeContent.route.js";
import mediaRoutes from "./modules/media/media.routes.js";
import countryRoutes from "./modules/priceMarkup/countryData/country.routes.js";
import markeupRoutes from "./modules/priceMarkup/markup/markup.routes.js";
import stateRoutes from "./modules/priceMarkup/stateData/state.routes.js";
import cityRoutes from "./modules/priceMarkup/cityData/city.routes.js";
import couponCode from "./modules/promotionEngine/promotion.routes.js";
import roleRoutes from "./modules/role/role.routes.js";
import support from "./modules/supportContact/support.routes.js";
import tax from "./modules/tax/tax.route.js";
import theme from "./modules/theme/theme.route.js";
import userRoutes from "./modules/user/user.routes.js";
import wishlistRoutes from "./modules/wishlist/wishlist.routes.js";
import notificationRoutes, { adminNotificationRoutes } from "./modules/notification/notification.routes.js";
import testRoutes from "./test.routes.js";
import medicinesRoutes from "./modules/medicines/routes.js";

const app = express();
app.set("trust proxy", 1);
app.use(apiTimingMiddleware);
app.use(apiErrorResponses);
app.use(
  cors({
    origin: [
      "http://localhost:3000",
      "http://localhost:3001",
      "http://localhost:8000",
    
      "https://dev.destinoway.com",
      "https://uat.destinoway.com",
      "https://uat-admin.destinoway.com",
      "https://dev-admin.destinoway.com",
      "https://develop.d1kvqncg9r5rhb.amplifyapp.com",
      "https://www.destinoway.com",
      "https://destinoway.com"
    ],
    credentials: true,
    exposedHeaders: ["X-Request-Id", "Content-Disposition"],
    allowedHeaders: ["Content-Type", "Authorization", "Accept", "currency"],
  }),
);
app.use(currencyMiddleware);
app.use(cookieParser());
// app.use(
//   "/api/v1/payment/webhook",
//   express.raw({ type: "application/json" })
// );
app.use(
  express.json({
    verify: (req, res, body) => {
      if (req.path.startsWith("/api/v1/hotel-payments/webhooks/")) {
        req.rawBody = Buffer.from(body);
      }
    },
  })
);
app.use(defaultRequestBody);
app.use(express.static("public"));
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/internal/auth", internalAuthRoutes);
app.use("/api/v2/internal/auth", internalAuthV2Routes);
app.use("/api/v1/internal/actors", internalActorRoutes);
app.use("/api/v1/internal/identity", internalIdentityRoutes);
app.use("/api/v1/media", mediaRoutes);
app.use("/api/v1/hotelSearch", hotelSearch);
app.use("/api/v1/bus", busRoutes);
app.use("/api/v1", support);
//app.use("/api/v1", grievanceRedressal);
// app.use("/api/v1/payment", paymentRoutes);
//app.use("/api/v1/newsletter", newsletter);
app.use("/api/v1/destination", destination);
app.use("/api/v1/tax", tax);
app.use("/api/v1/couponCode", couponCode);
app.use("/api/v1/users", userRoutes);
app.use("/api/v1/homecontent", homecontent);
app.use("/api/v1/cms", cmsRoutes);
app.use("/api/v1/theme", theme);
app.use("/api/v1/roles", roleRoutes);
app.use("/api/webhooks", gatewayroutewebhook);

app.use("/api/v1", addBalanceRoute);
app.use("/api/v1/customer/auth/", otpRoutes);
app.use("/api/v1/customer/profile", profileRoutes);
app.use("/api/v1/markup", markeupRoutes);
app.use("/api/v1/currency", currencyRoutes);
app.use("/api/v1/newsletter", newsletter);
app.use("/api/v1/hotelDetails", hotelDetailsRoutes);
app.use("/api/v1/hotelDetails", hotelPriceVerifyRoutes);
app.use("/api/v1/hotelDetails", hotelItineraryPricingRoutes);
app.use("/api/v1/hoteltempBooking", hotelItineraryRoutes);
app.use("/api/v1", hotelRequeryRoutes);
app.use("/api/v1/hotel-payments", hotelPaymentRoutes);
app.use("/api/v1/payment-gateways", paymentGatewayRoutes);
app.use("/api/v1/admin", adminHotelBookingRoutes);
app.use("/api/v1/admin/bus-bookings", adminBusBookingRoutes);
app.use("/api/v1/admin/bus-markup", adminBusMarkupRoutes);
app.use("/api/v1/admin/bus/popular-routes", adminPopularBusRoutes);
app.use("/api/v1/hotel/popular-destinations", popularHotelDestinations);
app.use("/api/v1/admin/hotel/popular-destinations", adminPopularHotelDestinations);

app.use("/api/v1/masterData", masterRoutes);
app.use("/api/v1/customer", customerProfileRoutes);
app.use("/api/v1", countryRoutes);
app.use("/api/v1/states", stateRoutes);
app.use("/api/v1/cities", cityRoutes);
//  app.use("/api/v1/", dashboardhotelsearch);
app.use("/api/v1", wishlistRoutes);
app.use("/api/v1/notifications", notificationRoutes);
app.use("/api/v1/admin/notifications", adminNotificationRoutes);
app.use("/api/v1", testRoutes);
app.use("/api/v1", medicinesRoutes);
//app.use("/api/v1", hotelDetails);
app.use(apiNotFound);
app.use(apiErrorHandler);
export default app;
