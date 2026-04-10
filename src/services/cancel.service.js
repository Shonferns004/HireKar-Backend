// services/cancel.service.js

import { supabase } from "../config/db.js";

export async function cancelActiveBooking(userId) {
  /* 1 — fetch all jobs for user */

  const { data: jobs, error } = await supabase
    .from("jobs")
    .select("id,status,worker_id")
    .eq("customer_id", userId);

  if (error) {
    console.log("Fetch Jobs Error:", error);

    return {
      ok: false,
      message: "Unable to check bookings right now.",
    };
  }

  if (!jobs || jobs.length === 0) {
    return {
      ok: false,
      message: "No active booking found.",
    };
  }

  /* 2 — block cancel if ANY job is IN_PROGRESS */

  const hasInProgress = jobs.some((j) => j.status === "IN_PROGRESS");

  if (hasInProgress) {
    return {
      ok: false,
      message: "You have a booking in progress. You can’t cancel it.",
    };
  }

  /* 3 — find cancelable bookings */

  const cancelableJobs = jobs.filter((j) =>
    ["ASSIGNED", "AWAITING_APPROVAL", "ARRIVED", "SEARCHING"].includes(
      j.status,
    ),
  );

  if (cancelableJobs.length === 0) {
    return {
      ok: false,
      message: "No cancelable booking found.",
    };
  }

  /* 4 — cancel ALL cancelable jobs */

  const jobIds = cancelableJobs.map((j) => j.id);

  const { error: updateError } = await supabase
    .from("jobs")
    .update({
      status: "CANCELLED_BY_USER",
    })
    .in("id", jobIds);

  const workerIds = cancelableJobs
    .map((job) => job.worker_id)
    .filter(Boolean);

  if (workerIds.length > 0) {
    await supabase
      .from("workers")
      .update({
        is_on_job: false,
        current_job_id: null,
      })
      .in("id", workerIds);
  }

  if (updateError) {
    console.log("Cancel Error:", updateError);

    return {
      ok: false,
      message: "Unable to cancel booking right now.",
    };
  }

  /* 5 — success */

  return {
    ok: true,
    message: "Your booking has been cancelled successfully.",
  };
}
