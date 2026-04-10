import { getAuthenticatedUser, getAuthenticatedWorker } from "../utils/auth.js";
import {
  calculateEstimatedFare,
  calculateFinalFare,
  generateOTP,
  getPriceRange,
} from "../utils/mapUtils.js";
import { getUserIdByPhone, supabase } from "../config/db.js";
import {
  ALLOWED_TRANSITIONS,
  calculateSkillPointsGain,
  TIERS,
} from "../config/pricing.js";
import { BadRequestError, NotFoundError } from "../errors/index.js";
import { StatusCodes } from "http-status-codes";
import {
  getInitialJobStatus,
  isWithinBusinessScheduleWindow,
  normalizeBookingType,
  parseScheduledFor,
} from "../utils/jobScheduling.js";
import { trySendPushNotification } from "../services/push.service.js";
import { scheduleJobActivation } from "../utils/scheduledJobTimers.js";

const ALLOWED_TIERS = ["beginner", "skilled", "professional", "expert"];
const ALLOWED_SIZES = ["small", "medium", "large"];
const WITHDRAWAL_PLATFORM_FEE = 10;

const hasCoordinates = (destination) => {
  return (
    typeof destination?.latitude === "number" &&
    typeof destination?.longitude === "number"
  );
};

export const setWorkerOnline = async (request, reply) => {
  const { worker } = await getAuthenticatedWorker(request);
  const workerId = worker.id;

  const { error } = await supabase.from("worker_status").upsert({
    worker_id: workerId,
    duty: true,
    state: "IDLE",
    last_location_at: new Date().toISOString(),
  });

  if (error) {
    console.log(error);
    return reply.code(500).send({ error: "Failed to go online" });
  }

  return reply.send({ success: true });
};

export const createWorkerJob = async (request, reply) => {
  const {
    type,
    destination,
    phone,
    workerTier,
    workSize,
    visitFee,
    jobCharge,
    estimatedTotal,
    minPrice,
    maxPrice,
    bookingType,
    scheduledFor,
    scheduledDate,
    scheduledTime,
  } = request.body;

  console.log(request.body);

  const user = await getAuthenticatedUser(request);
  const uid = user.id;

  // console.log(request.body);

  if (
    !type ||
    !destination ||
    !workerTier ||
    !workSize ||
    visitFee === undefined ||
    jobCharge === undefined ||
    estimatedTotal === undefined ||
    minPrice === undefined ||
    maxPrice === undefined
  ) {
    throw new BadRequestError("Missing required booking details");
  }
  if (
    !hasCoordinates(destination) ||
    Math.abs(destination.latitude) < 0.0001 ||
    Math.abs(destination.longitude) < 0.0001
  ) {
    return reply.code(400).send({
      success: false,
      message: "Invalid job location. GPS not ready.",
    });
  }

  const {
    address: destinationAddress,
    latitude: destinationLat,
    longitude: destinationLon,
  } = destination;

  if (!destinationAddress || !hasCoordinates(destination)) {
    throw new BadRequestError("Complete destination details are required");
  }

  if (!ALLOWED_TIERS.includes(workerTier)) {
    throw new BadRequestError("Invalid worker tier selected");
  }

  if (!ALLOWED_SIZES.includes(workSize)) {
    throw new BadRequestError("Invalid job size selected");
  }

  const normalizedBookingType = normalizeBookingType(bookingType);
  const parsedScheduledFor = parseScheduledFor(scheduledFor);

  if (normalizedBookingType === "instant" && !isWithinBusinessHours()) {
    throw new BadRequestError(BUSINESS_HOURS_MESSAGE);
  }

  if (normalizedBookingType === "scheduled") {
    if (!parsedScheduledFor) {
      throw new BadRequestError("A valid scheduled time is required");
    }

    if (parsedScheduledFor.getTime() <= Date.now()) {
      throw new BadRequestError("Scheduled jobs must be booked for a future time");
    }

    if (!isWithinBusinessScheduleWindow(parsedScheduledFor)) {
      throw new BadRequestError(
        "Scheduled bookings are available only between 8:00 AM and 8:00 PM.",
      );
    }
  }

  const initialStatus = getInitialJobStatus(
    normalizedBookingType,
    parsedScheduledFor,
  );

  try {
    const { data: job, error } = await supabase
      .from("jobs")
      .insert([
        {
          type,
          destination: {
            address: destinationAddress,
            latitude: destinationLat,
            longitude: destinationLon,
          },
          phone,
          requested_tier: workerTier,
          user_selected_size: workSize,
          estimated_total: estimatedTotal,
          visit_fee: visitFee,
          job_charge: jobCharge,
          min_price: minPrice,
          max_price: maxPrice,
          customer_id: uid,
          booking_type: normalizedBookingType,
          scheduled_for: parsedScheduledFor?.toISOString() ?? null,
          scheduled_date: scheduledDate ?? null,
          scheduled_time: scheduledTime ?? null,
          status: initialStatus,
          verification_otp: generateOTP(),
          created_at: new Date().toISOString(),
        },
      ])
      .select()
      .single();

    if (error) {
      console.log(error);
      throw new BadRequestError("Failed to create job");
    }

    if (job.status === "SCHEDULED") {
      scheduleJobActivation(job);
    }

    return reply.code(StatusCodes.CREATED).send({
      message: "Job created successfully",
      job,
    });
  } catch (error) {
    console.log("Backend Book worker error:", error);
    throw error;
  }
};

