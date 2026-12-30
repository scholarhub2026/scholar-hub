import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import { renderApp, reply, sent, unhandled, type Routes } from "../app";
import { booking, bookings, class10, list, mentor } from "../fixtures";
import { ROLES } from "@/config/roles";

const path = () => window.location.pathname;
const catalogue: Routes = {
  "GET /mentor": ({ query }) => (query.id ? { data: mentor } : list(mentor)),
  "GET /classes": list(class10),
};

afterEach(() => expect(unhandled).toEqual([]));

describe("public pages", () => {
  it.each([
    "/about", "/terms", "/privacy", "/cookies", "/contact-us", "/shipping-policy", "/cancellations-and-refunds",
  ])("%s opens without an account", async (url) => {
    renderApp(url, { routes: catalogue });
    expect((await screen.findAllByRole("heading")).length).toBeGreaterThan(0);
    expect(path()).toBe(url);
  });

  it("sends an enquiry from the home page", async () => {
    const { user } = renderApp("/", {
      routes: { ...catalogue, "GET /subject/:type": list(), "POST /inquery-form": reply(201, {}) },
    });
    await user.click((await screen.findAllByRole("button", { name: /Enquire now/i }))[0]);
    const form = within(await screen.findByRole("dialog", { name: "Enquiry form" }));
    await user.type(form.getByLabelText("Name"), "Parent");
    await user.type(form.getByLabelText("Email"), "p@test.local");
    await user.type(form.getByLabelText("Phone"), "9000000000");
    await user.type(form.getByLabelText("Place"), "Kochi");
    await user.type(form.getByLabelText("Message"), "Weekends please");

    // The class is required by the server, so the form must insist on it.
    await user.click(form.getByRole("button", { name: "Submit" }));
    expect(await form.findByText("Please select a class")).toBeVisible();
    expect(sent("POST /inquery-form")).toHaveLength(0);

    await user.selectOptions(form.getByLabelText("Select Class"), "class 10");
    await user.click(form.getByRole("button", { name: "Submit" }));
    expect(await screen.findByRole("dialog", { name: "Thank you" })).toBeVisible();
    expect(sent("POST /inquery-form")[0].body).toMatchObject({ name: "Parent", subject: "class 10", place: "Kochi" });
  });

  it("sends a mentor application, and shows one message if it is refused", async () => {
    let refuse = true;
    const { user } = renderApp("/", {
      routes: {
        ...catalogue,
        "GET /subject/:type": list(),
        "POST /mentor": () => (refuse ? reply(409, { message: "Email already registered" }) : reply(201, {})),
      },
    });
    await user.click((await screen.findAllByRole("button", { name: /Become a mentor/i }))[0]);
    const form = within(await screen.findByRole("dialog", { name: "Become a mentor" }));
    await user.type(form.getByLabelText("Name"), "Tina");
    await user.type(form.getByLabelText("Email"), "t@test.local");
    await user.type(form.getByLabelText("Phone"), "9000000000");
    await user.type(form.getByLabelText("Place"), "Kochi");
    await user.type(form.getByLabelText("Describing Yourself"), "I teach maths");
    await user.click(form.getByRole("button", { name: "Submit" }));
    expect(await screen.findAllByText("Email already registered")).toHaveLength(1);

    refuse = false;
    await user.click(form.getByRole("button", { name: "Submit" }));
    expect(await screen.findByRole("dialog", { name: "Thank you" })).toBeVisible();
    expect(sent("POST /mentor")[1].body).toMatchObject({ firstName: "Tina", phone: "9000000000", place: "Kochi" });
  });
});

