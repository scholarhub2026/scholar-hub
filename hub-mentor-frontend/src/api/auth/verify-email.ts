import axiosInstance from "@/lib/axios";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { APIErrorResponse } from "@/types/loginPage";

// POST /api/auth/verify/:id — confirm the 6-digit code sent at sign-up.
export const useVerifyEmailMutation = () =>
  useMutation({
    mutationFn: async ({ userId, otp }: { userId: string; otp: string }) =>
      (await axiosInstance.post(`/auth/verify/${userId}`, { otp })).data,
    onSuccess: () => toast.success("Email verified. You can sign in now."),
    onError: (error: APIErrorResponse) =>
      toast.error(error.response?.data?.message || "Couldn't verify that code"),
  });
