const BOOKING_TYPES = {
  INSTANT: "instant",
  SCHEDULED: "scheduled",
};
export const BUSINESS_TIMEZONE = "Asia/Kolkata";
export const BUSINESS_OPEN_HOUR = 8;
export const BUSINESS_CLOSE_HOUR = 20;
export const BUSINESS_HOURS_MESSAGE =
  "Instant booking is available only between 8:00 AM and 8:00 PM.";

const indiaHourFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: BUSINESS_TIMEZONE,
  hour: "numeric",
  hour12: false,
});
const indiaTimePartsFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: BUSINESS_TIMEZONE,
  hour: "numeric",
  minute: "numeric",
  hour12: false,
});

export const getBusinessHour = (now = new Date()) => {
  return Number(indiaHourFormatter.format(now));
};

export const isWithinBusinessHours = (now = new Date()) => {
  const hour = getBusinessHour(now);
  return hour >= BUSINESS_OPEN_HOUR && hour < BUSINESS_CLOSE_HOUR;
};

export const isWithinBusinessScheduleWindow = (value) => {
  if (!value) return false;

  const parts = indiaTimePartsFormatter.formatToParts(value);
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
  const minute = Number(
    parts.find((part) => part.type === "minute")?.value ?? "0",
  );

  if (hour < BUSINESS_OPEN_HOUR) return false;
  if (hour > BUSINESS_CLOSE_HOUR) return false;
  if (hour === BUSINESS_CLOSE_HOUR && minute > 0) return false;

  return true;
};

export const normalizeBookingType = (value) => {
  return value === BOOKING_TYPES.SCHEDULED
    ? BOOKING_TYPES.SCHEDULED
    : BOOKING_TYPES.INSTANT;
};

export const parseScheduledFor = (value) => {
  if (!value) return null;

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

export const isScheduledJob = (job) => {
  return normalizeBookingType(job?.booking_type) === BOOKING_TYPES.SCHEDULED;
};

export const shouldDispatchJobNow = (job, now = new Date()) => {
  if (!job || job.status !== "SEARCHING") {
    return false;
  }

  const scheduledFor = parseScheduledFor(job.scheduled_for);
  if (!scheduledFor) {
    return true;
  }

  return scheduledFor.getTime() <= now.getTime();
};

export const getInitialJobStatus = (bookingType, scheduledFor) => {
  if (
    normalizeBookingType(bookingType) === BOOKING_TYPES.SCHEDULED &&
    scheduledFor
  ) {
    return "SCHEDULED";
  }

  return "SEARCHING";
};

export const getSearchReferenceTime = (job) => {
  return (
    parseScheduledFor(job?.search_started_at) ??
    parseScheduledFor(job?.created_at)
  );
};
