import { supabase } from "../config/db.js";

export async function buildSupportContext(userId) {
  /* USER */
  const { data: profile } = await supabase
    .from("users")
    .select("name")
    .eq("id", userId)
    .single();

  /* ACTIVE JOB */
  const { data: activeJob, error: activeError } = await supabase
    .from("jobs")
    .select(
      `
      id,
      status,
      final_total,
      worker:workers!jobs_worker_id_fkey (
  id,
  name,
  phone
),
      created_at,
      destination
    `,
    )
    .eq("customer_id", userId)
    .in("status", ["ARRIVED", "ASSIGNED", "IN_PROGRESS", "AWAITING_APPROVAL"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (activeError) {
    console.log("ACTIVE JOB ERROR:", activeError);
  }

  /* LAST COMPLETED JOB */
  const { data: lastJob } = await supabase
    .from("jobs")
    .select(
      `
      id,
      status,
      final_total,
      completed_at
    `,
    )
    .eq("customer_id", userId)
    .eq("status", "COMPLETED")
    .order("completed_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return { profile, activeJob, lastJob };
}
