import { supabase } from "../config/db.js";
import { normalizePhone } from "./normalize.js";

export const getAuthenticatedUser = async (request) => {
  const authHeader = request.headers.authorization;

  if (!authHeader) {
    throw new Error("No authorization header");
  }

  const token = authHeader.split(" ")[1];

  const { data, error } = await supabase.auth.getUser(token);

  if (error || !data?.user) {
    throw new Error("Invalid or expired session");
  }

  return data.user;
};

export const getAuthenticatedWorker = async (request) => {
  const user = await getAuthenticatedUser(request);
  const normalizedPhone = normalizePhone(user?.phone);

  if (!normalizedPhone) {
    throw new Error("Worker phone not found in session");
  }

  const { data: worker, error } = await supabase
    .from("workers")
    .select("*")
    .eq("phone", normalizedPhone)
    .single();

  if (error || !worker) {
    throw new Error("Worker record not found for authenticated phone");
  }

  return { user, worker };
};
