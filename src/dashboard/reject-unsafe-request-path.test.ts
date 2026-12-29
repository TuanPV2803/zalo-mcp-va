import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createDashboardHarness } from "./dashboard-test-harness.js";
import { isUnsafeRequestPath } from "./reject-unsafe-request-path.js";

describe("đường dẫn bất thường không vượt được lớp kiểm Host / phiên", () => {
  it("nhận ra ngắt dòng mã hóa, ký tự điều khiển, phần trăm hỏng; đường dẫn thường và chữ có dấu thì cho qua", () => {
    const u = (p: string) => isUnsafeRequestPath(`http://127.0.0.1:3210${p}`);
    for (const p of ["/api/threads%0A", "/%0aapi/threads", "/api/x%0D", "/api/x%E2%80%A8", "/api/x%e2%80%a9/y", "/api/x%00", "/api/x%C2%85", "/api/x%0A%FF", "/api/%"]) {
      assert.equal(u(p), true, p);
    }
    for (const p of ["/", "/api/threads/u-lan/messages?limit=5", "/assets/index-C9.js", "/api/x/T%C3%AAn%20c%C3%B3%20d%E1%BA%A5u", "/api/x?q=a%0Ab"]) assert.equal(u(p), false, p);
  });

  it("dashboard trả 400 trước mọi route, kể cả với Host lạ", async () => {
    const s = await createDashboardHarness();
    for (const p of ["/api/threads%0A", "/api/accounts/test%0A/activate", "/%0A", "/api/session/start%E2%80%A8"]) {
      for (const method of ["GET", "POST"]) assert.equal((await s.call(p, { method })).status, 400, `${method} ${p}`);
      assert.equal((await s.call(p, { host: "evil.com" })).status, 400, p);
    }
    assert.equal((await s.call("/api/threads")).status, 401);
    assert.equal((await s.call("/api/threads", { host: "evil.com" })).status, 403);
  });
});
