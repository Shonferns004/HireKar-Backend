import {
  createWorkerJob,
  acceptJob,
  updateJobStatus,
  getMyJobs,
  cancelJob,
  verifyArrival,
  submitInspection,
  approvePrice,
  completeJob,
  rateWorker,
  toggleDuty,
  updateWorkerLocation,
  getPrices,
  getWorkerJobs,
  getWorkerProfile,
  getWorkerRatings,
  getTopWorkers,
  updateLocation,
  updateJobLocation,
  setWorkerOnline,
  createWithdrawalRequest,
  getMyWithdrawalRequests,
  getAllPayoutRequests,
  updatePayoutRequestStatus,
} from "../controllers/jobs.js";

export const jobsRoutes = async (fastify, options) => {
  fastify.post("/jobs", createWorkerJob);
  fastify.post("/worker/online", setWorkerOnline);

  fastify.get("/jobs/my/:id", getMyJobs);
  fastify.get("/jobs/worker/my/:id", getWorkerJobs);
  fastify.get("/workers/:workerId/profile", getWorkerProfile);
  fastify.get("/workers/:workerId/ratings", getWorkerRatings);
  fastify.get("/workers/top", getTopWorkers);
  fastify.get("/worker/withdrawals", getMyWithdrawalRequests);
  fastify.get("/admin/payouts", getAllPayoutRequests);

  fastify.patch("/jobs/:jobId/cancel", cancelJob);

  fastify.patch("/jobs/:jobId/approve", approvePrice);
  fastify.post("/jobs/:jobId/rate", rateWorker);
  fastify.patch("/jobs/accept/:jobId", acceptJob);

  fastify.patch("/jobs/:jobId/arrived", verifyArrival);
  fastify.patch("/jobs/:jobId/inspect", submitInspection);

  fastify.patch("/jobs/:jobId/complete", completeJob);

  fastify.patch("/jobs/:uid/:jobId/status", updateJobStatus);
  fastify.post("/jobs/get-prices", getPrices);

  fastify.patch("/worker/duty", toggleDuty);
  fastify.post("/worker/withdrawals", createWithdrawalRequest);
  fastify.patch("/admin/payouts/:requestId", updatePayoutRequestStatus);

  fastify.post("/worker/location", updateWorkerLocation);
  // fastify.post("/worker/update-location", updateLocation);
  fastify.post("/worker/job/location", updateJobLocation);
};