export const acceptJob = async (request, reply) => {
  const { jobId } = request.params;
  const { worker } = await getAuthenticatedWorker(request);
  const uid = worker.id;

  if (!jobId || !uid) {
    throw new BadRequestError("Job ID and UID are required");
  }

  try {
    if (!worker.on_duty) {
      throw new BadRequestError("You are offline");
    }

    // if (worker.service_type !== job.type) {
    //   throw new BadRequestError("This job is for a different service");
    // }

    if (worker.is_on_job) {
      throw new BadRequestError("You already have an active job");
    }

    // const tierRank = { beginner: 1, skilled: 2, professional: 3, expert: 4 };

    // if (tierRank[worker.tier] < tierRank[job.requested_tier]) {
    //   throw new BadRequestError("Your tier is too low for this job");
    // }

    const { data: updatedJob, error: updateError } = await supabase
      .from("jobs")
      .update({
        worker_phone: worker.phone,
        worker_id: uid,
        worker_lat: worker.latitude,
        worker_lng: worker.longitude,
        status: "ASSIGNED",
        accepted_at: new Date().toISOString(),
        worker_name: worker.name,
      })
      .eq("id", jobId)
      .eq("status", "SEARCHING")
      .is("worker_id", null)
      .select()
      .single();

    if (updateError || !updatedJob) {
      throw new BadRequestError("Another worker already accepted this job");
    }

    const { data, error } = await supabase
      .from("workers")
      .update({
        is_on_job: true,
        current_job_id: jobId,
      })
      .eq("id", uid)
      .select();

    console.log("WORKER UPDATE RESULT:", data);
    console.log("WORKER UPDATE ERROR:", error);

    await trySendPushNotification({
      userId: updatedJob.customer_id,
      app: "hire",
      title: "Worker assigned",
      body: `${worker.name} has accepted your ${updatedJob.type} booking.`,
      data: {
        jobId: updatedJob.id,
        status: updatedJob.status,
      },
    });

    return reply.code(StatusCodes.OK).send({
      message: "Job accepted successfully",
      job: updatedJob,
    });
  } catch (error) {
    console.error("Error accepting job:", error);
    throw error;
  }
};

export const updateJobStatus = async (request, reply) => {
  const { jobId } = request.params;
  const { status } = request.body;

  const user = await getAuthenticatedUser(request);
  const actorId = user.id;

  if (!jobId || !status) {
    throw new BadRequestError("Job ID and status are required");
  }

  try {
    // 1️⃣ fetch job
    const { data: job, error } = await supabase
      .from("jobs")
      .select("*")
      .eq("id", jobId)
      .single();

    if (error || !job) {
      throw new NotFoundError("Job not found");
    }

    // 2️⃣ determine role
    const isWorker = job.worker_id === actorId;
    const isCustomer = job.customer_id === actorId;

    if (!isWorker && !isCustomer) {
      throw new BadRequestError("You are not authorized for this job");
    }

    // 3️⃣ transition validation
    const allowedNext = ALLOWED_TRANSITIONS[job.status] || [];

    if (!allowedNext.includes(status)) {
      throw new BadRequestError(
        `Cannot change status from ${job.status} to ${status}`,
      );
    }

    // 4️⃣ role restrictions
    if (
      ["ARRIVED", "INSPECTING", "IN_PROGRESS", "COMPLETED"].includes(status) &&
      !isWorker
    ) {
      throw new BadRequestError("Only worker can update this status");
    }

    if (["APPROVED", "CANCELLED_BY_USER"].includes(status) && !isCustomer) {
      throw new BadRequestError("Only customer can perform this action");
    }

    // 5️⃣ update
    const { data: updatedJob, error: updateError } = await supabase
      .from("jobs")
      .update({ status })
      .eq("id", jobId)
      .select()
      .single();

    if (updateError) {
      throw new BadRequestError("Failed to update job status");
    }

    return reply.code(StatusCodes.OK).send({
      message: `Job status updated to ${status}`,
      job: updatedJob,
    });
  } catch (error) {
    console.error("Error updating job status:", error);
    throw error;
  }
};

