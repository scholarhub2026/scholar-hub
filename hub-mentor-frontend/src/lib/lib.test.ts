import { describe, expect, it } from "vitest";
import { sanitizeHtml } from "./sanitizeHtml";
import { shouldRetry } from "./queryClient";
import { todayKey } from "./dates";

describe("sanitizeHtml", () => {
  it("keeps the formatting the bio editor produces", () => {
    const html = '<h2>Hi</h2><p><strong>Maths</strong> <em>teacher</em></p><ol><li class="ql-indent-1">One</li></ol>';
    expect(sanitizeHtml(html)).toBe(html);
  });

  it.each([
    ["script tags", '<p>a</p><script>alert(1)</script>', "<p>a</p>"],
    ["event handlers", '<p onclick="alert(1)">a</p>', "<p>a</p>"],
    ["images that run code", '<img src=x onerror="alert(1)">hello', "hello"],
    ["nested blocked tags", "<div><section><p>a</p></section></div>", "<p>a</p>"],
    ["frames and svg", "<iframe src=x></iframe><svg><script>1</script></svg>b", "b"],
    ["inline styles", '<p style="position:fixed">a</p>', "<p>a</p>"],
    ["script links", '<a href="javascript:alert(1)">a</a>', "<a>a</a>"],
    ["disguised script links", '<a href=" java&#10;script:alert(1)">a</a>', "<a>a</a>"],
  ])("removes %s", (_name, dirty, clean) => {
    expect(sanitizeHtml(dirty)).toBe(clean);
  });

  it("opens real links safely", () => {
    const html = sanitizeHtml('<a href="https://example.com">site</a>');
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
  });

  it("handles empty input", () => {
    expect(sanitizeHtml(undefined)).toBe("");
  });
});

describe("shouldRetry", () => {
  const http = (status: number) => ({ response: { status } });
  it("never retries a request the server refused", () => {
    expect(shouldRetry(0, http(404))).toBe(false);
    expect(shouldRetry(0, http(403))).toBe(false);
  });
  it("retries server and network problems twice", () => {
    expect(shouldRetry(1, http(503))).toBe(true);
    expect(shouldRetry(1, new Error("Network Error"))).toBe(true);
    expect(shouldRetry(2, http(503))).toBe(false);
  });
});

describe("todayKey", () => {
  it("uses the local calendar day, also just after midnight", () => {
    expect(todayKey(new Date(2026, 0, 5, 0, 30))).toBe("2026-01-05");
    expect(todayKey(new Date(2026, 10, 25, 23, 59))).toBe("2026-11-25");
  });
});
