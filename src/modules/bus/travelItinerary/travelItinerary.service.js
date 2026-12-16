import { getSupplierContactEmail } from "../../../config/supplierContact.js";
import { ensureBusBookingRefNo } from "../bookings/busBookingRefNo.js";
import { getAkbarBusSearch } from "../search/adapters/akbar/api/search.api.js";
import { getCachedBusSearch } from "../search/searchCache.js";
import { getAkbarSeatLayout } from "../seatLayout/adapters/akbar/api/seatLayout.api.js";
import { createAkbarTravelItinerary } from "./adapters/akbar/api/travelItinerary.api.js";
import { mapAkbarTravelItinerary } from "./adapters/akbar/mappers/travelItinerary.mapper.js";
import BusBooking from "../payments/busBooking.model.js";
import { busCouponPricing, getBusCouponOffers } from "../payments/busCoupons.js";
import { busMinorUnits, getBusPricingRates, quoteBusSeats } from "../busPricing.js";

const fail = (message, statusCode = 409) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  throw error;
};

export const createBusTravelItineraryService = async ({ tui, busServiceId, seatNames, buid, duid, passengers, contact, userId }) => {
  const search = await getCachedBusSearch(tui) || await getAkbarBusSearch(tui);
  if (String(search.completed).toLowerCase() !== "true") fail("Bus search is not complete");

  if (!Array.isArray(search.trips)) fail("Search results are unavailable; fetch results again before selecting a bus");

  const bus = search.trips?.flatMap((trip) => trip.journey || [])
    .find((item) => String(item.busServiceId) === busServiceId);
  if (!bus) fail("busServiceId does not belong to this search TUI; use both values from the same completed result");

  const journeyDate = String(bus.departureTime || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(journeyDate)) fail("Supplier did not return a journey date", 502);

  const layout = await getAkbarSeatLayout({ tui, busServiceId, journeyDate, providerCode: bus.provider });
  const seats = seatNames.map((name) => layout.seats.find((item) => item.seatName === name));
  if (seats.some((seat) => !seat?.isAvailable)) fail("A selected seat is no longer available");
  const multiplePassengers = passengers.length > 1;
  const seatName = seatNames.join(",");

  const pickPoint = layout.pickPoints?.find((item) => String(item.buid) === String(buid));
  const dropPoint = layout.dropPoints?.find((item) => String(item.duid) === String(duid));
  if (!pickPoint || !dropPoint) fail("Selected boarding or dropping point is unavailable");

  const totalFare = (field) => {
    const fares = seats.map((seat) => Number(seat.fare?.[field]));
    if (fares.some((fare) => !Number.isFinite(fare) || fare <= 0)) {
      fail("Supplier did not return a valid " + field + " for every selected seat", 502);
    }
    return fares.reduce((total, fare) => total + Math.round(fare * 100), 0) / 100;
  };
  const netFare = totalFare("netFare");
  const grossFare = totalFare("grossFare");
  const pricing = quoteBusSeats(seats, await getBusPricingRates());
  const availableCoupons = await getBusCouponOffers(pricing);
  const autoCoupon = availableCoupons.reduce((best, coupon) =>
    coupon.isAutoApply && coupon.discount > (best?.discount ?? 0) ? coupon : best, null);
  const couponDiscount = autoCoupon?.discount ?? 0;
  const customerAmount = (busMinorUnits(pricing.seatFareBeforeCoupon) - busMinorUnits(couponDiscount)) / 100;

  const body = {
    TUI: tui,
    NumberOfPassengers: passengers.length,
    IsTrvavelerSave: false,
    NetFare: netFare,
    GrossFare: grossFare,
    ...(multiplePassengers ? {
      layoutID: layout.layoutID ?? layout.layoutId ?? 0,
      operatorId: bus.operatorId,
      DRefNo: "",
      AgentATI: "",
      Promo: layout.promo ?? layout.Promo ?? { Code: "", EmplyID: "", Amount: 0, RefID: "", IsCashback: false },
    } : { FareChangeAcceptor: false }),
    MultiPayment: "",
    BusSeatBlockKey: "",
    PaymentGatewayCode: "",
    LANIP: "",
    WANIP: "",
    PassengerType: "A",
    SearchType: "O",
    agentAddOnMarkUp: 0,
    AgentAddOnDiscount: 0,
    Passengers: passengers.map((passenger, index) => ({
      PassengerID: index + 1,
      Title: multiplePassengers ? passenger.title.toUpperCase() : passenger.title,
      ApproverManagers: { Managers: [], Type: "" },
      FirstName: passenger.firstName,
      LastName: passenger.lastName,
      Age: String(passenger.age),
    })),
    ContactDetails: {
      // AKBAR emails its ticket here. The customer gets our own ticket email.
      EmailID: getSupplierContactEmail(),
      PhoneNo: contact.phone,
      CountryCode: "+91",
      GSTHolderName: "",
      GSTCustomerTIN: "",
      SaveGST: false,
    },
    travelItinerary: {
      bUSTrvItiOnwardReq: [{
        ProviderCode: bus.provider,
        ConversationID: "",
        RowNumber: multiplePassengers ? passengers.map((_, index) => index + 1).join(",") : "0",
        busTrvItiBusDetails: {
          BUID: multiplePassengers ? String(pickPoint.buid) : pickPoint.buid,
          DUID: multiplePassengers ? String(dropPoint.duid) : dropPoint.duid,
          ServiceID: busServiceId,
          SourceName: bus.from,
          DestinationName: bus.to,
          BoardingPointName: pickPoint.name,
          DroppingPointName: dropPoint.name,
          BPName: pickPoint.name,
          BusTypeDet: bus.busType,
          SeatName: seatName,
          AllowPartialCancellation: Boolean(bus.partialCancellation),
          BPDPSeatLayout: "",
        },
      }],
    },
  };

  const supplierResponse = await createAkbarTravelItinerary(body);
  const result = mapAkbarTravelItinerary(supplierResponse);
  if (result.fareChanged) fail("Supplier fare changed; search and select the bus again");

  const booking = await BusBooking.create({
    userId,
    supplierTransactionId: result.transactionId,
    tui,
    busServiceId,
    providerCode: bus.provider,
    seatName,
    journeyDate,
    journey: {
      source: bus.from,
      destination: bus.to,
      operatorName: bus.operatorName,
      busType: bus.busType,
      departureTime: bus.departureTime,
      arrivalTime: bus.arrivalTime,
      boardingPoint: {
        name: pickPoint.name,
        time: pickPoint.time,
        address: pickPoint.address,
        landmark: pickPoint.landMark,
      },
      droppingPoint: {
        name: dropPoint.name,
        time: dropPoint.time,
        address: dropPoint.address,
        landmark: dropPoint.landMark,
      },
    },
    buid: String(pickPoint.buid),
    duid: String(dropPoint.duid),
    passenger: multiplePassengers ? passengers : passengers[0],
    contact,
    customerAmount,
    ...pricing,
    couponCode: autoCoupon?.code ?? null,
    couponDiscount,
    supplierNetAmount: netFare,
  });

  return { ...result, bookingId: await ensureBusBookingRefNo(booking), ...busCouponPricing(booking), availableCoupons };
};
