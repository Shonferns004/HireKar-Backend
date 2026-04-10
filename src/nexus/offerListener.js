import { supabase } from "../config/db.js";

export function startOfferListener() {
  console.log("Offer response listener started...");

  supabase
    .channel("offer-response-listener")
    .on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "job_offers",
      },
      async (payload) => {
        const offer = payload.new;

        if (offer.response !== "ACCEPTED") return;

        console.log("Worker accepted job:", offer.worker_id);

        await finalizeAssignment(offer.job_id, offer.worker_id);
      },
    )
    .subscribe();
}

async function finalizeAssignment(jobId, workerId) {
  // check job still searching (prevents double assignment)
  const { data: job } = await supabase
    .from("jobs")
    .select("*")
    .eq("id", jobId)
    .single();
  
  const { data: worker } = await supabase
    .from("workers")
    .select("name, phone, latitude, longitude")
    .eq("id", workerId)
    .single();

  if (!job || job.status !== "SEARCHING") {
    console.log("Job already assigned, ignoring...");
    return;
  }

  // assign worker
  await supabase
    .from("jobs")
    .update({
      worker_id: workerId,
      worker_name: worker?.name,
      worker_phone: worker?.phone,
      worker_lat: worker?.latitude,
      worker_lng: worker?.longitude,
      status: "ASSIGNED",
      assigned_at: new Date().toISOString(),
    })
    .eq("id", jobId);

  await supabase
    .from("workers")
    .update({
      is_on_job: true,
      current_job_id: jobId,
    })
    .eq("id", workerId);

  // update worker state
  await supabase
    .from("worker_status")
    .update({
      state: "EN_ROUTE",
      current_job_id: jobId,
    })
    .eq("worker_id", workerId);

  console.log("Job assigned successfully:", jobId);
}
