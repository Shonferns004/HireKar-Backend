import { supabase } from "../config/db.js";
import { dispatchJob } from "./dispatcher.js";

export function startJobListener() {

  console.log("Job listener started...");

  supabase
    .channel("jobs-search-listener")
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "jobs",
        filter: "status=eq.SEARCHING",
      },
      async (payload) => {
        const job = payload.new;

        console.log("New job detected:", job.id);

        // send job to dispatcher
        dispatchJob(job);
      },
    )
    .on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "jobs",
      },
      async (payload) => {
        const previous = payload.old;
        const job = payload.new;

        if (job?.status !== "SEARCHING") return;
        if (previous?.status === "SEARCHING") return;

        console.log("Job entered searching state:", job.id);
        dispatchJob(job);
      },
    )
    .subscribe();
}
