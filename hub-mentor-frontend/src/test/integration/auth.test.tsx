import { afterEach, describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { renderApp, reply, sent, unhandled, USERS, type Routes } from "../app";
import { bookings, list, mentor } from "../fixtures";
import { ROLES, type Role } from "@/config/roles";

const homes: Routes = {
  "GET /inquery-form": list(),
  "GET /enquiry": { enquiries: [], counts: { new: 0 } },
  "GET /mentor": list(mentor),
  "GET /ads": { data: [] },
  "GET /referral/:id": { data: { rewardBalance: 0 } },
  "GET /booking/:id": bookings(),
  "GET /booking/mentor/:id/earnings": { data: { thisMonthEarnings: 0 } },
  "GET /review/mentor/:id": { data: [], average: 0, count: 0 },
};
const path = () => window.location.pathname;

afterEach(() => expect(unhandled).toEqual([]));

const signIn = async (role: Role, url = "/login") => {
  const { user } = renderApp(url, {
    routes: { ...homes, "POST /auth/login": { token: "t", user: USERS[role] } },
  });
  await user.type(await screen.findByLabelText("Email"), USERS[role].email);
  await user.type(screen.getByLabelText("Password"), "Password123");
  await user.click(screen.getByRole("button", { name: "Sign In" }));
  return user;
};

describe("sign in", () => {
  it.each([
    [ROLES.STUDENT, "/app"],
    [ROLES.TUTOR, "/mentor"],
    [ROLES.ADMIN, "/admin"],
  ])("%s lands on %s", async (role, home) => {
    await signIn(role);
    await waitFor(() => expect(path()).toBe(home));
    expect(await screen.findByRole("heading", { name: new RegExp(`Welcome.*${USERS[role].firstName}`) })).toBeVisible();
  });

  it("returns to the page that asked for the login", async () => {
    await signIn(ROLES.STUDENT, "/login?next=%2Fapp%2Fbookings");
    await waitFor(() => expect(path()).toBe("/app/bookings"));
  });

  it("does not follow a link into another role's area", async () => {
    await signIn(ROLES.STUDENT, "/login?next=%2Fadmin%2Fusers");
    await waitFor(() => expect(path()).toBe("/app"));
  });

  it("shows the server's message and stays put on a wrong password", async () => {
    const { user } = renderApp("/login", {
      routes: { "POST /auth/login": reply(400, { message: "Incorrect password" }) },
    });
    await user.type(await screen.findByLabelText("Email"), "a@test.local");
    await user.type(screen.getByLabelText("Password"), "nope");
    await user.click(screen.getByRole("button", { name: "Sign In" }));
    expect(await screen.findByText("Incorrect password")).toBeVisible();
    expect(path()).toBe("/login");
  });

  it("checks the form before calling the API", async () => {
    const { user } = renderApp("/login");
    await user.click(await screen.findByRole("button", { name: "Sign In" }));
    expect(await screen.findByText("Email is required")).toBeVisible();
    expect(sent("POST /auth/login")).toHaveLength(0);
  });
});

describe("sign up", () => {
  const fill = async (routes: Routes) => {
    const { user } = renderApp("/signup", { routes });
    await user.type(await screen.findByLabelText("First Name"), "New");
    await user.type(screen.getByLabelText("Last Name"), "Person");
    await user.type(screen.getByLabelText("Email"), "new@test.local");
    await user.type(screen.getByLabelText("Phone Number"), "9876543210");
    await user.type(screen.getByLabelText("Password"), "Password123");
    await user.type(screen.getByLabelText("Confirm Password"), "Password123");
    return user;
  };
  const create = { "POST /auth/signin": reply(201, { data: { userId: "u1" } }) };

  it("asks for the emailed code, then signs the user straight in", async () => {
    const user = await fill({
      ...homes,
      ...create,
      "POST /auth/login": { token: "new-token", user: { ...USERS.STUDENT, email: "new@test.local" } },
      "POST /auth/verify/:id": ({ body }) =>
        body.otp === "123456" ? { message: "ok" } : reply(400, { message: "That code is wrong or has expired" }),
    });
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Create Account" }));

    const code = await screen.findByLabelText("Verification code");
    await user.type(code, "000000");
    await user.click(screen.getByRole("button", { name: "Verify email" }));
    expect(await screen.findByText("That code is wrong or has expired")).toBeVisible();
    expect(path()).toBe("/signup");
    expect(sent("POST /auth/login")).toHaveLength(0);

    await user.clear(code);
    await user.type(code, "123456");
    await user.click(screen.getByRole("button", { name: "Verify email" }));
    await waitFor(() => expect(path()).toBe("/app"));
    expect(sent("POST /auth/verify/:id")[1].path).toBe("/auth/verify/u1");
    expect(sent("POST /auth/login")[0].body).toEqual({ email: "new@test.local", password: "Password123" });
    expect(localStorage.getItem("token")).toBe("new-token");
  });

  it("falls back to the login page if the automatic sign-in fails", async () => {
    const user = await fill({
      ...create,
      "POST /auth/verify/:id": { message: "ok" },
      "POST /auth/login": reply(500, { message: "Try again" }),
    });
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Create Account" }));
    await user.type(await screen.findByLabelText("Verification code"), "123456");
    await user.click(screen.getByRole("button", { name: "Verify email" }));
    await waitFor(() => expect(path()).toBe("/login"));
  });

  it("lets the user verify later", async () => {
    const user = await fill(create);
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Create Account" }));
    await user.click(await screen.findByRole("button", { name: "Skip for now" }));
    await waitFor(() => expect(path()).toBe("/login"));
  });

  it("needs the terms to be accepted, and links to them", async () => {
    const user = await fill(create);
    await user.click(screen.getByRole("button", { name: "Create Account" }));
    expect(await screen.findByText("You must accept the terms")).toBeVisible();
    expect(sent("POST /auth/signin")).toHaveLength(0);
    expect(screen.getByRole("link", { name: "terms and conditions" })).toHaveAttribute("href", "/terms");
  });
});

describe("access control", () => {
  it("sends a visitor to login and remembers the page", async () => {
    renderApp("/admin/bookings?tab=1");
    await waitFor(() => expect(path()).toBe("/login"));
    expect(new URLSearchParams(window.location.search).get("next")).toBe("/admin/bookings?tab=1");
  });

  it.each([
    [ROLES.STUDENT, "/admin/users", "/app"],
    [ROLES.STUDENT, "/mentor/earnings", "/app"],
    [ROLES.TUTOR, "/admin/payments", "/mentor"],
    [ROLES.ADMIN, "/app/bookings", "/admin"],
  ])("%s opening %s goes to %s", async (as, from, to) => {
    renderApp(from, { as, routes: homes });
    await waitFor(() => expect(path()).toBe(to));
  });

  it("shows a not-found page for an unknown address", async () => {
    renderApp("/nothing-here");
    expect(await screen.findByText("404")).toBeVisible();
  });
});

describe("session", () => {
  it("renews an expired token without the user noticing", async () => {
    renderApp("/app/bookings", {
      as: ROLES.STUDENT,
      routes: {
        "GET /booking/:id": ({ auth }) => (auth === "Bearer fresh" ? bookings() : reply(401)),
        "POST /auth/refresh": { token: "fresh" },
      },
    });
    expect(await screen.findByText("No bookings found.")).toBeVisible();
    expect(sent("POST /auth/refresh")).toHaveLength(1);
    expect(path()).toBe("/app/bookings");
  });

  it("signs out when the session can't be renewed", async () => {
    renderApp("/app/bookings", {
      as: ROLES.STUDENT,
      routes: { "GET /booking/:id": reply(401), "POST /auth/refresh": reply(401) },
    });
    await waitFor(() => expect(path()).toBe("/login"));
    expect(localStorage.getItem("token")).toBeNull();
  });

  it("logs out from the header menu", async () => {
    const { user } = renderApp("/app", { as: ROLES.STUDENT, routes: homes });
    await user.click(await screen.findByRole("button", { name: /Sam/ }));
    // Only mentors have a profile page.
    expect(screen.queryByRole("menuitem", { name: "Profile" })).toBeNull();
    await user.click(await screen.findByRole("menuitem", { name: "Log out" }));
    await waitFor(() => expect(path()).toBe("/login"));
    expect(localStorage.getItem("token")).toBeNull();
  });
});
