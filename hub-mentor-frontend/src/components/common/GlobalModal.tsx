import { store } from "@/contexts/store";
import React from "react";
import { useSnapshot } from "valtio";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "../ui/dialog";
import { handleCloseModal, RenderModal } from "@/contexts/modal-state";

const TITLES: Partial<Record<string, string>> = {
  form: "Enquiry form",
  MentorForm: "Become a mentor",
  thankyou: "Thank you",
  mentorProfile: "Mentor profile",
  status: "Update enquiry status",
  "edit-booking": "Edit booking",
  "student-log": "Session logs",
};

const GlobalModal = () => {
  const { isModalOpen, modalState } = useSnapshot(store);
  return (
    <Dialog open={isModalOpen} onOpenChange={handleCloseModal}>
      <DialogContent aria-describedby={undefined} onOpenAutoFocus={(e) => e.preventDefault()}>
        {/* Each modal draws its own heading; this one is for screen readers. */}
        <DialogTitle className="sr-only">{TITLES[modalState] ?? "Dialog"}</DialogTitle>
        <RenderModal />
      </DialogContent>
    </Dialog>
  );
};

export default GlobalModal;