export const getMyJobs = async (request, reply) => {
  const { id } = request.params;

  if (!id) {
    return reply.code(404).send({
      success: false,
      message: "User not found for this phone",
    });
  }

  try {
    const { data: jobs, error } = await supabase
      .from("jobs")
      .select(
        `
        id,
        type,
        status,
        destination,
        estimated_total,
        final_total,
        visit_fee,
        job_charge,
        worker_phone,
        worker_name,
        worker_lat,
        worker_lng,
        requested_tier,
        user_selected_size,
        worker_confirmed_size,
        cancellation_reason,
        cancellation_charge,
        inspection_at,
        completed_at,
        booking_type,
        scheduled_for,
        scheduled_date,
        scheduled_time,
        created_at,
        worker_id,
        customer_id
      `,
      )
      .eq("customer_id", id)
      .order("created_at", { ascending: false });

    return reply.code(200).send({
      success: true,
      message: "Jobs retrieved successfully",
      jobs: jobs || [],
    });
  } catch (error) {
    console.error("Error retrieving jobs:", error);
    throw error;
  }
};

export const getWorkerJobs = async (request, reply) => {
  const { id } = request.params;

  if (!id) {
    return reply.code(404).send({
      success: false,
      message: "User not found for this phone",
    });
  }

  try {
    const { data: jobs, error } = await supabase
      .from("jobs")
      .select(
        `
        id,
        type,
        status,
        destination,
        estimated_total,
        final_total,
        visit_fee,
        job_charge,
        requested_tier,
        user_selected_size,
        worker_confirmed_size,
        cancellation_reason,
        cancellation_charge,
        inspection_at,
        completed_at,
        booking_type,
        scheduled_for,
        scheduled_date,
        scheduled_time,
        created_at,
        worker_id,
        customer_id
      `,
      )
      .eq("worker_id", id)
      .order("created_at", { ascending: false });

    return reply.code(200).send({
      success: true,
      message: "Jobs retrieved successfully",
      jobs: jobs || [],
    });
  } catch (error) {
    console.error("Error retrieving jobs:", error);
    throw error;
  }
};

export const cancelJob = async (request, reply) => {
  const { jobId } = request.params;
  const { reason } = request.body;

  console.log(jobId);

  const user = await getAuthenticatedUser(request);
  const userId = user.id;

  const { data: job } = await supabase
    .from("jobs")
    .select("*")
    .eq("id", jobId)
    .single();

  if (!job) {
    throw new NotFoundError("Job not found");
  }

  const isCustomer = job.customer_id === userId;
  const isWorker = job.worker_id === userId;

  if (!isCustomer && !isWorker) {
    throw new BadRequestError("You are not authorized to cancel this job");
  }

  if (job.status === "COMPLETED") {
    throw new BadRequestError("Completed jobs cannot be cancelled");
  }

  if (job.status === "IN_PROGRESS") {
    throw new BadRequestError("Ongoing work cannot be cancelled");
  }
  if (job.status === "ASSIGNED") {
    const { data: worker } = await supabase
      .from("workers")
      .select("*")
      .eq("id", job.worker_id)
      .single();

    await supabase
      .from("workers")
      .update({
        is_on_job: false,
        current_job_id: null,
      })
      .eq("id", job.worker_id)
      .eq("current_job_id", jobId);
  }

  let newStatus = null;
  let cancellationCharge = 0;

  if (job.status === "SEARCHING") {
    newStatus = isWorker ? "CANCELLED_BY_WORKER" : "CANCELLED_BY_USER";
  } else if (job.status === "SCHEDULED") {
    newStatus = isWorker ? "CANCELLED_BY_WORKER" : "CANCELLED_BY_USER";
  } else if (job.status === "ASSIGNED") {
    newStatus = isWorker ? "CANCELLED_BY_WORKER" : "CANCELLED_BY_USER";
  } else if (["ARRIVED", "AWAITING_APPROVAL"].includes(job.status)) {
    newStatus = isWorker ? "CANCELLED_BY_WORKER" : "CANCELLED_BY_USER";
    cancellationCharge = job.visit_fee;
  }

  if (!newStatus) {
    throw new BadRequestError("This job cannot be cancelled at this stage");
  }

  // update job
  await supabase
    .from("jobs")
    .update({
      status: newStatus,
      cancellation_reason: reason,
      cancellation_charge: cancellationCharge,
      cancelled_at: new Date().toISOString(),
    })
    .eq("id", jobId);

  // release worker
  if (job.worker_id) {
    await supabase
      .from("workers")
      .update({
        is_on_job: false,
        current_job_id: null,
      })
      .eq("id", job.worker_id);
  }

  return reply.send({
    message: "Job cancelled successfully",
    cancellationCharge,
    status: newStatus,
  });
};

