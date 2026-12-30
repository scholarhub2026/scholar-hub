import axios, { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "@/App";
import axiosInstance from "@/lib/axios";
import { handleCloseModal } from "@/contexts/modal-state";
import type { Role } from "@/config/roles";

/**
 * Integration-test harness: runs the REAL app (router, guards, auth, forms, API
 * hooks and the axios refresh logic) against a fake API. Only the network is fake.
 */
export type Call = {
  method: string;
  path: string;
  query: Record<string, string>;
  body: any;
  auth?: string;
};
type Reply = { status: number; data: unknown };
type Handler = unknown | ((call: Call) => unknown);
/** Keys look like "GET /mentor" or "PATCH /enquiry/:id". */
export type Routes = Record<string, Handler>;

/** Reply with an error (or any other) status. */
export const reply = (status: number, data: unknown = {}): Reply & { __reply: true } => ({
  __reply: true,
  status,
  data,
});

export const USERS = {
  ADMIN: { id: "admin1", firstName: "Asha", lastName: "T", email: "admin@test.local", role: "ADMIN", completed_profile: true, is_first_login: false },
  TUTOR: { id: "mentor1", firstName: "Maya", lastName: "T", email: "mentor@test.local", role: "TUTOR", completed_profile: true, is_first_login: false },
  STUDENT: { id: "student1", firstName: "Sam", lastName: "T", email: "student@test.local", role: "STUDENT", completed_profile: true, is_first_login: false },
} as const;

const matches = (pattern: string, path: string) =>
  new RegExp(`^${pattern.replace(/:[a-zA-Z]+/g, "[^/]+")}$`).test(path);

const calls: Call[] = [];
/** Requests nobody handled. Tests fail on these, so a wrong URL can't go unnoticed. */
export const unhandled: string[] = [];

const serve = (routes: Routes) => async (config: InternalAxiosRequestConfig) => {
  const url = new URL(axiosInstance.getUri(config), "http://api.test");
  const path = url.pathname.replace(/^\/api/, "").replace(/\/$/, "") || "/";
  const method = (config.method ?? "get").toUpperCase();
  const call: Call = {
    method,
    path,
    query: Object.fromEntries(url.searchParams),
    body: typeof config.data === "string" ? JSON.parse(config.data) : config.data,
    auth: config.headers?.Authorization as string | undefined,
  };
  calls.push(call);

  // Exact paths win over ":id" patterns.
  const keys = Object.keys(routes);
  const key =
    keys.find((k) => k === `${method} ${path}`) ??
    keys.find((k) => k.startsWith(`${method} `) && matches(k.slice(method.length + 1), path));
  if (!key) unhandled.push(`${method} ${path}`);

  const handler = key ? routes[key] : reply(404, { message: `No route for ${method} ${path}` });
  const out: any = typeof handler === "function" ? await handler(call) : handler;
  const { status, data } = out?.__reply ? out : { status: 200, data: out };
  const response = { status, data, statusText: String(status), headers: {}, config, request: {} };
  if (status >= 400) {
    throw new AxiosError(`Request failed with status code ${status}`, undefined, config, {}, response);
  }
  return response;
};

export const renderApp = (
  path: string,
  { as, routes = {} }: { as?: Role; routes?: Routes } = {},
) => {
  calls.length = 0;
  unhandled.length = 0;
  localStorage.clear();
  handleCloseModal();
  if (as) localStorage.setItem("token", `${as}-token`);

  const adapter = serve({
    ...(as && { "GET /auth/verify-token": { valid: true, user: USERS[as] } }),
    ...routes,
  });
  axiosInstance.defaults.adapter = adapter;
  axios.defaults.adapter = adapter; // the token refresh uses the bare client

  window.history.pushState({}, "", path);
  return { user: userEvent.setup(), ...render(<App />) };
};

/** Every request made to `key`, e.g. sent("POST /enquiry"). */
export const sent = (key: string): Call[] => {
  const [method, pattern] = key.split(" ");
  return calls.filter((c) => c.method === method && matches(pattern, c.path));
};
