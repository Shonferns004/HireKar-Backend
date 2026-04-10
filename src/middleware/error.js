import { StatusCodes } from "http-status-codes";

const errorHandler = (error, request, reply) => {

  let statusCode =
    error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR;

  let message =
    error.message || "Something went wrong, try again later";

  // Optional: handle Supabase duplicate error
  if (error.code === "23505") {
    statusCode = StatusCodes.BAD_REQUEST;
    message = "Duplicate value entered";
  }

  reply.code(statusCode).send({
    success: false,
    message,
  });
};

export default errorHandler;
