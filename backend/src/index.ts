import express from "express";
import type { HealthResponse } from "@capstone/shared";

const app = express();
app.use(express.json());

app.get("/health", (_req, res) => {
  const body: HealthResponse = { status: "ok" };
  res.json(body);
});

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => {
  console.log(`backend listening on http://localhost:${port}`);
});
