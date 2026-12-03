import Coupon from "../../promotionEngine/coupon.model.js";

export const getBusCouponOffers = async (seatFare) => {
  const now = new Date();
  const coupons = await Coupon.find({
    applicableModules: "bus",
    isActive: true,
    usageLimit: null,
    minAmount: { $lte: seatFare },
    "validity.startDate": { $lte: now },
    "validity.endDate": { $gte: now },
    $or: [{ expiresAt: null }, { expiresAt: { $gte: now } }],
  }).sort({ code: 1 }).lean();

  const fareInPaise = Math.round(seatFare * 100);
  return coupons.flatMap((coupon) => {
    const discount = coupon.discountType === "percent"
      ? seatFare * coupon.discountValue / 100
      : coupon.discountValue;
    const discountInPaise = Math.min(
      Math.round(discount * 100),
      Math.round((coupon.maxDiscountAmount ?? seatFare) * 100),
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
});
