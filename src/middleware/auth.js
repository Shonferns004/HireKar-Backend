import jwt from "jsonwebtoken";
import NotFoundError from "../errors/not-found.js";
import UnauthenticatedError from "../errors/unauthenticated.js";
import { supabase } from "../config/db.js";

const auth = async (request, reply) => {
  const authHeader = request.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new UnauthenticatedError("Authentication invalid");
  }

  const token = authHeader.split(" ")[1];

  try {
    const payload = jwt.verify(
      token,
      process.env.ACCESS_TOKEN_SECRET
    );

    const { data: user, error } = await supabase
      .from("users")
      .select("id, phone, role")
      .eq("id", payload.id)
      .single();

    if (error || !user) {
      throw new NotFoundError("User not found");
    }

    // Attach user to request
    request.user = {
      id: user.id,
      phone: user.phone,
      role: user.role,
    };

  } catch (error) {
    throw new UnauthenticatedError("Authentication invalid");
  }
};

export default auth;
