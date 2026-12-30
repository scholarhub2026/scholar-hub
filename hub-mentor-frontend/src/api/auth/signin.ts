import axiosInstance from "@/lib/axios";
import { APIErrorResponse, TSignupFormValues } from "@/types/loginPage";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";

const signinFn=async(Variables:TSignupFormValues)=>{
    const data=await axiosInstance.post("/auth/signin",Variables);
    return data;
}

export const useSignupMutation=()=>{
    return useMutation({
        mutationFn:signinFn,
        onError:(error:APIErrorResponse)=>{
            toast.error(error.response?.data?.message || "Signup failed");
        }
    })
}