export const getWorkerProfile = async (request, reply) => {
  const { workerId } = request.params;

  if (!workerId) {
    throw new BadRequestError("Worker ID is required");
  }

  const { data: worker, error: workerError } = await supabase
    .from("workers")
    .select(
      "id, name, phone, email, status, skill_points, tier, service_type, rating, total_jobs_done",
    )
    .eq("id", workerId)
    .single();

  if (workerError || !worker) {
    throw new NotFoundError("Worker not found");
  }

  const { data: ratings, error: ratingsError } = await supabase
    .from("ratings")
    .select("id, rating, job_id, created_at")
    .order("created_at", { ascending: false })
    .eq("worker_id", workerId);

  if (ratingsError) {
    throw new BadRequestError("Unable to fetch worker ratings");
  }

  const toTenPointScale = (value) =>
    Number((Number(value) * 2).toFixed(1));
  const averageRating = worker.rating ? toTenPointScale(worker.rating) : 0;

  return reply.send({
    worker: {
      ...worker,
      average_rating: averageRating,
      ratings_count: ratings?.length ?? 0,
      completed_jobs: worker.total_jobs_done ?? 0,
      recent_reviews:
        ratings
          ?.filter((item) => item.rating !== null && item.rating !== undefined)
          .slice(0, 5)
          .map((item) => ({
            id: item.id,
            rating: toTenPointScale(item.rating),
            job_id: item.job_id,
            created_at: item.created_at,
          })) ?? [],
    },
  });
};

export const getWorkerRatings = async (request, reply) => {
  const { workerId } = request.params;

  if (!workerId) {
    throw new BadRequestError("Worker ID is required");
  }

  const { data: ratings, error } = await supabase
    .from("ratings")
    .select("id, rating, job_id, created_at")
    .order("created_at", { ascending: false })
    .eq("worker_id", workerId);

  if (error) {
    throw new BadRequestError("Unable to fetch worker ratings");
  }

  const toTenPointScale = (value) =>
    Number((Number(value) * 2).toFixed(1));

  const reviews =
    ratings
      ?.filter((item) => item.rating !== null && item.rating !== undefined)
      .map((item) => ({
        id: item.id,
        rating: toTenPointScale(item.rating),
        job_id: item.job_id,
        created_at: item.created_at,
      })) ?? [];

  return reply.send({
    ratings: reviews,
    ratings_count: reviews.length,
  });
};

export const getTopWorkers = async (request, reply) => {
  const requestedLimit = Number(request.query?.limit ?? 6);
  const limit = Number.isFinite(requestedLimit)
    ? Math.min(Math.max(requestedLimit, 1), 20)
    : 6;

  const { data: workers, error } = await supabase
    .from("workers")
    .select("id, name, worker_type, skill_points, rating, total_jobs")
    .order("skill_points", { ascending: false })
    .limit(limit);

  if (error) {
    console.error("Top workers fetch error:", error);
    return reply.code(500).send({ error: "Unable to fetch workers" });
  }

  if (!workers || workers.length === 0) {
    return reply.send({ workers: [] });
  }

  const mapped = workers.map((worker) => {
    return {
      id: worker.id,
      name: worker.name ?? "Worker",
      role: String(worker.worker_type ?? "Service").toUpperCase(),
      rating: Number(worker.rating ?? 0).toFixed(1),
      completedJobs: Number(worker.total_jobs ?? 0),
    };
  });

  return reply.send({ workers: mapped });
};

