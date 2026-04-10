import { supabase } from "../config/db.js";
import { dispatchJob } from "../nexus/dispatcher.js";
import { parseScheduledFor } from "./jobScheduling.js";

const scheduledJobTimers = new Map();
const MAX_TIMEOUT_MS = 2_147_483_647;

export const clearScheduledJobActivation = (jobId) => {
  const existingTimer = scheduledJobTimers.get(jobId);
  if (!existingTimer) return;

  clearTimeout(existingTimer);
  scheduledJobTimers.delete(jobId);
};

export const activateScheduledJob = async (jobId) => {
  clearScheduledJobActivation(jobId);

  const { data: activatedJob, error } = await supabase
    .from("jobs")
    .update({
      status: "SEARCHING",
      search_started_at: new Date().toISOString(),
    })
    .eq("id", jobId)
    .eq("status", "SCHEDULED")
    .select()
    .single();

  if (error || !activatedJob) {
    return null;
  }

  await dispatchJob(activatedJob);
  return activatedJob;
};

export const scheduleJobActivation = (job) => {
  const jobId = job?.id;
  const scheduledFor = parseScheduledFor(job?.scheduled_for);

  if (!jobId || !scheduledFor) return;

  clearScheduledJobActivation(jobId);

  const delay = scheduledFor.getTime() - Date.now();
  if (delay <= 0) {
    void activateScheduledJob(jobId);
    return;
  }

  const timeoutMs = Math.min(delay, MAX_TIMEOUT_MS);
  const timer = setTimeout(() => {
    scheduledJobTimers.delete(jobId);

    if (delay > MAX_TIMEOUT_MS) {
      scheduleJobActivation(job);
      return;
    }

    void activateScheduledJob(jobId);
  }, timeoutMs);

  scheduledJobTimers.set(jobId, timer);
};

export const schedulePendingScheduledJobs = async () => {
  const { data: jobs, error } = await supabase
    .from("jobs")
    .select("id, scheduled_for")
    .eq("status", "SCHEDULED")
    .not("scheduled_for", "is", null);

  if (error || !jobs?.length) return;

  jobs.forEach((job) => scheduleJobActivation(job));
};
