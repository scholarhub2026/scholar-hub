import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import Booking from "./booking";

const mentor = {
  firstName: "Jane",
  lastName: "Doe",
  selected_class: [
    { class_id: { _id: "c1", class: "Grade 10", syllabus: "CBSE" }, price: 500, subject: [] },
  ],
};

const subjects = [
  { subjectId: "s1", name: "Maths", price: 300 },
  { subjectId: "s2", name: "Physics", price: 200 },
];

const baseForm = {
  selectedSyllabus: "CBSE",
  selectedClass: mentor.selected_class[0],
  enquiryType: "",
  selectedSubjects: [] as typeof subjects,
};

const renderForm = (overrides: Partial<typeof baseForm> = {}) =>
  render(<Booking mentor={mentor} formData={{ ...baseForm, ...overrides }} setFormData={vi.fn()} />);

describe("Enquiry (step 1)", () => {
  it("renders the mentor's name and heading", () => {
    renderForm();
    expect(screen.getByText("Enquire about classes")).toBeInTheDocument();
    expect(screen.getByText(/Jane\s+Doe/)).toBeInTheDocument();
  });

  it("shows no fee until an enquiry type is chosen", () => {
    renderForm();
    expect(screen.queryByText("Indicative fee")).not.toBeInTheDocument();
  });

  it("totals the selected subjects for a subject-wise enquiry", () => {
    renderForm({ enquiryType: "subject-wise", selectedSubjects: subjects });
    expect(screen.getByText("₹500")).toBeInTheDocument();
  });

  it('shows "Free" instead of ₹0 for a demo class', () => {
    renderForm({ enquiryType: "demo" });
    expect(screen.getByText("Free")).toBeInTheDocument();
    expect(screen.queryByText("₹0")).not.toBeInTheDocument();
  });

  it("handles a null mentor gracefully", () => {
    render(<Booking mentor={null} formData={baseForm} setFormData={vi.fn()} />);
    expect(screen.getByText(/No mentor data available/i)).toBeInTheDocument();
  });
});
