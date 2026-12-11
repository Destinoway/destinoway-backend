import Coupon from "../../promotionEngine/coupon.model.js";
import { busMinorUnits } from "../busPricing.js";

export const getBusCouponOffers = async ({ customerAmount, seatFareBeforeCoupon = customerAmount, markupAmount }) => {
  const legacyPricing = markupAmount == null;
  const discountBase = legacyPricing ? seatFareBeforeCoupon : markupAmount;
  if (!discountBase) return [];
  const now = new Date();
  const coupons = await Coupon.find({
    applicableModules: "bus",
    isActive: true,
    usageLimit: null,
    minAmount: { $lte: seatFareBeforeCoupon },
    ...(!legacyPricing && { discountType: "percent" }),
    "validity.startDate": { $lte: now },
    "validity.endDate": { $gte: now },
    $or: [{ expiresAt: null }, { expiresAt: { $gte: now } }],
  }).sort({ code: 1 }).lean();

  const fareInPaise = busMinorUnits(seatFareBeforeCoupon);
  const capInPaise = busMinorUnits(discountBase);
  return coupons.flatMap((coupon) => {
    const discount = coupon.discountType === "percent"
      ? discountBase * coupon.discountValue / 100
      : coupon.discountValue;
    const discountInPaise = Math.min(
      busMinorUnits(discount),
      busMinorUnits(coupon.maxDiscountAmount ?? discountBase),
      capInPaise,
      fareInPaise - 1,
    );
    if (discountInPaise <= 0 || !Number.isFinite(discountInPaise)) return [];
    return [{
      code: coupon.code,
      title: coupon.title,
      image: coupon.image,
      isAutoApply: coupon.isAutoApply,
      discount: discountInPaise / 100,
    }];
  });
};

export const busCouponPricing = (booking) => ({
  seatFareBeforeCoupon: booking.seatFareBeforeCoupon ?? booking.customerAmount,
  appliedCoupon: booking.couponCode ?? null,
  couponDiscount: booking.couponDiscount ?? 0,
  amount: booking.customerAmount,
  currency: booking.currency,
  fareBreakdown: {
    ticketFare: booking.ticketFare ?? booking.seatFareBeforeCoupon ?? booking.customerAmount,
    gstAmount: booking.gstAmount ?? null,
    couponDiscount: booking.couponDiscount ?? 0,
    finalPayable: booking.customerAmount,
  },
});
