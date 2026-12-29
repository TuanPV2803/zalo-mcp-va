import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { platformSecretProtector, type SecretProtector } from "../shared/windows-dpapi-key-protector.js";
import { appSecretsFile, loadOrCreateAppSecrets } from "./app-secrets-store.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "zam-secrets-"));
after(() => fs.rmSync(root, { recursive: true, force: true }));
const newDir = () => fs.mkdtempSync(path.join(root, "d-"));
const read = (dir: string) => fs.readFileSync(appSecretsFile(dir), "utf-8");

/** DPAPI giả: "tài khoản" khác thì không mở được */
const fake = (user = "an"): SecretProtector => ({
  protect: (p) => Buffer.from(`${user}|${p}`).toString("base64"),
  unprotect: (w) => {
    const s = Buffer.from(w, "base64").toString();
    if (!s.startsWith(`${user}|`)) throw new Error("Key not valid for use in specified state");
    return s.slice(user.length + 1);
  },
});
const on = (protector: SecretProtector | null) => ({ protector, enabled: true });

describe("khóa của app bọc bằng DPAPI", () => {
  it("tạo mới: file không chứa khóa chữ thường, lần sau mở lại đúng khóa", () => {
    const dir = newDir();
    const a = loadOrCreateAppSecrets(dir, undefined, on(fake()));
    assert.deepEqual([a.created, a.storage], [true, "dpapi"]);
    assert.equal(read(dir).includes(a.secrets.credentialsKeyHex), false);
    assert.equal(read(dir).includes(a.secrets.sessionSecretHex), false);
    const b = loadOrCreateAppSecrets(dir, undefined, on(fake()));
    assert.deepEqual([b.created, b.storage, b.secrets], [false, "dpapi", a.secrets]);
  });

  it("file chữ thường của bản cũ được chuyển sang DPAPI, giữ nguyên khóa; tắt đi thì chuyển ngược lại", () => {
    const dir = newDir();
    const old = loadOrCreateAppSecrets(dir);
    assert.equal(old.storage, "plain");
    const moved = loadOrCreateAppSecrets(dir, undefined, on(fake()));
    assert.deepEqual([moved.storage, moved.secrets], ["dpapi", old.secrets]);
    assert.equal(read(dir).includes(old.secrets.credentialsKeyHex), false);
    const back = loadOrCreateAppSecrets(dir, undefined, { protector: fake(), enabled: false });
    assert.deepEqual([back.storage, back.secrets], ["plain", old.secrets]);
    assert.ok(read(dir).includes(old.secrets.credentialsKeyHex));
    assert.deepEqual(fs.readdirSync(dir), ["app-secrets.json"], "không để lại file tạm");
  });

  it("bọc hỏng, hoặc bọc xong mở thử không khớp: giữ nguyên file chữ thường và báo lại", () => {
    const boom: SecretProtector = { protect: () => { throw new Error("PowerShell bị chặn"); }, unprotect: () => "" };
    const wrong: SecretProtector = { protect: () => "AAAA", unprotect: () => "khac" };
    for (const p of [boom, wrong]) {
      const dir = newDir();
      const old = loadOrCreateAppSecrets(dir);
      const before = read(dir);
      const r = loadOrCreateAppSecrets(dir, undefined, on(p));
      assert.deepEqual([r.storage, r.secrets], ["plain_dpapi_failed", old.secrets]);
      assert.ok(r.protectError);
      assert.equal(read(dir), before);
    }
  });

  it("tài khoản / máy khác: báo lỗi rõ, KHÔNG sinh khóa mới, KHÔNG sửa file", () => {
    const dir = newDir();
    loadOrCreateAppSecrets(dir, undefined, on(fake("an")));
    const before = read(dir);
    assert.throws(() => loadOrCreateAppSecrets(dir, undefined, on(fake("binh"))), /app-secrets\.cu\.json/);
    assert.throws(() => loadOrCreateAppSecrets(dir, undefined, on(null)), /đúng máy Windows/);
    assert.equal(read(dir), before);
  });

  it("mở hỏng thoáng qua (PowerShell quá giờ lúc bật máy) thì tự thử lại một lần", () => {
    const dir = newDir();
    const a = loadOrCreateAppSecrets(dir, undefined, on(fake()));
    let calls = 0;
    const flaky: SecretProtector = { ...fake(), unprotect: (w) => { if (calls++ === 0) throw new Error("ETIMEDOUT"); return fake().unprotect(w); } };
    assert.deepEqual(loadOrCreateAppSecrets(dir, undefined, on(flaky)).secrets, a.secrets);
  });

  it("DPAPI THẬT của Windows: bọc, mở lại khớp", { skip: process.platform !== "win32" && "chỉ chạy trên Windows" }, () => {
    const p = platformSecretProtector()!;
    const wrapped = p.protect("khóa thử ệ 123");
    assert.equal(wrapped.includes("123"), false);
    assert.equal(p.unprotect(wrapped), "khóa thử ệ 123");
  });
});
