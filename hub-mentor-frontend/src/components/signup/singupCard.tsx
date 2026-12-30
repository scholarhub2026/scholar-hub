import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "../ui/card";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useForm } from "react-hook-form";
import { TSignupFormValues } from "@/types/loginPage";
import { useSignupMutation } from "@/api/auth/signin";
import { useState } from "react";
import VerifyEmailCard from "./VerifyEmailCard";
import PasswordField from "../reusable/PasswordFeild";
const SignUpCard = () => {
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<TSignupFormValues>();
  const { mutate, isPending } = useSignupMutation();
  const onSubmit = (data: TSignupFormValues) => {
    mutate(data, {
      onSuccess: (res) =>
        setCreated({
          userId: res.data?.data?.userId,
          email: data.email,
          password: data.password,
        }),
    });
  };
  // Set once the account exists: the form is replaced by the email-code step.
  const [created, setCreated] = useState<{
    userId: string;
    email: string;
    password: string;
  } | null>(null);

  if (created) return <VerifyEmailCard {...created} />;

  return (
    <Card className="rounded-2xl border-slate-200/80 shadow-lg shadow-slate-900/5">
      <form onSubmit={handleSubmit(onSubmit)}>
        <CardHeader className="text-start">
          <CardTitle className="font-display text-2xl">Create an account</CardTitle>
          <CardDescription>
            Join Scholar Hub and start your learning journey
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-start">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="firstName">First Name</Label>
              <Input
                id="firstName"
                placeholder="First Name"
                error={errors?.firstName?.message}
                {...register("firstName", {
                  required: "First Name is required",
                })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="lastName">Last Name</Label>
              <Input
                id="lastName"
                placeholder="Last Name"
                {...register("lastName", { required: "Lastname is required" })}
                error={errors?.lastName?.message}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              placeholder="Enter your email"
              type="email"
              {...register("email", {
                required: "Email is required",
                pattern: {
                  value: /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/,
                  message: "Invalid email address",
                },
              })}
              error={errors?.email?.message}
            />
          </div>
          <div className="space-y-2">
              <Label htmlFor="phoneNumber">Phone Number</Label>
              <Input
                id="phoneNumber"
                placeholder="Phone Number"
                {...register("phoneNumber", { required: "Phone number is required" })}
                error={errors?.phoneNumber?.message}
              />
            </div>

            <PasswordField register={register} fieldname="password" errors={errors} watch={watch}/>
            <PasswordField register={register} fieldname="confirmPassword" errors={errors}  watch={watch}/>
      
       
          <div className="flex items-center space-x-2">
            <input
              {...register("terms", { required: "You must accept the terms" })}
              type="checkbox"
              id="terms"
              className="rounded border-gray-300 text-primary focus:ring-primary"
            />
            <Label htmlFor="terms" className="text-xs">
              I agree to the{" "}
              <Link to="/terms" target="_blank" className="text-primary hover:underline">
                terms and conditions
              </Link>
            </Label>
            {errors?.terms && (
              <p className="text-xs text-red-500">{errors.terms.message}</p>
            )}
          </div>
        </CardContent>
        <CardFooter className="flex flex-col">
          <Button type="submit" disabled={isPending} className="h-11 w-full text-base shadow-md shadow-primary/20">
            Create Account
          </Button>
          <div className="mt-6 text-center text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link to="/login" className="text-primary hover:underline">
              Sign in
            </Link>
          </div>
        </CardFooter>
      </form>
    </Card>
  );
};

export default SignUpCard;
