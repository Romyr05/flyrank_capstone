import { planSchema } from "@capstone/shared";
import { useHealth } from "./api/health";

export default function App() {
  const health = useHealth();

  return (
    <main>
      <h1>Capstone</h1>
      {/* Read from the shared package: proves the workspace link works. */}
      <p>Plans: {planSchema.options.join(", ")}</p>
      <p>
        Backend:{" "}
        {health.isPending
          ? "checking…"
          : health.isError
            ? `down (${health.error.message})`
            : health.data.status}
      </p>
    </main>
  );
}