export const createWithdrawalRequest = async (request, reply) => {
  const { worker } = await getAuthenticatedWorker(request);
  const workerId = worker.id;
  const { amount, note } = request.body;

  const parsedAmount = Number(amount);

  if (!parsedAmount || parsedAmount <= 0) {
    throw new BadRequestError("A valid withdrawal amount is required");
  }

  if (parsedAmount <= WITHDRAWAL_PLATFORM_FEE) {
    throw new BadRequestError(
      `Withdrawal amount must be more than Rs ${WITHDRAWAL_PLATFORM_FEE}`,
    );
  }

  let completedJobsResult = await supabase
    .from("jobs")
    .select("final_total, estimated_total, payment_method")
    .eq("worker_id", workerId)
    .eq("status", "COMPLETED");

  if (completedJobsResult.error) {
    completedJobsResult = await supabase
      .from("jobs")
      .select("final_total, estimated_total")
      .eq("worker_id", workerId)
      .eq("status", "COMPLETED");
  }

  const requestsResult = await supabase
    .from("payout_requests")
    .select("amount, status")
    .eq("worker_id", workerId);

  const { data: completedJobs, error: jobsError } = completedJobsResult;
  const { data: existingRequests, error: requestsError } = requestsResult;

  if (jobsError || requestsError) {
    console.error("Withdrawal balance check error:", jobsError || requestsError);
    throw new BadRequestError("Unable to validate withdrawal balance");
  }

  const totalEarnings = (completedJobs ?? [])
    .filter((job) => String(job.payment_method ?? "ONLINE").toUpperCase() !== "CASH")
    .reduce(
    (sum, job) => sum + Number(job.final_total ?? job.estimated_total ?? 0),
    0,
  );
  const totalRequested = (existingRequests ?? [])
    .filter((item) => item.status !== "REJECTED")
    .reduce((sum, item) => sum + Number(item.amount ?? 0), 0);
  const availableBalance = Math.max(totalEarnings - totalRequested, 0);

  if (parsedAmount > availableBalance) {
    throw new BadRequestError("Withdrawal amount exceeds available balance");
  }

  const platformFee = WITHDRAWAL_PLATFORM_FEE;
  const payoutAmount = Math.max(parsedAmount - platformFee, 0);

  let insertResult = await supabase
    .from("payout_requests")
    .insert([
      {
        worker_id: workerId,
        worker_name: worker.name,
        worker_phone: worker.phone,
        amount: parsedAmount,
        platform_fee: platformFee,
        payout_amount: payoutAmount,
        note: note ?? null,
        status: "PENDING",
        requested_at: new Date().toISOString(),
      },
    ])
    .select()
    .single();

  if (insertResult.error) {
    const fallbackInsert = await supabase
      .from("payout_requests")
      .insert([
        {
          worker_id: workerId,
          worker_name: worker.name,
          worker_phone: worker.phone,
          amount: parsedAmount,
          note: note ?? null,
          status: "PENDING",
          requested_at: new Date().toISOString(),
        },
      ])
      .select()
      .single();

    insertResult = fallbackInsert;
  }

  const { data, error } = insertResult;

  if (error) {
    console.error("Withdrawal request error:", error);
    throw new BadRequestError("Unable to create withdrawal request");
  }

  return reply.send({
    message: "Withdrawal request sent to admin",
    fee: platformFee,
    request: data,
  });
};

export const getMyWithdrawalRequests = async (request, reply) => {
  const { worker } = await getAuthenticatedWorker(request);
  const workerId = worker.id;

  const { data, error } = await supabase
    .from("payout_requests")
    .select("*")
    .eq("worker_id", workerId)
    .order("requested_at", { ascending: false });

  if (error) {
    console.error("Get withdrawal requests error:", error);
    throw new BadRequestError("Unable to fetch withdrawal requests");
  }

  return reply.send({
    requests: data ?? [],
  });
};

export const getAllPayoutRequests = async (request, reply) => {
  const { data, error } = await supabase
    .from("payout_requests")
    .select("*")
    .order("requested_at", { ascending: false });

  if (error) {
    console.error("Get all payout requests error:", error);
    throw new BadRequestError("Unable to fetch payout requests");
  }

  return reply.send({
    requests: data ?? [],
  });
};

export const updatePayoutRequestStatus = async (request, reply) => {
  const { requestId } = request.params;
  const { status } = request.body;

  const allowedStatuses = ["PENDING", "APPROVED", "PAID", "REJECTED"];
  if (!allowedStatuses.includes(status)) {
    throw new BadRequestError("Invalid payout status");
  }

  const { data: existingRequest, error: existingError } = await supabase
    .from("payout_requests")
    .select("*")
    .eq("id", requestId)
    .single();

  if (existingError || !existingRequest) {
    console.error("Fetch payout request error:", existingError);
    throw new BadRequestError("Unable to update payout request");
  }

  const normalizedFee =
    Number(existingRequest.platform_fee ?? WITHDRAWAL_PLATFORM_FEE) || 0;
  const normalizedPayoutAmount = Math.max(
    Number(
      existingRequest.payout_amount ??
        Number(existingRequest.amount ?? 0) - normalizedFee,
    ) || 0,
    0,
  );

  let updateResult = await supabase
    .from("payout_requests")
    .update({
      status,
      processed_at: new Date().toISOString(),
      platform_fee: normalizedFee,
      payout_amount: normalizedPayoutAmount,
    })
    .eq("id", requestId)
    .select()
    .single();

  if (updateResult.error) {
    updateResult = await supabase
      .from("payout_requests")
      .update({
        status,
        processed_at: new Date().toISOString(),
      })
      .eq("id", requestId)
      .select()
      .single();
  }

  const { data, error } = updateResult;

  if (error || !data) {
    console.error("Update payout request error:", error);
    throw new BadRequestError("Unable to update payout request");
  }

  return reply.send({
    message: "Payout request updated",
    request: data,
  });
};

