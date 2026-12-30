import { afterEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderApp, reply, sent, unhandled, USERS, type Routes } from "../app";
import { booking, bookings, class10, invoice, list, maths, mentor, page, physics, session } from "../fixtures";
import { ROLES } from "@/config/roles";
import { todayKey } from "@/lib/dates";

afterEach(() => expect(unhandled).toEqual([]));
const open = (url: string, routes: Routes) => renderApp(url, { as: ROLES.TUTOR, routes });
const setTime = (el: Element, value: string) => fireEvent.change(el, { target: { value } });

const dashboard: Routes = {
  "GET /booking/mentor/:id/earnings": { data: { thisMonthEarnings: 2500 } },
  "GET /review/mentor/:id": { data: [], average: 4.5, count: 2 },
  "GET /booking/:id": bookings(booking),
};

describe("mentor dashboard", () => {
  it("shows this month's figures", async () => {
    open("/mentor", dashboard);
    expect(await screen.findByText("₹2,500")).toBeVisible();
    expect(await screen.findByText("4.5")).toBeVisible();
    expect(screen.queryByText(/profile is incomplete/)).toBeNull();
  });

  it("asks a new mentor to finish their profile", async () => {
    open("/mentor", {
      ...dashboard,
      "GET /auth/verify-token": { user: { ...USERS.TUTOR, completed_profile: false, is_first_login: true } },
    });
    expect(await screen.findByText(/profile is incomplete/)).toBeVisible();
    expect(screen.getByRole("link", { name: "Update Profile" })).toHaveAttribute("href", "/mentor/profile/mentor1");
  });
});