describe("finding a mentor", () => {
  it("lists only mentors with a finished profile", async () => {
    renderApp("/mentors", {
      routes: { "GET /mentor": list(mentor, { ...mentor, _id: "m2", firstName: "Nikhil", is_first_login: true }) },
    });
    expect(await screen.findByText("1 mentor found")).toBeVisible();
    expect(screen.getByText("MAYA")).toBeVisible();
    expect(screen.queryByText("NIKHIL")).toBeNull();
  });

  it("says so when nobody is available yet", async () => {
    renderApp("/mentors", { routes: { "GET /mentor": list({ ...mentor, is_first_login: true }) } });
    expect(await screen.findByText("No mentors available")).toBeVisible();
  });

  it("keeps a student inside their own area", async () => {
    const { user } = renderApp("/app/mentors", { as: ROLES.STUDENT, routes: catalogue });
    await user.click(await screen.findByRole("button", { name: "View Profile" }));
    await waitFor(() => expect(path()).toBe("/app/mentors/mentor1"));
  });

  it("shows the bio's formatting but never its scripts", async () => {
    renderApp("/mentors/mentor1", {
      routes: {
        "GET /mentor": {
          data: { ...mentor, additional_details: '<p>Kind <b>teacher</b></p><img src="x" onerror="window.hacked=1">' },
        },
      },
    });
    const bio = (await screen.findByText("teacher")).closest(".ql-editor") as HTMLElement;
    expect(bio.innerHTML).toBe("<p>Kind <b>teacher</b></p>");
  });

  it("survives a class or subject that was deleted", async () => {
    renderApp("/mentors/mentor1", {
      routes: {
        "GET /mentor": {
          data: {
            ...mentor,
            selected_class: [
              { class_id: null, price: 1, subject: [] },
              { ...mentor.selected_class[0], subject: [{ subject_id: null, subject_price: 1 }] },
            ],
          },
        },
      },
    });
    expect(await screen.findByText("class 10 - cbse")).toBeVisible();
  });

  it("tells visitors when a mentor or page doesn't exist, without endless loading", async () => {
    renderApp("/mentors/gone", { routes: { "GET /mentor": reply(404, {}) } });
    expect(await screen.findByText("Mentor not found")).toBeVisible();
    expect(sent("GET /mentor")).toHaveLength(1);
  });

  it("offers no enquiry when the mentor has stopped accepting students", async () => {
    renderApp("/mentors/mentor1", { routes: { "GET /mentor": { data: { ...mentor, is_available: false } } } });
    expect(await screen.findByText(/isn't accepting new students/)).toBeVisible();
    expect(screen.queryByRole("link", { name: "Enquire Now" })).toBeNull();
  });
});

describe("class enquiry wizard", () => {
  it("collects class, subjects and contact details, then sends them", async () => {
    const { user } = renderApp("/app/booking/mentor1", {
      as: ROLES.STUDENT,
      routes: { ...catalogue, "POST /enquiry": reply(201, {}) },
    });
    const next = () => screen.getByRole("button", { name: "Continue" });
    await user.click(await screen.findByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: "cbse" }));
    await user.click(screen.getByRole("button", { name: /class 10/ }));
    await user.click(screen.getByRole("button", { name: /Subject-wise/ }));
    expect(next()).toBeDisabled(); // no subject yet
    await user.click(screen.getByRole("checkbox", { name: /maths/ }));
    await user.click(next());

    // Known details are filled in for a signed-in student.
    expect(screen.getByDisplayValue("Sam")).toBeVisible();
    expect(screen.getByDisplayValue("student@test.local")).toBeVisible();
    expect(next()).toBeDisabled();
    await user.type(document.querySelector('input[name="phone"]')!, "9876543210");
    await user.click(next());

    expect(screen.getByText("₹500")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Enquire Now" }));
    expect(await screen.findByText(/Enquiry sent/)).toBeVisible();
    expect(sent("POST /enquiry")[0].body).toMatchObject({
      mentorId: "mentor1",
      classId: "cls1",
      enquiryType: "subject-wise",
      phone: "9876543210",
      subjects: [{ subjectId: "sub1", name: "maths", price: 500 }],
    });
  });
});

describe("student area", () => {
  it("shows bookings and cancels one after confirming", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    let status = "confirmed";
    const { user } = renderApp("/app/bookings", {
      as: ROLES.STUDENT,
      routes: {
        "GET /booking/student1": () => bookings({ ...booking, bookingStatus: status }),
        "PATCH /booking/:id/cancel": () => ((status = "cancelled"), {}),
      },
    });
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(await screen.findByText("Booking cancelled")).toBeVisible();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull());
    expect(sent("PATCH /booking/book1/cancel")).toHaveLength(1);
  });

  it("offers one review per mentor, however many bookings", async () => {
    const { user } = renderApp("/app/reviews", {
      as: ROLES.STUDENT,
      routes: {
        "GET /booking/:id": bookings(booking, { ...booking, _id: "book2" }),
        "POST /review": reply(201, {}),
      },
    });
    await user.click(await screen.findByRole("button", { name: "Rate" })); // fails if there are two
    await user.click(screen.getByRole("button", { name: "4 stars" }));
    await user.type(screen.getByPlaceholderText(/Share your experience/), "Great");
    await user.click(screen.getByRole("button", { name: "Submit review" }));
    await waitFor(() => expect(sent("POST /review")).toHaveLength(1));
    expect(sent("POST /review")[0].body).toMatchObject({
      studentId: "student1", mentorId: "mentor1", rating: 4, comment: "Great",
    });
  });

  it("changes the password, accepting any special character", async () => {
    const { user } = renderApp("/app/settings", {
      as: ROLES.STUDENT,
      routes: {
        "PUT /auth/:id": {}, "GET /ads": { data: [] }, "GET /referral/:id": { data: {} },
        "GET /booking/:id": bookings(), "GET /mentor": list(),
      },
    });
    await user.type(await screen.findByLabelText("Password"), "Better#123");
    await user.type(screen.getByLabelText("Confirm Password"), "different");
    await user.click(screen.getByRole("button", { name: "Update Password" }));
    expect(await screen.findByText("Passwords do not match")).toBeVisible();
    // A student has no mentor record to ask for.
    expect(sent("GET /mentor")).toHaveLength(0);

    await user.clear(screen.getByLabelText("Confirm Password"));
    await user.type(screen.getByLabelText("Confirm Password"), "Better#123");
    await user.click(screen.getByRole("button", { name: "Update Password" }));
    await waitFor(() => expect(path()).toBe("/app"));
    expect(sent("PUT /auth/student1")[0].body).toEqual({ password: "Better#123", confirmPassword: "Better#123" });
  });

  it("shows the referral code", async () => {
    renderApp("/app/refer", {
      as: ROLES.STUDENT,
      routes: { "GET /referral/:id": { data: { referralCode: "SAM123", rewardBalance: 50, referrals: [] } } },
    });
    expect(await screen.findByText("SAM123")).toBeVisible();
    expect(screen.getByText("₹50")).toBeVisible();
  });
});