export const verifyArrival = async (request, reply) => {
  const { jobId } = request.params;
  const { otp } = request.body;

  const { worker } = await getAuthenticatedWorker(request);
  const workerId = worker.id;

  const { data: job } = await supabase
    .from("jobs")
    .select("*")
    .eq("id", jobId)
    .single();

  if (!job) throw new NotFoundError("Job not found");

  if (job.worker_id !== workerId) {
    throw new BadRequestError("Not your job");
  }

  if (job.verification_otp !== otp) {
    throw new BadRequestError("Incorrect OTP");
  }

  if (job.status !== "ASSIGNED") {
    throw new BadRequestError("You must accept job before verifying arrival");
  }

  const { data: updatedJob, error } = await supabase
    .from("jobs")
    .update({
      status: "ARRIVED",
      verification_otp: null,
      arrived_at: new Date().toISOString(),
    })
    .eq("id", jobId)
    .eq("worker_id", workerId)
    .eq("status", "ASSIGNED")
    .eq("verification_otp", otp)
    .select()
    .single();

  if (!updatedJob || error) {
    throw new BadRequestError("Invalid OTP or job already updated");
  }

  return reply.send({
    message: "Arrival verified",
    job: updatedJob,
  });
};

export const submitInspection = async (request, reply) => {
  const { jobId } = request.params;
  const { actualSize } = request.body;

  console.log(request.body);

  const { worker } = await getAuthenticatedWorker(request);
  const workerId = worker.id;

  const allowedSizes = ["small", "medium", "large"];
  if (!allowedSizes.includes(actualSize)) {
    throw new BadRequestError("Invalid job size");
  }

  const { data: job } = await supabase
    .from("jobs")
    .select("*")
    .eq("id", jobId)
    .eq("worker_id", workerId)
    .eq("status", "ARRIVED")
    .single();

  if (!job) throw new NotFoundError("Job not found");

  if (job.worker_id !== workerId) {
    throw new BadRequestError("Not authorized");
  }

  if (job.status !== "ARRIVED") {
    throw new BadRequestError("Inspection not allowed yet");
  }

  // calculate final price
  const finalFare = calculateFinalFare(
    job.type,
    actualSize,
    job.requested_tier,
  );

  const { data: updatedJob } = await supabase
    .from("jobs")
    .update({
      worker_confirmed_size: actualSize,
      final_total: finalFare.total,
      final_job_charge: finalFare.jobCharge,
      status: "AWAITING_APPROVAL",
      inspection_at: new Date().toISOString(),
    })
    .eq("id", jobId)
    .eq("worker_id", workerId)
    .eq("status", "ARRIVED")
    .select()
    .single();

  await trySendPushNotification({
    userId: updatedJob.customer_id,
    app: "hire",
    title: "Final price ready",
    body: "Your worker has submitted the final inspection price for approval.",
    data: {
      jobId: updatedJob.id,
      status: updatedJob.status,
    },
  });

  return reply.send({
    message: "Inspection submitted. Waiting for user approval.",
    job: updatedJob,
  });
};

export const approvePrice = async (request, reply) => {
  const { jobId } = request.params;

  const user = await getAuthenticatedUser(request);
  const customerId = user.id;

  const { data: job } = await supabase
    .from("jobs")
    .select("*")
    .eq("id", jobId)
    .single();

  if (!job) throw new NotFoundError("Job not found");

  if (job.customer_id !== customerId) {
    throw new BadRequestError("Not authorized");
  }

  if (job.status !== "AWAITING_APPROVAL") {
    throw new BadRequestError("Approval not required");
  }

  const { data: updatedJob } = await supabase
    .from("jobs")
    .update({
      status: "IN_PROGRESS",
      approved_at: new Date().toISOString(),
    })
    .eq("id", jobId)
    .select()
    .single();

  await trySendPushNotification({
    userId: updatedJob.worker_id,
    app: "worker",
    title: "Work approved",
    body: "The customer approved the price. You can start the job now.",
    data: {
      jobId: updatedJob.id,
      status: updatedJob.status,
    },
  });

  return reply.send({
    message: "Price approved. Work started.",
    job: updatedJob,
  });
};

