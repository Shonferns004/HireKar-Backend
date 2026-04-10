import { supabase } from "../config/db.js";
import { shouldDispatchJobNow } from "../utils/jobScheduling.js";

export async function dispatchJob(job) {
  console.log("Dispatching job:", job.id);

  // check job still needs worker
  const { data: fresh } = await supabase
    .from("jobs")
    .select("status")
    .eq("id", job.id)
    .single();

  if (!fresh || fresh.status !== "SEARCHING") {
    console.log("Dispatch skipped, already assigned:", job.id);
    return;
  }

  if (!shouldDispatchJobNow(job)) {
    console.log("Dispatch skipped, job is scheduled for later:", job.id);
    return;
  }

  // find nearby workers
  const { data: workers, error } = await supabase.rpc("nearby_workers", {
    job_lat: Number(job.destination.latitude),
    job_lng: Number(job.destination.longitude),
    radius_meters: 6000,
    service: String(job.type),
  });
  if (error) {
    console.log("Nearby worker lookup failed:", error);
    return;
  }

  if (!workers || workers.length === 0) {
    console.log("No workers found");
    return;
  }

  // sequential offer
  for (const worker of workers) {
    console.log("Offering job to worker:", worker.worker_id);

    // create offer
    const { data: offer, error: offerError } = await supabase
      .from("job_offers")
      .insert({
        job_id: job.id,
        worker_id: worker.worker_id,
      })
      .select()
      .single();

    if (offerError || !offer) {
      console.log("Offer creation failed:", worker.worker_id, offerError);
      continue;
    }

    // mark reserved
    await supabase
      .from("worker_status")
      .update({
        state: "RESERVED",
        last_offer_at: new Date().toISOString(),
      })
      .eq("worker_id", worker.worker_id);

    // wait 12 seconds
    await new Promise((res) => setTimeout(res, 12000));

    // check response
    const { data: updatedOffer } = await supabase
      .from("job_offers")
      .select("response")
      .eq("id", offer.id)
      .single();

    if (updatedOffer?.response === "ACCEPTED") {
      console.log("Worker accepted!");
      return;
    }

    // timeout
    console.log("Worker timed out");

    await supabase
      .from("job_offers")
      .update({
        response: "TIMED_OUT",
        responded_at: new Date(),
      })
      .eq("id", offer.id);

    await supabase
      .from("worker_status")
      .update({ state: "IDLE" })
      .eq("worker_id", worker.worker_id);
  }

  // nobody accepted
  console.log("No worker accepted during current dispatch window:", job.id);
}
