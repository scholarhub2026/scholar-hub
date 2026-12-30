import DashboardLayout from "../dashboard/DashboardLayout";
import { useAuth } from "@/auth/AuthProvider";
import { roleSlug } from "@/config/roles";
import PageHeader from "@/components/shared/PageHeader";
import { Label } from "../ui/label";
import { User } from "lucide-react";
import { Input } from "../ui/input";
import { ProfileFormData } from "@/types/profilePage";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { useUpdateMentorMutation } from "@/api/mentor/update-mentor";
import { useUpdatePasswordMutation } from "@/api/auth/updatePassword";
import { useEffect, useState } from "react";
import { useGetMentorQuery } from "@/api/mentor/get-mentor";

const UpdatePassword = () => {
  const {
    register,
    watch,
    formState: { errors },
    handleSubmit,
  } = useForm<ProfileFormData>();

  const { user } = useAuth();
  const userId = user?.id;
  const role = roleSlug(user?.role);

  const { mutate: updatePassword } = useUpdatePasswordMutation();
  const { mutate: updateAvailability } = useUpdateMentorMutation();

  const [isAvailable, setIsAvailable] = useState(false);

  const { data } = useGetMentorQuery({
    id: userId,
    page: 1,
    enabled: role === "mentor" && !!userId, // only mentors have a mentor record
  });

  // ✅ Correct useEffect dependency (only data)
  useEffect(() => {
    setIsAvailable(data?.data?.is_available ?? false);
  }, [data]);

  // ✅ Clean checkbox handler
 const handleCheckboxChange = ({ target: { checked } }) => {
  setIsAvailable(checked);
  updateAvailability({
    id: userId,
    data: {
      is_available: checked,
    },
  });
};

  // ✅ Submit handler for password update
  const onSubmit = (data: ProfileFormData) => {
    updatePassword({
      id: userId,
      password: data.password,
      confirmPassword: data.confirmPassword,
    });
  };

  return (
    <DashboardLayout userRole={role}>
      <PageHeader
        title="Settings"
        description="Manage your account security and availability."
      />

      <div className="max-w-2xl rounded-xl border border-slate-200/80 bg-white p-6 shadow-sm md:p-8">
        <div className="space-y-6">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Change password
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Use at least 8 characters with an uppercase letter, a number, and a
              special character.
            </p>
          </div>

          <form className="space-y-6" onSubmit={handleSubmit(onSubmit)}>
            {/* Password Fields */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <Label htmlFor="new-password" className="block text-sm font-medium text-gray-700 mb-2">
                  <User className="inline w-4 h-4 mr-2" />
                  Password
                </Label>

                <Input
                  id="new-password"
                  type="password"
                  {...register("password", {
                    required: "Password is required",
                    pattern: {
                      value:
                        /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d\s]).{8,}$/,
                      message:
                        "Password must be at least 8 characters long, include one uppercase letter, one number, and one special character",
                    },
                  })}
                  className={`w-full px-4 py-3 border rounded-lg ${
                    errors.password ? "border-red-500" : "border-gray-300"
                  }`}
                  placeholder="Enter your password"
                />
                {errors.password && (
                  <p className="text-red-500 text-sm mt-1">{errors.password.message}</p>
                )}
              </div>

              <div>
                <Label htmlFor="confirm-password" className="block text-sm font-medium text-gray-700 mb-2">
                  <User className="inline w-4 h-4 mr-2" />
                  Confirm Password
                </Label>

                <Input
                  id="confirm-password"
                  type="password"
                  {...register("confirmPassword", {
                    required: "Confirm Password is required",
                    validate: (value) =>
                      value === watch("password") || "Passwords do not match",
                  })}
                  className={`w-full px-4 py-3 border rounded-lg ${
                    errors.confirmPassword ? "border-red-500" : "border-gray-300"
                  }`}
                  placeholder="Re-enter your password"
                />
                {errors.confirmPassword && (
                  <p className="text-red-500 text-sm mt-1">
                    {errors.confirmPassword.message}
                  </p>
                )}
              </div>
            </div>

            {/* Submit Button */}
            <div className="flex justify-end">
              <Button type="submit">Update Password</Button>
            </div>

            {/* Mentor Availability Toggle */}
            {role === "mentor" && (
              <div className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50 p-4">
                <div>
                  <Label className="text-sm font-semibold text-slate-800">
                    Accepting bookings
                  </Label>
                  <p className="mt-0.5 text-xs text-slate-500">
                    When off, students can't book new sessions with you.
                  </p>
                </div>
                <input
                  type="checkbox"
                  aria-label="Accepting bookings"
                  checked={isAvailable}
                  onChange={handleCheckboxChange}
                  className="h-5 w-5 cursor-pointer accent-primary"
                />
              </div>
            )}
          </form>
        </div>
      </div>
    </DashboardLayout>
  );
};

export default UpdatePassword;
