import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderApp, reply, sent, unhandled, type Routes } from "../app";
import { booking, bookings, class10, enquiry, invoice, list, maths, mentor, page, session } from "../fixtures";
import { ROLES } from "@/config/roles";

afterEach(() => expect(unhandled).toEqual([]));
const open = (url: string, routes: Routes) => renderApp(url, { as: ROLES.ADMIN, routes });
const dialog = async () => within(await screen.findByRole("dialog"));

const lead = {
  _id: "inq1", name: "Walk-in Parent", email: "p@test.local", phoneNumber: "9", place: "Kochi",
  subject: "maths", message: "Weekends", status: "PENDING",
};

describe("contact leads", () => {
  const routes = (): Routes => {
    let status = "PENDING";
    return {
      "GET /inquery-form": () => ({ ...list({ ...lead, status }), total: 42 }),
      "GET /inquery-form/:id": () => ({ data: { ...lead, status } }),
      "PUT /inquery-form/:id": ({ body }) => ((status = body.status), {}),
      "GET /mentor": list(mentor),
    };
  };

  it("counts every enquiry on the dashboard, not just the first page", async () => {
    open("/admin", { ...routes(), "GET /enquiry": { enquiries: [], counts: { new: 0 } } });
    expect(await screen.findByText("42")).toBeVisible();
  });

  it("shows new class enquiries on the dashboard, linked to their page", async () => {
    open("/admin", { ...routes(), "GET /enquiry": { enquiries: [enquiry], counts: { new: 7 } } });
    expect(await screen.findByText("7")).toBeVisible();
    expect(screen.getByRole("link", { name: "New Class Enquiries" })).toHaveAttribute("href", "/admin/enquiries");
  });

  it("starts from the current status and saves the new one", async () => {
    const { user } = open("/admin/inquery", routes());
    await user.click(await screen.findByRole("button", { name: /Update/ }));
    const select = (await dialog()).getByRole("combobox");
    await waitFor(() => expect(select).toHaveTextContent("PENDING"));
    await user.click(select);
    await user.click(await screen.findByRole("option", { name: "IN PROGRESS" }));
    await user.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(sent("PUT /inquery-form/inq1")[0]?.body).toEqual({ status: "IN_PROGRESS" }));
    expect(await screen.findByText("IN PROGRESS", { selector: "td *" })).toBeVisible();
  });
});

describe("class enquiries", () => {
  const routes: Routes = {
    "GET /enquiry": { enquiries: [enquiry], counts: { new: 1 }, pagination: page() },
    "PATCH /enquiry/:id": {},
    "POST /booking/admin": reply(201, {}),
  };

  it("turns an enquiry into a booking", async () => {
    const { user } = open("/admin/enquiries", routes);
    await user.click(await screen.findByRole("button", { name: "Create booking" }));
    const form = await dialog();
    const amount = form.getByLabelText(/Fee amount/);
    expect(amount).toHaveValue(500);
    await user.clear(amount);
    await user.type(amount, "1200");
    fireEvent.change(form.getByLabelText("Class start date"), { target: { value: "2027-02-01" } });
    await user.click(form.getByRole("button", { name: "Create booking" }));
    await waitFor(() => expect(sent("POST /booking/admin")).toHaveLength(1));
    expect(sent("POST /booking/admin")[0].body).toMatchObject({
      enquiryId: "enq1", mentorId: "mentor1", totalAmount: 1200, paymentFrequency: "monthly", classStartDate: "2027-02-01",
    });
  });

  it("marks an enquiry as contacted", async () => {
    const { user } = open("/admin/enquiries", routes);
    await user.click(await screen.findByRole("button", { name: /Mark contacted/ }));
    await waitFor(() => expect(sent("PATCH /enquiry/enq1")[0]?.body).toEqual({ status: "contacted" }));
  });
});

