import { akbarBusPost } from "../../../supplier/akbar/akbarBus.client.js";

export const buildAkbarBusCancellation = (booking, itinerary, remarks) => {
  const onward = itinerary.busDomItineraryBus?.busDomItineraryOnward?.[0];
  const details = onward?.busDomTrvItiResBusDetails;
  const passengers = itinerary.busDomItineraryPassengers;
  const transactionId = Number(booking.supplierTransactionId);
  const fyearId = Number(itinerary.fYearID ?? process.env.AKBAR_BUS_FYEAR_ID);
  const seats = booking.seatName.split(",").map((seat) => seat.trim());
  const passengerSeats = new Set(Array.isArray(passengers) ? passengers.map((passenger) => passenger?.seatName) : []);

  if (!itinerary.tui || !details || !onward.providerCode ||
      !Number.isSafeInteger(transactionId) || transactionId <= 0 ||
      !Number.isSafeInteger(fyearId) || fyearId <= 0 ||
      String(itinerary.transactionID) !== booking.supplierTransactionId ||
      !Array.isArray(passengers) || passengers.length !== seats.length ||
      passengerSeats.size !== seats.length || !seats.every((seat) => passengerSeats.has(seat)) ||
      !passengers.every((passenger) => Number.isSafeInteger(Number(passenger.paxId)) &&
        Number(passenger.paxId) > 0 && passenger.ticketNumber)) {
    throw Object.assign(new Error("Akbar itinerary is missing bus cancellation details"), { statusCode: 502 });
  }

  return {
    TransactionID: transactionId,
    TicketNumber: null,
    AutoCancellation: true,
    Status: null,
    PickCancellationCharge: false,
    CancellationReqBus: {
      CancellationReqOnwardBus: [{
        ProviderCode: onward.providerCode,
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
          SeatName: seats.join(","),
          TravelOperatorPNR: details.travelOperatorPNR,
          BookingId: "",
        },
      }],
    },
    CancellationReqPassengers: passengers.map((passenger) => ({
      PaxID: Number(passenger.paxId),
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
    TUI: itinerary.tui,
  };
};

export const submitAkbarBusCancellation = (body) => akbarBusPost(
  "/api/bus/GetCancelBooking",
  (session) => ({ ...body, ClientId: session.clientId }),
);