describe("booking requests", () => {
  const routes = (): Routes => {
    let requests: object[] = [{ ...booking, bookingStatus: "approved" }];
    const clear = () => ((requests = []), {});
    return {
      "GET /booking/mentor/requests": () => ({ bookings: requests, requests, count: requests.length }),
      "PATCH /booking/:id/teacher-accept": clear,
      "PATCH /booking/:id/teacher-decline": clear,
    };
  };

  it("accepts after a confirmation", async () => {
    const { user } = open("/mentor/requests", routes());
    await user.click(await screen.findByRole("button", { name: "Accept" }));
    expect(sent("PATCH /booking/:id/teacher-accept")).toHaveLength(0);
    await user.click(await screen.findByRole("button", { name: "Accept booking" }));
    expect(await screen.findByText("No pending requests.")).toBeVisible();
    expect(sent("PATCH /booking/book1/teacher-accept")).toHaveLength(1);
  });

  it("declines with a reason", async () => {
    const { user } = open("/mentor/requests", routes());
    await user.click(await screen.findByRole("button", { name: "Decline" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByRole("textbox"), "Fully booked");
    await user.click(dialog.getByRole("button", { name: /Decline/ }));
    await waitFor(() => expect(sent("PATCH /booking/book1/teacher-decline")).toHaveLength(1));
    expect(sent("PATCH /booking/book1/teacher-decline")[0].body).toEqual({ reason: "Fully booked" });
  });
});

describe("class sessions", () => {
  const routes: Routes = {
    "GET /booking/:id": bookings(
      { ...booking, bookingType: "multiple", selectedSubjects: ["sub1", "sub2"],
        selectedClass: { class_id: class10, subject: [{ subject_id: maths }, { subject_id: physics }] } },
      { ...booking, _id: "book2", studentName: "Not Started", bookingStatus: "approved" },
    ),
    "GET /sessions": { sessions: [session], pagination: page(2, 21) },
  };

  it("logs a class only when every detail makes sense", async () => {
    const { user } = open("/mentor/sessions", { ...routes, "POST /sessions": reply(201, {}) });
    await user.click(await screen.findByRole("button", { name: "Log session" }));
    const dialog = within(await screen.findByRole("dialog"));
    const submit = dialog.getByRole("button", { name: "Log session" });
    expect(submit).toBeDisabled();

    await user.click(dialog.getAllByRole("combobox")[0]);
    const options = await screen.findAllByRole("option");
    expect(options).toHaveLength(1); // only confirmed bookings
    await user.click(options[0]);
    expect(submit).toBeDisabled(); // a multi-subject booking needs the subject

    await user.click(dialog.getAllByRole("combobox")[1]);
    await user.click(await screen.findByRole("option", { name: "physics" }));
    const [start, end] = document.querySelectorAll('[role=dialog] input[type="time"]');
    setTime(end, "17:00"); // before the default start
    expect(submit).toBeDisabled();
    setTime(start, "16:00");
    await user.click(submit);

    await waitFor(() => expect(sent("POST /sessions")).toHaveLength(1));
    expect(sent("POST /sessions")[0].body).toMatchObject({
      bookingId: "book1", subjectId: "sub2", startTime: "16:00", endTime: "17:00", date: todayKey(),
    });
  });

  it("edits, deletes and pages through sessions", async () => {
    const { user } = open("/mentor/sessions", { ...routes, "PATCH /sessions/:id": {}, "DELETE /sessions/:id": {} });
    expect(await screen.findByText("1h 30m")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Edit session" }));
    setTime(document.querySelectorAll('[role=dialog] input[type="time"]')[1], "12:00");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(sent("PATCH /sessions/ses1")[0]?.body).toMatchObject({ endTime: "12:00" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Delete session" }));
    await user.click(await screen.findByRole("button", { name: "Delete" }));
    await waitFor(() => expect(sent("DELETE /sessions/ses1")).toHaveLength(1));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByText("2", { selector: "a" }));
    await waitFor(() => expect(sent("GET /sessions").at(-1)?.query.page).toBe("2"));
  });

  it("keeps a simple class log per booking on the schedule", async () => {
    const logs: object[] = [];
    const { user } = open("/mentor/schedule", {
      "GET /booking/:id": bookings(booking),
      "GET /bookingLog/:id": () => ({ bookingLogs: [...logs] }),
      "POST /bookingLog/:id": ({ body }) => (logs.push({ _id: "log1", ...body }), { booking: { _id: "book1" } }),
    });
    await user.click(await screen.findByRole("button", { name: "Make Log" }));
    expect(await screen.findByRole("heading", { name: "Register Log" })).toBeVisible();
    setTime(screen.getByLabelText("Start Time"), "10:00");
    setTime(screen.getByLabelText("End Time"), "09:00");
    await user.click(screen.getByRole("button", { name: "Save log" }));
    expect(await screen.findByText("End time must be after the start time")).toBeVisible();
    setTime(screen.getByLabelText("End Time"), "11:00");
    await user.click(screen.getByRole("button", { name: "Save log" }));
    await waitFor(() => expect(logs).toHaveLength(1));

    await user.click(await screen.findByRole("button", { name: "View Logs" }));
    expect(await screen.findByRole("heading", { name: "View Logs" })).toBeVisible();
    expect(await screen.findByText("11:00")).toBeVisible();
  });
});

describe("mentor account", () => {
  it("saves weekly availability", async () => {
    const { user } = open("/mentor/availability", {
      "GET /mentor": { data: mentor },
      "GET /mentor/:id/availability": { data: { weekly_availability: mentor.weekly_availability, is_available: true } },
      "PUT /mentor/:id/availability": {},
    });
    await user.click((await screen.findAllByRole("button", { name: "Add time" }))[1]); // Tuesday
    await user.click(screen.getByRole("button", { name: "Save availability" }));
    await waitFor(() => expect(sent("PUT /mentor/mentor1/availability")).toHaveLength(1));
    const { body } = sent("PUT /mentor/mentor1/availability")[0];
    expect(body.is_available).toBe(true);
    expect(body.weekly_availability.map((s: any) => s.dayOfWeek)).toEqual([1, 2]);
  });

  it("switches off new bookings from settings", async () => {
    const { user } = open("/mentor/settings", { "GET /mentor": { data: mentor }, "PUT /mentor/:id": {} });
    const toggle = await screen.findByRole("checkbox", { name: "Accepting bookings" });
    await waitFor(() => expect(toggle).toBeChecked());
    await user.click(toggle);
    await waitFor(() => expect(sent("PUT /mentor/mentor1")[0]?.body).toEqual({ is_available: false }));
  });

  it("changes a subject price", async () => {
    const { user } = open("/mentor/subjects", {
      "GET /mentor": { data: mentor },
      "GET /classes": list({ ...class10, basePrice: "1000", subjects: [{ subjectId: maths, price: 500 }, { subjectId: physics, price: 450 }] }),
      "PUT /mentor/:id": {},
    });
    await user.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.change(await screen.findByDisplayValue("450"), { target: { value: "475" } });
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent("PUT /mentor/mentor1")).toHaveLength(1));
    expect(sent("PUT /mentor/mentor1")[0].body.selected_class).toEqual([
      { class_id: "cls1", price: 1000, subject: [
        { subject_id: "sub1", subject_price: 500 }, { subject_id: "sub2", subject_price: 475 },
      ] },
    ]);
  });

  it("shows earnings and reviews", async () => {
    open("/mentor/earnings", {
      "GET /invoices/mentor": { invoices: [invoice], totals: { billed: 500, collected: 0 }, summary: {} },
      "GET /settlements/mentor": { settlements: [], totals: {} },
      "GET /booking/mentor/:id/earnings": { data: {} },
    });
    expect(await screen.findByText("SH-INV-1")).toBeVisible();
  });
});
