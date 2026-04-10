// visit fee (worker gets this even if user cancels after inspection)
export const TIERS = ["beginner", "skilled", "professional", "expert"];


export const VISIT_FEES = {
  beginner: 30,
  skilled: 40,
  professional: 50,
  expert: 70,
};

// how expensive a tier is
export const TIER_MULTIPLIER = {
  beginner: 0.9,
  skilled: 1.0,
  professional: 1.25,
  expert: 1.6,
};

// actual work value (main price driver)
export const JOB_BASE_PRICE = {
  plumber: {
    small: 90,
    medium: 260,
    large: 650,
  },
  electrician: {
    small: 70,
    medium: 220,
    large: 600,
  },
  carpenter: {
    small: 80,
    medium: 250,
    large: 700,
  },
  cleaner: {
    small: 100,
    medium: 400,
    large: 800,
  },
  painter: {
    small: 500,
    medium: 1000,
    large: 2000,
  },
};

export const JOB_STATUS_GROUPS = {
  ACTIVE: [
    "ASSIGNED",
    "ARRIVED",
    "INSPECTING",
    "AWAITING_APPROVAL",
    "APPROVED",
    "IN_PROGRESS",
  ],

  COMPLETED: ["COMPLETED"],

  CANCELLED: ["CANCELLED_BY_USER", "CANCELLED_BY_WORKER", "AUTO_CANCELLED"],

  SEARCHING: ["SEARCHING"],
};

export const ALLOWED_TRANSITIONS = {
  ASSIGNED: ["ARRIVED"],
  ARRIVED: ["INSPECTING"],
  INSPECTING: ["AWAITING_APPROVAL"],
  AWAITING_APPROVAL: ["APPROVED", "CANCELLED_BY_USER"],
  APPROVED: ["IN_PROGRESS"],
  IN_PROGRESS: ["COMPLETED"],
};

export const calculateSkillPointsGain = ({
  rating,
  jobSize,
  completedOnTime = true,
  wasCancelled = false,
  customerComplaint = false,
}) => {
  // 1️⃣ cancellation penalty
  if (wasCancelled) {
    return -25; // strong punishment
  }

  // 2️⃣ base points from job size
  const sizePoints = {
    small: 6,
    medium: 12,
    large: 22,
  };

  let points = sizePoints[jobSize] || 6;

  // 3️⃣ rating adjustment
  if (rating >= 4.8) {
    points += 12; // excellent
  } else if (rating >= 4.2) {
    points += 7; // good
  } else if (rating >= 3.5) {
    points += 2; // acceptable
  } else if (rating >= 2.5) {
    points -= 8; // poor
  } else {
    points -= 18; // terrible
  }

  // 4️⃣ punctuality bonus
  if (completedOnTime) {
    points += 5;
  } else {
    points -= 5;
  }

  // 5️⃣ complaint penalty
  if (customerComplaint) {
    points -= 12;
  }

  // minimum safety
  if (points < -30) points = -30;

  return Math.round(points);
};
