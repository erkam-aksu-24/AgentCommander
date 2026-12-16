import { expect, test } from "vitest";
import { API_TOKEN_HEADER, withApiToken } from "./client";

const ORIGIN = "http://127.0.0.1:4777";

function recorder() {
  const calls: { input: RequestInfo | URL; init?: RequestInit }[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => { calls.push({ input, init }); return new Response("{}"); }) as typeof fetch;
  return { calls, f };
}
const sent = (init?: RequestInit) => new Headers(init?.headers).get(API_TOKEN_HEADER);

test("adds the token to same-origin state-changing requests only", async () => {
  const { calls, f } = recorder();
  const wrapped = withApiToken(f, "tok", ORIGIN);
  await wrapped("/api/task", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  await wrapped("/api/state");
  await wrapped("https://evil.example/x", { method: "POST" });
  await wrapped(new Request(ORIGIN + "/api/pause", { method: "POST", body: "{}", headers: { "Content-Type": "application/json" } }));
  expect(sent(calls[0]!.init)).toBe("tok");
  expect(new Headers(calls[0]!.init?.headers).get("Content-Type")).toBe("application/json");
  expect(sent(calls[1]!.init)).toBeNull();
  expect(sent(calls[2]!.init)).toBeNull();
  expect(sent(calls[3]!.init)).toBe("tok");
  expect(new Headers(calls[3]!.init?.headers).get("Content-Type")).toBe("application/json");
});

test("sends nothing extra when the page carried no token", async () => {
  const { calls, f } = recorder();
  await withApiToken(f, "", ORIGIN)("/api/task", { method: "POST" });
  expect(sent(calls[0]!.init)).toBeNull();
});