export const completeJob = async (request, reply) => {
  const { jobId } = request.params;
  const { paymentMethod } = request.body ?? {};

  const { worker } = await getAuthenticatedWorker(request);
  const workerId = worker.id;

  const normalizedPaymentMethod =
    String(paymentMethod ?? "ONLINE").trim().toUpperCase();

  if (!["CASH", "ONLINE"].includes(normalizedPaymentMethod)) {
    throw new BadRequestError("Payment method must be CASH or ONLINE");
  }

  const { data: job } = await supabase
    .from("jobs")
    .select("*")
    .eq("id", jobId)
    .single();

  const { data: workerRecord } = await supabase
    .from("workers")
    .select("total_jobs_done")
    .eq("id", workerId)
    .single();

  if (!job) throw new NotFoundError("Job not found");

  if (job.worker_id !== workerId) {
    throw new BadRequestError("Not authorized");
  }

  if (job.status !== "IN_PROGRESS") {
    throw new BadRequestError("Cannot complete yet");
  }

  let completionResult = await supabase
    .from("jobs")
    .update({
      status: "COMPLETED",
      completed_at: new Date().toISOString(),
      payment_method: normalizedPaymentMethod,
      payment_status: "COLLECTED",
    })
    .eq("id", jobId);

  if (completionResult.error) {
    completionResult = await supabase
      .from("jobs")
      .update({
        status: "COMPLETED",
        completed_at: new Date().toISOString(),
      })
      .eq("id", jobId);
  }

  if (completionResult.error) {
    console.error("Complete job error:", completionResult.error);
    throw new BadRequestError("Unable to complete job");
  }

  await supabase
    .from("jobs")
    .update({
      payment_method: normalizedPaymentMethod,
      payment_status: "COLLECTED",
    })
    .eq("id", jobId);

  // free worker
  await supabase
    .from("workers")
    .update({
      is_on_job: false,
      current_job_id: null,
      total_jobs_done: Number(workerRecord?.total_jobs_done ?? 0) + 1,
    })
    .eq("id", workerId);

  await trySendPushNotification({
    userId: job.customer_id,
    app: "hire",
    title: "Work completed",
    body: "Your worker marked the job as done. Please complete the payment.",
    data: {
      jobId,
      status: "COMPLETED",
    },
  });

  return reply.send({ message: "Job completed" });
};

export const rateWorker = async (request, reply) => {
  const { jobId } = request.params;
  const { rating } = request.body;

  const user = await getAuthenticatedUser(request);
  const customerId = user.id;

  if (typeof rating !== "number" || rating < 1 || rating > 5) {
    throw new BadRequestError("Rating must be between 1 and 5");
  }

  const { data: job } = await supabase
    .from("jobs")
    .select("*")
    .eq("id", jobId)
    .single();

  if (job.customer_id !== customerId) {
    throw new BadRequestError("Not authorized");
  }

  if (job.status !== "COMPLETED") {
    throw new BadRequestError("Job not completed yet");
  }

  const completedAt = new Date(job.completed_at);
  const now = new Date();

  const diffHours = (now - completedAt) / (1000 * 60 * 60);

  if (diffHours > 48) {
    throw new BadRequestError("Rating window expired");
  }

  const { data: existing, error: ratingErr } = await supabase
    .from("ratings")
    .select("id")
    .eq("job_id", jobId)
    .maybeSingle();

  if (existing) {
    throw new BadRequestError("Job already rated");
  }

  // add rating
  await supabase.from("ratings").insert([
    {
      job_id: jobId,
      worker_id: job.worker_id,
      rating,
    },
  ]);

  // add skill points
  const gained = calculateSkillPointsGain({
    rating,
    jobSize: job.worker_confirmed_size,
    completedOnTime: true,
    wasCancelled: false,
  });

  await supabase.rpc("increment_worker_points", {
    wid: job.worker_id,
    pts: gained,
  });

  const { data: workerRatings } = await supabase
    .from("ratings")
    .select("rating")
    .eq("worker_id", job.worker_id);

  const ratingValues =
    workerRatings?.map((item) => Number(item.rating)).filter(Boolean) ?? [];
  const nextAverageRating =
    ratingValues.length > 0
      ? Number(
          (
            ratingValues.reduce((sum, value) => sum + value, 0) /
            ratingValues.length
          ).toFixed(1),
        )
      : 0;

  await supabase
    .from("workers")
    .update({
      rating: nextAverageRating,
    })
    .eq("id", job.worker_id);

  return reply.send({ message: "Rating submitted" });
};

