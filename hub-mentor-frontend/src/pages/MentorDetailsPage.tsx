import { useGetMentorQuery } from "@/api/mentor/get-mentor";
import DashboardLayout from "@/components/dashboard/DashboardLayout";
import PageHeader from "@/components/shared/PageHeader";
import StatusBadge from "@/components/shared/StatusBadge";
import DataTable from "@/components/reusable/DataTable";
import Swal from "sweetalert2";

import { BadgeCheck, BadgeIndianRupee, Eye, KeyRound, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useUpdateMentorMutation } from "@/api/mentor/update-mentor";
import { useDeleteMentorMutation } from "@/api/mentor/delete-mentor";
import { useResendCredentialsMutation } from "@/api/mentor/resend-credentials";
import { handleOpenModal } from "@/contexts/modal-state";
import { Button } from "@/components/ui/button";
import { showCredentialsDialog } from "@/components/mentors/credentialsDialog";

const MentorDetails = () => {
  const [page, setPage] = useState(1);
  const [approvedPage, setApprovedPage] = useState(1);
  const limit = 5;
  const columns = [
    {
      key: "email",
      label: "Email",
      render: (item) => <span className="lowercase">{item.email}</span>,
    },
    {
      key: "firstName",
      label: "Name",
      className: "capitalize",
    },
    {
      key: "phoneNumber",
      label: "Phone Number",
    },
    {
      key: "isActive",
      label: "Status",
      render: (item) => <StatusBadge status={item.isActive ? "active" : "inactive"} />,
    },
  ];

  const {mutate}=useUpdateMentorMutation()
  const { mutate: deleteMentor } = useDeleteMentorMutation();
  const { mutate: resendCreds } = useResendCredentialsMutation();

  /** Regenerate + resend a mentor's login credentials. */
  const handleResendCredentials = (item) => {
    Swal.fire({
      title: "Resend credentials?",
      text: `A new password will be generated for ${item?.firstName || "this mentor"} and emailed to ${item?.email || "them"}. Their old password will stop working.`,
      icon: "question",
      showCancelButton: true,
      confirmButtonColor: "#2563EB",
      confirmButtonText: "Yes, resend",
    }).then((result) => {
      if (result.isConfirmed) {
        resendCreds(item._id, {
          onSuccess: (data) => {
            if (data?.credentials) {
              showCredentialsDialog(data.credentials, data.emailSent, data.emailError);
            }
          },
        });
      }
    });
  };

  /** Confirm + delete. Used as "Reject" for applications, "Remove" for approved. */
  const handleRemoveMentor = (item, isPending: boolean) => {
    Swal.fire({
      title: isPending ? "Reject this application?" : "Remove this mentor?",
      text: isPending
        ? `${item?.firstName || "This applicant"}'s application and account will be permanently deleted.`
        : `${item?.firstName || "This mentor"} will be permanently removed and can no longer log in. Past bookings keep their records.`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#dc2626",
      cancelButtonColor: "#64748b",
      confirmButtonText: isPending ? "Yes, reject" : "Yes, remove",
    }).then((result) => {
      if (result.isConfirmed) {
        deleteMentor(item._id);
      }
    });
  };

  /** Toggle whether this tutor's own fees are used for billing (SRD override). */
  const handleToggleCustomFees = (item) => {
    const next = !item.custom_fee_enabled;
    Swal.fire({
      title: next ? "Use this mentor's own fees?" : "Use platform default fees?",
      text: next
        ? `Billing for ${item?.firstName || "this mentor"} will use their own class/subject fees.`
        : `Billing for ${item?.firstName || "this mentor"} will use the global catalog fees.`,
      icon: "question",
      showCancelButton: true,
      confirmButtonColor: "#2563EB",
      confirmButtonText: "Yes, update",
    }).then((result) => {
      if (result.isConfirmed) {
        mutate({ id: item._id, data: { custom_fee_enabled: next } });
      }
    });
  };

 const handlePromoteAdmin = (item) => {
  const data = {
    admin_approve: true,
  };

  Swal.fire({
    title: "Approve this mentor?",
    text: `${item?.firstName || "This applicant"} will be approved and their login credentials will be emailed to ${item?.email || "them"}.`,
    icon: "question",
    showCancelButton: true,
    confirmButtonColor: "#2563EB",
    cancelButtonColor: "#d33",
    confirmButtonText: "Yes, approve",
  }).then((result) => {
    if (result.isConfirmed) {
      mutate(
        { id: item._id, data },
        {
          onSuccess: (response) => {
            const creds = response?.data?.credentials;
            if (!creds) {
              Swal.fire({
                title: "Approved!",
                text: `${item?.firstName || "The mentor"} has been approved.`,
                icon: "success",
              });
              return;
            }
            showCredentialsDialog(
              creds,
              response?.data?.emailSent,
              response?.data?.emailError,
            );
          },
          onError: (error) => {
            Swal.fire({
              title: "Error!",
              text: error?.response?.data?.message || "Failed to promote mentor.",
              icon: "error",
            });
          },
        }
      );
    }
  });
};


  const { data: MentorData, isLoading } = useGetMentorQuery({
    page,
    limit,
   
  });

  const {data:approvedMentorData,isLoading:approvedMentorLoading}=useGetMentorQuery({
    page: approvedPage,
    limit,
    type:'approve'
  })


  
  
  // Approving or removing the last row of the last page leaves it empty: step back.
  useEffect(() => {
    if (MentorData?.totalPages && page > MentorData.totalPages) setPage(MentorData.totalPages);
  }, [MentorData, page]);
  useEffect(() => {
    if (approvedMentorData?.totalPages && approvedPage > approvedMentorData.totalPages)
      setApprovedPage(approvedMentorData.totalPages);
  }, [approvedMentorData, approvedPage]);

  return (
    <DashboardLayout userRole="admin">
      <PageHeader
        title="Mentors"
        description="Review mentor applications and manage approved mentors."
      />

      <h2 className="mb-3 font-display text-lg font-bold text-slate-900">
        Pending approval
      </h2>
      <DataTable
        columns={columns}
        data={MentorData?.data || []}
        loading={isLoading}
        emptyText="No Mentor details found"
        renderActions={(item) => (
          <div className="flex items-center gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              className="text-slate-500 hover:text-primary"
              onClick={() => handleOpenModal("mentorProfile", { ...item, admin_approve: false })}
            >
              <Eye className="mr-1.5 h-4 w-4" />
              View
            </Button>
            <Button size="sm" onClick={() => handlePromoteAdmin(item)}>
              <BadgeCheck className="mr-1.5 h-4 w-4" />
              Approve
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-red-500 hover:bg-red-50 hover:text-red-600"
              onClick={() => handleRemoveMentor(item, true)}
            >
              <Trash2 className="mr-1.5 h-4 w-4" />
              Reject
            </Button>
          </div>
        )}
        pagination={{
          currentPage: page,
          totalPages: MentorData?.totalPages ?? 1,
          onPageChange: setPage,
          limit,
        }}
      />
      <h2 className="mb-3 mt-8 font-display text-lg font-bold text-slate-900">
        Approved mentors
      </h2>
      <DataTable
        columns={columns}
        data={approvedMentorData?.data || []}
        loading={approvedMentorLoading}
        emptyText="No Mentor details found"
        renderActions={(item) => (
          <div className="flex items-center gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              className="text-slate-500 hover:text-primary"
              onClick={() => handleOpenModal("mentorProfile", { ...item, admin_approve: true })}
            >
              <Eye className="mr-1.5 h-4 w-4" />
              View
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-slate-500 hover:text-primary"
              onClick={() => handleResendCredentials(item)}
              title="Regenerate and resend login credentials"
            >
              <KeyRound className="mr-1.5 h-4 w-4" />
              Resend
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className={
                item.custom_fee_enabled
                  ? "text-emerald-600 hover:bg-emerald-50"
                  : "text-slate-500 hover:text-primary"
              }
              onClick={() => handleToggleCustomFees(item)}
              title="ON: this tutor's own fees are billed. OFF: platform default fees apply."
            >
              <BadgeIndianRupee className="mr-1.5 h-4 w-4" />
              {item.custom_fee_enabled ? "Custom fees: on" : "Custom fees: off"}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-red-500 hover:bg-red-50 hover:text-red-600"
              onClick={() => handleRemoveMentor(item, false)}
            >
              <Trash2 className="mr-1.5 h-4 w-4" />
              Remove
            </Button>
          </div>
        )}
        pagination={{
          currentPage: approvedPage,
          totalPages: approvedMentorData?.totalPages ?? 1,
          onPageChange: setApprovedPage,
          limit,
        }}
      />
    </DashboardLayout>
  );
};

export default MentorDetails;
