const { DEFAULT_SETTINGS } = require("../config");

function roundMoney(value) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

function calculateStay(input, settings = DEFAULT_SETTINGS) {
  const nights = Math.max(1, Math.min(365, Number(input.nights || 1)));
  const nightlyPrice = Math.max(0, Number(input.nightlyPrice || settings.baseNightly));
  const discountRate = Math.max(0, Math.min(1, Number(input.discountRate || 0)));
  const feeMode = ["single", "split", "direct"].includes(input.feeMode) ? input.feeMode : settings.feeMode;
  const grossAccommodation = nightlyPrice * nights;
  const discountAmount = grossAccommodation * discountRate;
  const bookingSubtotal = Math.max(0, grossAccommodation - discountAmount + Number(input.extraFee || 0));
  const hostFeeRate = feeMode === "direct" ? 0 : (feeMode === "split" ? settings.splitHostFeeRate : settings.singleHostFeeRate);
  const guestFeeRate = feeMode === "direct" ? 0 : (feeMode === "split" ? settings.splitGuestFeeRate : 0);
  const airbnbHostFee = bookingSubtotal * hostFeeRate;
  const airbnbGuestFee = bookingSubtotal * guestFeeRate;
  const airbnbPayout = bookingSubtotal - airbnbHostFee;
  const adminFee = airbnbPayout * settings.adminFeeRate;
  const fixedMonthly =
    settings.costs.condoMonthlyPerApartment +
    settings.costs.iptuMonthlyPerApartment +
    settings.costs.internetMonthlyBuilding / settings.apartments;
  const operatingCosts =
    settings.costs.cleaningPerTurnover +
    settings.costs.laundryPerTurnover +
    (settings.costs.energyPerNight + settings.costs.waterPerNight) * nights +
    (fixedMonthly / 30) * nights;
  const ownerNet = airbnbPayout - adminFee - operatingCosts;
  return {
    grossAccommodation: roundMoney(grossAccommodation),
    bookingSubtotal: roundMoney(bookingSubtotal),
    guestPays: roundMoney(bookingSubtotal + airbnbGuestFee),
    airbnbPayout: roundMoney(airbnbPayout),
    airbnbHostFee: roundMoney(airbnbHostFee),
    airbnbGuestFee: roundMoney(airbnbGuestFee),
    adminFee: roundMoney(adminFee),
    operatingCosts: roundMoney(operatingCosts),
    ownerNet: roundMoney(ownerNet),
    margin: airbnbPayout > 0 ? roundMoney((ownerNet / airbnbPayout) * 100) : 0,
  };
}

module.exports = {
  roundMoney,
  calculateStay,
};