export const toggleDuty = async (request, reply) => {
  const { worker } = await getAuthenticatedWorker(request);
  const workerId = worker.id;

  const { onDuty } = request.body;

  const { data } = await supabase
    .from("workers")
    .update({
      on_duty: onDuty,
      last_seen: new Date().toISOString(),
    })
    .eq("id", workerId)
    .select()
    .single();

  if (onDuty) {
    await supabase.from("worker_status").upsert({
      worker_id: workerId,
      duty: true,
      state: "IDLE",
      last_location_at: new Date(),
    });
  } else {
    await supabase
      .from("worker_status")
      .update({
        duty: false,
        state: "OFFLINE",
        current_job_id: null,
      })
      .eq("worker_id", workerId);
  }

  return reply.send({
    message: onDuty ? "You are online" : "You are offline",
    worker: data,
  });
};

export const updateWorkerLocation = async (request, reply) => {
  const { worker } = await getAuthenticatedWorker(request);
  const workerId = worker.id;

  const { latitude, longitude } = request.body;

  const { error } = await supabase.rpc("update_worker_location", {
    wid: workerId,
    wlat: latitude,
    wlng: longitude,
  });

  await supabase
    .from("jobs")
    .update({
      worker_lat: latitude,
      worker_lng: longitude,
    })
    .eq("worker_id", workerId)
    .eq("status", "ASSIGNED");

  if (error) {
    console.log(error);
    return reply.code(500).send({ error: "Location update failed" });
  }

  await supabase
    .from("workers")
    .update({
      latitude,
      longitude,
      last_seen: new Date(),
    })
    .eq("id", workerId);

  return reply.send({ message: "Location updated" });
};

export const getPrices = async (request, reply) => {
  let { type, workSize } = request.body;
  console.log(request.body);

  type = type?.toLowerCase().trim();
  workSize = workSize?.toLowerCase().trim();

  if (!type || !workSize) {
    throw new BadRequestError("Type and workSize are required");
  }

  const allowedSizes = ["small", "medium", "large"];
  if (!allowedSizes.includes(workSize)) {
    throw new BadRequestError("Invalid work size");
  }

  try {
    const options = TIERS.map((tier) => {
      const estimate = calculateEstimatedFare(type, workSize, tier);
      const range = getPriceRange(type, tier);

      return {
        tier,
        visitFee: estimate.visitFee,
        jobCharge: estimate.jobCharge,
        total: estimate.total,
        minPrice: range.min,
        maxPrice: range.max,
        estimated: estimate.estimated,
      };
    });

    return reply.send({
      message: "Price options fetched",
      serviceType: type,
      workSize,
      options,
    });
  } catch (err) {
    console.log("Pricing error:", err);
    throw new BadRequestError("Failed to calculate pricing");
  }
};

export const updateLocation = async (request, reply) => {
  const { worker } = await getAuthenticatedWorker(request);
  const workerId = worker.id;
  const { jobId } = request.body;

  const { data: jobs } = await supabase
    .from("jobs")
    .update({
      worker_lat: latitude,
      worker_lng: longitude,
    })
    .eq("id", jobId);
  return reply.send({ jobs });
};

export const updateJobLocation = async (request, reply) => {
  try {
    const { worker } = await getAuthenticatedWorker(request);
    const workerId = worker.id;

    const { jobId, latitude, longitude } = request.body;

    if (
      !jobId ||
      typeof latitude !== "number" ||
      typeof longitude !== "number"
    ) {
      throw new BadRequestError("Invalid coordinates");
    }

    const { data: job, error } = await supabase
      .from("jobs")
      .select("worker_id, status")
      .eq("id", jobId)
      .single();

    if (error || !job) {
      throw new NotFoundError("Job not found");
    }

    if (job.worker_id !== workerId) {
      throw new BadRequestError("Not your job");
    }

    // update job tracking location
    const { error: updateError } = await supabase
      .from("jobs")
      .update({
        worker_lat: latitude,
        worker_lng: longitude,
        last_location_at: new Date().toISOString(),
      })
      .eq("id", jobId)
      .eq("worker_id", workerId);

    if (updateError) {
      console.log(updateError);
      throw new BadRequestError("Location update failed");
    }

    return reply.send({ ok: true });
  } catch (err) {
    console.error("Location update error:", err);
    throw err;
  }
};