describe("mentors", () => {
  const applicant = { ...mentor, _id: "app1", firstName: "Priya", email: "priya@test.local" };
  const routes = (): Routes => ({
    "GET /mentor": ({ query }) => {
      if (query.id) return { data: mentor }; // the details leave approval out
      const data = query.type === "approve" ? [mentor] : [applicant];
      return { data, total: 6, totalPages: 2 };
    },
  });

  it("pages the two lists separately, with running row numbers", async () => {
    const { user } = open("/admin/mentors", routes());
    await screen.findByText("Priya");
    await user.click(screen.getAllByText("2", { selector: "a" })[1]); // approved list
    await waitFor(() =>
      expect(sent("GET /mentor").some((c) => c.query.type === "approve" && c.query.page === "2")).toBe(true),
    );
    expect(sent("GET /mentor").some((c) => !c.query.type && c.query.page === "2")).toBe(false);
    expect(await screen.findByRole("cell", { name: "6" })).toBeVisible();
  });

  it("approves an applicant and shows the login details once", async () => {
    const { user } = open("/admin/mentors", {
      ...routes(),
      "PUT /mentor/:id": { credentials: { email: "priya@test.local", password: "temp-pass" }, emailSent: false },
    });
    await user.click(await screen.findByRole("button", { name: "Approve" }));
    expect(sent("PUT /mentor/:id")).toHaveLength(0);
    await user.click(await screen.findByRole("button", { name: "Yes, approve" }));
    expect(await screen.findByText(/temp-pass/)).toBeInTheDocument();
    expect(sent("PUT /mentor/app1")[0].body).toEqual({ admin_approve: true });
  });

  it("removes nobody when the question is dismissed", async () => {
    const { user } = open("/admin/mentors", { ...routes(), "DELETE /mentor/:id": {} });
    await user.click(await screen.findByRole("button", { name: "Reject" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(sent("DELETE /mentor/:id")).toHaveLength(0);
  });

  it("shows an approved mentor as approved", async () => {
    const { user } = open("/admin/mentors", routes());
    await screen.findByText("Priya");
    await user.click(screen.getAllByRole("button", { name: "View" })[1]);
    const profile = within(await screen.findByRole("dialog", { name: "Mentor profile" }));
    expect(await profile.findByText("approved")).toBeVisible();
    expect(profile.queryByText("pending")).toBeNull();
  });
});

describe("bookings", () => {
  it("searches on the server and starts again from page one", async () => {
    const { user } = open("/admin/bookings", { "GET /booking/:id": bookings(booking) });
    await user.type(await screen.findByPlaceholderText(/Search student/), "maya");
    await waitFor(() => expect(sent("GET /booking/admin1").at(-1)?.query).toMatchObject({ search: "maya", page: "1" }));
  });

  it("approves and rejects a pending booking", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.spyOn(window, "prompt").mockReturnValue("No seats");
    const { user } = open("/admin/bookings", {
      "GET /booking/:id": bookings({ ...booking, bookingStatus: "pending" }),
      "PATCH /booking/:id/approve": {},
      "PATCH /booking/:id/reject": {},
    });
    await user.click(await screen.findByRole("button", { name: /Approve/ }));
    await waitFor(() => expect(sent("PATCH /booking/book1/approve")).toHaveLength(1));
    await user.click(screen.getByRole("button", { name: /Reject/ }));
    await waitFor(() => expect(sent("PATCH /booking/book1/reject")[0]?.body).toEqual({ reason: "No seats" }));
  });

  it("keeps 'awaiting teacher' when editing something else", async () => {
    const { user } = open("/admin/bookings", {
      "GET /booking/:id": bookings({ ...booking, bookingStatus: "approved" }),
      "PUT /booking/:id": {},
    });
    await user.click(await screen.findByRole("button", { name: /Edit/ }));
    const form = await dialog();
    expect(form.getByText("Awaiting teacher", { selector: "button *" })).toBeVisible();
    await user.click(form.getByRole("button", { name: "Update Booking" }));
    expect(await form.findByText("Remarks are required")).toBeVisible();
    await user.type(form.getByLabelText("Remarks"), "Called parent");
    await user.click(form.getByRole("button", { name: "Update Booking" }));
    await waitFor(() => expect(sent("PUT /booking/book1")[0]?.body).toMatchObject({
      bookingStatus: "approved", remarks: "Called parent",
    }));
  });
});

describe("money", () => {
  it("verifies one session and rejects another with a reason", async () => {
    const { user } = open("/admin/sessions", {
      "GET /sessions": { sessions: [session], pagination: page() },
      "PATCH /sessions/:id/verify": { invoice: {} },
      "PATCH /sessions/:id/reject": {},
    });
    await user.click(await screen.findByRole("button", { name: "Verify" }));
    await waitFor(() => expect(sent("PATCH /sessions/ses1/verify")).toHaveLength(1));
    await user.click(screen.getByRole("button", { name: "Reject" }));
    const form = await dialog();
    await user.type(form.getByRole("textbox"), "Wrong date");
    await user.click(form.getByRole("button", { name: /Reject/ }));
    await waitFor(() => expect(sent("PATCH /sessions/ses1/reject")[0]?.body).toEqual({ reason: "Wrong date" }));
  });

  it("records an invoice payment without promising an email arrived", async () => {
    const { user } = open("/admin/payments", {
      "GET /invoices": { invoices: [invoice], counts: { due: 1 }, pagination: page() },
      "POST /invoices/:id/payments": {},
      "POST /invoices/:id/void": {},
    });
    await user.click(await screen.findByRole("button", { name: "Record payment" }));
    const form = await dialog();
    await user.type(form.getByLabelText(/Note/), "cash at office");
    await user.click(form.getByRole("button", { name: /Record/ }));
    expect(await screen.findByText("Payment recorded")).toBeVisible();
    expect(sent("POST /invoices/inv1/payments")[0].body).toEqual({ method: "cash", note: "cash at office" });

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Void" }));
    await user.click((await dialog()).getByRole("button", { name: "Void invoice" }));
    await waitFor(() => expect(sent("POST /invoices/inv1/void")).toHaveLength(1));
  });

  it("pays a mentor for collected invoices", async () => {
    const { user } = open("/admin/settlements", {
      "GET /settlements": {
        settlements: [],
        pendingByMentor: [{
          _id: "mentor1", mentorId: "mentor1", mentorName: "Maya Test", total: 500, count: 1,
          invoices: [{ ...invoice, status: "paid" }],
        }],
        pagination: page(),
      },
      "POST /settlements": reply(201, {}),
    });
    await user.click(await screen.findByRole("button", { name: "Settle" }));
    await user.click((await dialog()).getByRole("button", { name: "Record payout" }));
    await waitFor(() => expect(sent("POST /settlements")).toHaveLength(1));
    expect(sent("POST /settlements")[0].body).toMatchObject({ mentorId: "mentor1", invoiceIds: ["inv1"] });
  });
});

describe("catalogue and accounts", () => {
  it("a duplicate subject shows a message and keeps the admin signed in", async () => {
    const { user } = open("/admin/subjects", {
      "GET /subject/:type": list({ ...maths, isActive: true }),
      "POST /subject/:type": reply(409, { message: "Subject already exists" }),
    });
    await screen.findByText("maths");
    await user.type(screen.getAllByRole("textbox")[0], "maths");
    await user.click(screen.getByRole("button", { name: "Create Subject" }));
    expect(await screen.findByText("Subject already exists")).toBeVisible();
    expect(window.location.pathname).toBe("/admin/subjects");
    expect(localStorage.getItem("token")).toBe("ADMIN-token");
  });

  it("deletes a class only after confirming", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { user } = open("/admin/classes", {
      "GET /classes": list({ ...class10, basePrice: "1000", isActive: true, sortOrder: 1, subjects: [{ subjectId: maths, price: 500 }] }),
      "GET /subject/:type": list(maths),
      "DELETE /classes/:id": {},
    });
    await user.click(await screen.findByTitle("Delete"));
    expect(sent("DELETE /classes/:id")).toHaveLength(0);
    confirm.mockReturnValue(true);
    await user.click(screen.getByTitle("Delete"));
    await waitFor(() => expect(sent("DELETE /classes/cls1")).toHaveLength(1));
  });

  it("disables an account", async () => {
    const { user } = open("/admin/users", {
      "GET /users": { ...list({ ...mentor, _id: "u9" }), limit: 20 },
      "PUT /users/:id/status": {},
    });
    await user.click(await screen.findByRole("switch"));
    await waitFor(() => expect(sent("PUT /users/u9/status")[0]?.body).toEqual({ isActive: false }));
  });

  it("deletes a review after confirming", async () => {
    const { user } = open("/admin/reviews", {
      "GET /review": list({ _id: "rev1", rating: 5, comment: "Great class", studentName: "Sam", mentorId: mentor }),
      "DELETE /review/:id": {},
    });
    const row = (await screen.findByText("Great class")).closest("tr") as HTMLElement;
    await user.click(within(row).getByRole("button"));
    expect(sent("DELETE /review/:id")).toHaveLength(0);
    await user.click(await screen.findByRole("button", { name: "Delete" }));
    await waitFor(() => expect(sent("DELETE /review/rev1")).toHaveLength(1));
  });

  it("opens ads and referrals", async () => {
    open("/admin/ads", { "GET /ads/all": { data: [{ _id: "ad1", title: "Summer camp", imageUrl: "/x.png", isActive: true }] } });
    expect(await screen.findByText("Summer camp")).toBeVisible();
  });
});
