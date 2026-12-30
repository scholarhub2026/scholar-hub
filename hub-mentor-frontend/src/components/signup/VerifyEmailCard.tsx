import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "../ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLoginMutation } from "@/api/auth/login";
import { useVerifyEmailMutation } from "@/api/auth/verify-email";

type Props = { userId: string; email: string; password: string };

/**
 * Shown right after sign-up: enter the 6-digit code from the email. A correct code
 * signs the user in with the password they just chose (kept in memory only).
 */
const VerifyEmailCard = ({ userId, email, password }: Props) => {
  const [otp, setOtp] = useState("");
  const navigate = useNavigate();
  const verify = useVerifyEmailMutation();
  const login = useLoginMutation("Email verified. Welcome to Scholar Hub!");
  const isPending = verify.isPending || login.isPending;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    verify.mutate(
      { userId, otp },
      {
        onSuccess: () =>
          // The email is verified now, so if this fails they sign in by hand.
          login.mutate({ email, password }, { onError: () => navigate("/login") }),
      },
    );
  };

  return (
    <Card className="rounded-2xl border-slate-200/80 shadow-lg shadow-slate-900/5">
      <form onSubmit={submit}>
        <CardHeader className="text-start">
          <CardTitle className="font-display text-2xl">Verify your email</CardTitle>
          <CardDescription>
            Your account is ready. Enter the 6-digit code we sent to {email}.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <Label htmlFor="otp">Verification code</Label>
          <Input
            id="otp"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="6-digit code"
            className="tracking-[0.4em]"
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
          />
        </CardContent>
        <CardFooter className="flex flex-col gap-2">
          <Button
            type="submit"
            className="h-11 w-full text-base"
            disabled={otp.length !== 6 || isPending}
          >
            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Verify email
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="w-full"
            disabled={isPending}
            onClick={() => navigate("/login")}
          >
            Skip for now
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
};

export default VerifyEmailCard;
