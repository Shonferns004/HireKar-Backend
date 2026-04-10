import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv/config";
import { getMyJobs } from "../controllers/jobs.js";
import { normalizePhone } from "../utils/normalize.js";

export const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SERVICE_ROLE_API_KEY,
  {
    auth: { persistSession: false },
    autoRefreshToken: false,
  },
);

export const getUserIdByPhone = async (phone) => {
  if (!phone) return null;

  const { data, error } = await supabase
    .from("users")
    .select("id")
    .eq("phone", phone)
    .maybeSingle();

  if (error) {
    console.error("getUserIdByPhone error:", error);
    throw new Error("Failed to resolve user");
  }

  if (!data) return null;

  return data.id; // THIS is the UUID stored in jobs.customer_id
};

export const getWorkerIdByPhone = async (phone) => {
  const normalizedPhone = normalizePhone(phone);
  if (!normalizedPhone) return null;

  const { data, error } = await supabase
    .from("workers")
    .select("id")
    .eq("phone", normalizedPhone)
    .maybeSingle();

  if (error) {
    console.error("getWorkerIdByPhone error:", error);
    throw new Error("Failed to resolve worker");
  }

  return data?.id ?? null;
};

export async function fetchUserContext(userId) {
  const bookings = await getMyJobs(userId);
  return { bookings };
}
