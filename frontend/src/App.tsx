import { planSchema } from "@capstone/shared";

export default function App() {
  return (
    <main>
      <h1>Capstone</h1>
      {/* Read from the shared package: proves the workspace link works. */}
      <p>Plans: {planSchema.options.join(", ")}</p>
    </main>
  );
}
