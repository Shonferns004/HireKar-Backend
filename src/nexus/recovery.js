import { supabase } from "../config/db.js";
import { dispatchJob } from "./dispatcher.js";
import { shouldDispatchJobNow } from "../utils/jobScheduling.js";

export async function recoverPendingJobs() {

  console.log("Running dispatch recovery...");

  // find all pending instant jobs and due scheduled jobs
  const { data: jobs, error } = await supabase
    .from("jobs")
    .select("*")
    .in("status", ["SEARCHING", "SCHEDULED"]);

  if (error) {
    console.log("Recovery error:", error);
    return;
  }

  if (!jobs || jobs.length === 0) {
    console.log("No pending jobs.");
    return;
  }

  console.log(`Recovering ${jobs.length} jobs...`);

  for (const job of jobs) {
    if (job.status === "SCHEDULED" && shouldDispatchJobNow({ ...job, status: "SEARCHING" })) {
      const { data: activatedJob, error: activateError } = await supabase
        .from("jobs")
        .update({
          status: "SEARCHING",
          search_started_at: new Date().toISOString(),
        })
        .eq("id", job.id)
        .eq("status", "SCHEDULED")
        .select()
        .single();

      if (activateError || !activatedJob) {
        console.log("Failed to activate scheduled job during recovery:", job.id);
        continue;
      }

      console.log("Re-dispatching scheduled job:", job.id);
      await dispatchJob(activatedJob);
      continue;
    }

    if (!shouldDispatchJobNow(job)) {
      continue;
    }

    console.log("Re-dispatching job:", job.id);
    await dispatchJob(job);
  }
}
