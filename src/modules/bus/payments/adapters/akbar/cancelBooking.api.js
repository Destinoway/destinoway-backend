import { akbarBusPost } from "../../../supplier/akbar/akbarBus.client.js";

const missingDetails = (reason) => {
  throw Object.assign(new Error(`Akbar itinerary is missing bus cancellation details: ${reason}`), { statusCode: 502 });
};

const positiveId = (value) => Number.isSafeInteger(value) && value > 0;
const seatKey = (value) => String(value ?? "").trim().toUpperCase();

export const buildAkbarBusCancellation = (booking, itinerary, remarks) => {
  const onward = itinerary.busDomItineraryBus?.busDomItineraryOnward?.[0];
  const details = onward?.busDomTrvItiResBusDetails;
  const providerCode = onward?.providerCode ?? onward?.ProviderCode;
  const transactionId = Number(booking.supplierTransactionId);
  const fyearId = Number(itinerary.fYearID ?? itinerary.FYearID ?? itinerary.FyearID ?? process.env.AKBAR_BUS_FYEAR_ID);
  const tui = [itinerary.tui, itinerary.TUI].find(
    (value) => typeof value === "string" && value.trim(),
  );
  const itineraryTransactionId = itinerary.transactionID ?? itinerary.TransactionID ?? itinerary.transactionId;
  const seats = booking.seatName.split(",").map(seatKey);
  const passengers = itinerary.busDomItineraryPassengers;

  if (!details || !providerCode) missingDetails("missing onward bus or provider");
  if (!positiveId(transactionId) || Number(itineraryTransactionId) !== transactionId) {
    missingDetails("supplier transaction ID does not match");
  }
  if (!positiveId(fyearId)) missingDetails("missing or invalid FYearID");
  if (!Array.isArray(passengers) || passengers.length !== seats.length) {
    missingDetails("passenger count does not match the booked seats");
  }

  const passengerDetails = passengers.map((passenger) => ({
    seatName: String(passenger?.seatName ?? passenger?.SeatName ?? "").trim(),
    paxId: Number(passenger?.paxId ?? passenger?.paxID ?? passenger?.PaxID ?? passenger?.PaxId),
    ticketNumber: String(passenger?.ticketNumber ?? passenger?.TicketNumber ?? "").trim(),
  }));
  const passengerSeats = new Set(passengerDetails.map(({ seatName }) => seatKey(seatName)));
  if (passengerSeats.size !== seats.length || !seats.every((seat) => seat && passengerSeats.has(seat))) {
    missingDetails("supplier seats do not match the booked seats");
  }
  if (passengerDetails.some(({ paxId }) => !positiveId(paxId))) missingDetails("missing or invalid passenger ID");
  if (passengerDetails.some(({ ticketNumber }) => !ticketNumber)) missingDetails("missing passenger ticket number");

  return {
    TransactionID: transactionId,
    TicketNumber: null,
    AutoCancellation: true,
    Status: null,
    PickCancellationCharge: false,
    CancellationReqBus: {
      CancellationReqOnwardBus: [{
        ProviderCode: providerCode,
        CancelReqBusDetails: {
          RouteID: details.routeID ? String(details.routeID) : "",
          BUID: String(details.buid ?? 0),
          RouteName: details.routeName === "0" ? "" : details.routeName ?? "",
          SourceID: String(details.sourceID),
          ServiceName: details.serviceName,
          DestinationID: details.destinationID,
          DestinationName: details.destinationName,
          ArrivalDateTime: details.arrivalDateTime,
          DepartureDateTime: details.departureDateTime,
          BusType: details.busType,
          BPName: details.bpName,
          ServiceID: details.serviceID,
          TravelsName: details.travelsName,
          BoardingPointName: details.boardingPointName,
          SeatName: passengerDetails.map(({ seatName }) => seatName).join(","),
          TravelOperatorPNR: details.travelOperatorPNR,
          BookingId: "",
        },
      }],
    },
    CancellationReqPassengers: passengerDetails.map((passenger) => ({
      PaxID: passenger.paxId,
      SeatName: passenger.seatName,
      ToCancel: true,
      TicketNumber: passenger.ticketNumber,
      AgentCancellationAddOnCharge: 0,
      AgentCancelCharge: 0,
      AtoCancelCharge: 0,
      ProviderCancelCharge: 0,
      ProviderRefundAmount: 0,
      ProviderRAF: 0,
      ProviderNonShowCharge: 0,
    })),
    Remarks: remarks,
    AdminCustIdentifier: null,
    AdminCustType: null,
    LANIP: "",
    WANIP: "",
    FYearID: fyearId,
    TUI: tui,
  };
};

export const submitAkbarBusCancellation = (body) => akbarBusPost(
  "/api/bus/GetCancelBooking",
  (session) => {
    const tui = body.TUI ?? session.signatureTui;
    if (typeof tui !== "string" || !tui.trim()) missingDetails("missing Akbar session TUI");
    return { ...body, ClientId: session.clientId, TUI: tui };
  },
);
