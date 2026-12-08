import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { MemberApiError } from "../src/services/member/MemberApiError";

const compile = (path: string) => ts.transpileModule(
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replaceAll("import.meta.env", "({ VITE_API_URL: 'https://api.example.test/' })"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;
const controllers: AbortController[] = [];
const calls: Array<{ url: string; init: RequestInit }> = [];
let mode: "success" | "denied" | "pending" = "success";
const authExports: any = {};
vm.runInNewContext(compile("src/services/member/MemberAuthApiService.ts"), {
  exports: authExports,
  AbortSignal: { timeout(milliseconds: number) {
    assert.equal(milliseconds, 15_000);
    const controller = new AbortController();
    controllers.push(controller);
    return controller.signal;
  } },
  require: () => ({ MemberApiError }),
  fetch: async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (mode === "pending") return new Promise((_resolve, reject) => {
      init.signal!.addEventListener("abort", () => reject(new DOMException("Timed out", "TimeoutError")), { once: true });
    });
    return { ok: mode !== "denied", status: mode === "denied" ? 401 : 200,
      json: async () => ({ success: mode !== "denied", data: { authenticated: true }, errors: ["Sign in again"] }) };
  },
});
const auth = authExports.memberAuthApiService;
assert.equal((await auth.session()).authenticated, true);
await auth.login({ email: "fixture@example.test", password: "synthetic-test-only" });
await auth.logout();
assert.equal(calls.length, 3);
assert.ok(calls.every(call => call.init.credentials === "include"));
assert.ok(calls.every(call => (call.init.headers as Record<string, string>)["X-Auth-Scope"] === "member"));
assert.ok(calls.every(call => call.init.signal instanceof AbortSignal));
assert.equal(new Set(calls.map(call => call.init.signal)).size, 3, "Each request needs its own timeout");
assert.equal(calls[0].url, "https://api.example.test/api/auth/session");
mode = "denied";
await assert.rejects(auth.session(), (error: unknown) => error instanceof MemberApiError && error.status === 401);
mode = "pending";
const pending = auth.session();
controllers.at(-1)!.abort();
await assert.rejects(pending, (error: any) => error.name === "TimeoutError");

const shellExports: any = {};
const events: string[] = [];
const stored: string[] = [];
let storageBlocked = true;
vm.runInNewContext(compile("src/services/auth/AuthenticationShellService.ts"), {
  exports: shellExports, Date: { now: () => 123 }, Math,
  CustomEvent: class { constructor(public type: string) {} },
  window: {
    dispatchEvent: (event: { type: string }) => events.push(event.type),
    localStorage: { setItem(key: string, value: string) {
      assert.equal(key, "anm-auth-shell-changed");
      if (storageBlocked) throw new Error("Storage disabled");
      stored.push(value);
    } },
  },
  require: () => ({ memberAuthApiService: auth }),
});
assert.doesNotThrow(() => shellExports.authenticationShellService.announceAuthChange());
assert.deepEqual(events, ["anm-auth-shell-changed"], "Same-tab cleanup must still be notified");
storageBlocked = false;
shellExports.authenticationShellService.announceAuthChange();
shellExports.authenticationShellService.announceAuthChange();
assert.notEqual(stored[0], stored[1], "Same-millisecond account changes need distinct cross-tab notifications");
assert.equal(stored.some(value => value.includes("fixture") || value.includes("synthetic")), false);
console.log("Member client session checks passed: bounded requests, preserved cookies/scope/401, timeout rejection and storage-safe auth notifications. Mocked transport only; no signed-in browser acceptance.");
