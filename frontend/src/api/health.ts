import { useQuery } from "@tanstack/react-query";
import { healthResponseSchema } from "@capstone/shared";
import { apiFetch } from "./client";

// One hook per backend resource; copy this pattern for each feature.
export function useHealth() {
  return useQuery({
    queryKey: ["health"],
    queryFn: () => apiFetch("/health", healthResponseSchema),
  });
}
