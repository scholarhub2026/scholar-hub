import { QueryClient } from "@tanstack/react-query";

/** Retrying a 4xx can't help; it only delays the "not found" message by seconds. */
export const shouldRetry = (failureCount: number, error: unknown): boolean => {
  const status = (error as { response?: { status?: number } })?.response?.status;
  if (status && status >= 400 && status < 500) return false;
  return failureCount < 2;
};

export const createQueryClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: shouldRetry } } });
