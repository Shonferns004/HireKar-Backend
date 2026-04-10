import {
  VISIT_FEES,
  TIER_MULTIPLIER,
  JOB_BASE_PRICE,
} from "../config/pricing.js";

export const calculateEstimatedFare = (
  serviceType,
  userSelectedSize,
  selectedTier,
) => {
  const base = JOB_BASE_PRICE?.[serviceType]?.[userSelectedSize];
  if (!base) throw new Error("Invalid service or job size");

  const visitFee = VISIT_FEES[selectedTier];
  const multiplier = TIER_MULTIPLIER[selectedTier];

  // protection factor (prevents underpricing)
  const SAFETY_FACTOR = 1.2;

  const estimatedJobCharge = base * multiplier * SAFETY_FACTOR;
  const estimatedTotal = visitFee + estimatedJobCharge;

  return {
    estimated: true,
    visitFee,
    jobCharge: Math.round(estimatedJobCharge),
    total: Math.round(estimatedTotal),
  };
};

export const getPriceRange = (serviceType, selectedTier) => {
  const sizes = ["small", "medium", "large"];
  const visitFee = VISIT_FEES[selectedTier];
  const multiplier = TIER_MULTIPLIER[selectedTier];

  const prices = sizes.map((size) => {
    const base = JOB_BASE_PRICE[serviceType][size];
    return visitFee + base * multiplier;
  });

  return {
    min: Math.round(Math.min(...prices)),
    max: Math.round(Math.max(...prices)),
  };
};

export const getInspectionCharge = (tier) => {
  return VISIT_FEES[tier];
};

export const calculateFinalFare = (
  serviceType,
  workerConfirmedSize,
  workerTier,
) => {
  const base = JOB_BASE_PRICE?.[serviceType]?.[workerConfirmedSize];
  if (!base) throw new Error("Invalid service or job size");

  const visitFee = VISIT_FEES[workerTier];
  const multiplier = TIER_MULTIPLIER[workerTier];

  const jobCharge = base * multiplier;
  const finalTotal = visitFee + jobCharge;

  return {
    estimated: false,
    visitFee,
    jobCharge: Math.round(jobCharge),
    total: Math.round(finalTotal),
  };
};

export const calculateEarnings = (fare) => {
  const PLATFORM_COMMISSION_RATE = 0.2; // 20%

  const platformEarning = fare.jobCharge * PLATFORM_COMMISSION_RATE;

  const workerEarning = fare.visitFee + (fare.jobCharge - platformEarning);

  return {
    workerEarning: Math.round(workerEarning),
    platformEarning: Math.round(platformEarning),
  };
};

export const generateOTP = () => {
  return Math.floor(1000 + Math.random() * 9000).toString();
};
