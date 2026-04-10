import cron from "node-cron";
import { supabase } from "../config/db.js";
import { dispatchJob } from "../nexus/dispatcher.js";
import { getSearchReferenceTime } from "./jobScheduling.js";

cron.schedule("*/2 * * * *", async () => {
  try {
    console.log("Checking job scheduling state...");

    const now = new Date();
    const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);

    const { data: scheduledJobs, error: scheduledJobsError } = await supabase
      .from("jobs")
      .select("*")
      .eq("status", "SCHEDULED")
      .lte("scheduled_for", now.toISOString());

    if (scheduledJobsError) {
      console.log("Scheduled jobs fetch error:", scheduledJobsError);
    } else if (scheduledJobs?.length) {
      for (const job of scheduledJobs) {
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
          console.log("Failed to activate scheduled job:", job.id, activateError);
          continue;
        }

        await dispatchJob(activatedJob);
      }
    }

    const { data: searchingJobs, error } = await supabase
      .from("jobs")
      .select("id, phone, created_at, scheduled_for, search_started_at")
      .eq("status", "SEARCHING");

    if (error) {
      console.log("Auto-cancel fetch error:", error);
      return;
    }

    const staleJobs =
      searchingJobs?.filter((job) => {
        const searchReference = getSearchReferenceTime(job);
        return (
          searchReference &&
          searchReference.getTime() < fiveMinutesAgo.getTime()
        );
      }) ?? [];

    if (staleJobs.length === 0) {
      console.log("No stale jobs");
      return;
    }

    for (const job of staleJobs) {
      await supabase
        .from("jobs")
        .update({
          status: "AUTO_CANCELLED",
          cancelled_at: new Date().toISOString(),
          cancellation_reason: "No workers available",
        })
        .eq("id", job.id);

      console.log(`Job ${job.id} auto cancelled`);
    }
  } catch (err) {
    console.error("Auto cancel cron error:", err);
  }
});
