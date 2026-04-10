const notFound = (request, reply) => {
  reply.code(404).send({
    success: false,
    message: "Route does not exist",
  });
};

export default notFound;
