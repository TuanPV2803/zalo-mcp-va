import crypto from "node:crypto";
import path from "node:path";
import { createJsonFileExclusive, readJsonFile, writeJsonFileAtomic } from "../shared/json-file-store.js";
import type { SecretProtector } from "../shared/windows-dpapi-key-protector.js";

/**
 * Khóa của app, tự sinh lần chạy đầu và cất ở `data/app-secrets.json` - người dùng
 * không phải tạo hay chép khóa vào `.env`:
 * - `credentialsKeyHex`: mã hóa cookie Zalo của mọi nick (AES-256-GCM).
 * - `sessionSecretHex`: ký cookie phiên dashboard.
 *
 * Trên Windows cả hai khóa được bọc bằng DPAPI (gắn với tài khoản Windows): chép riêng thư mục `data/` sang máy khác thì
 * không giải mã được cookie. Phần mềm độc chạy bằng CHÍNH tài khoản đó vẫn mở được - đây không phải lớp chống mã độc.
 *
 * Máy đã chạy bản cũ có `CREDENTIALS_ENCRYPTION_KEY` trong `.env`: lần đầu lấy đúng
 * khóa đó làm `credentialsKeyHex`, nếu không cookie đã lưu sẽ không giải mã được.
 * File đã có thì KHÔNG bao giờ sinh lại: mất khóa là mất mọi cookie đã lưu.
 */
export type AppSecrets = { credentialsKeyHex: string; sessionSecretHex: string };

const HEX_32_BYTES = /^[0-9a-f]{64}$/i;

export function appSecretsFile(dataDir: string): string {
  return path.join(dataDir, "app-secrets.json");
}

function parseSecrets(raw: unknown): AppSecrets {
  const r = raw as Partial<AppSecrets> | null;
  if (!r || !HEX_32_BYTES.test(String(r.credentialsKeyHex)) || !HEX_32_BYTES.test(String(r.sessionSecretHex))) {
    throw new Error("File data/app-secrets.json thiếu hoặc sai khóa. Khôi phục từ bản sao lưu - KHÔNG xóa file (sẽ mất cookie đã lưu).");
  }
  return { credentialsKeyHex: String(r.credentialsKeyHex), sessionSecretHex: String(r.sessionSecretHex) };
}

/** File đã bọc DPAPI: cả hai khóa nằm trong một khối chỉ tài khoản Windows đã tạo mới mở được */
type WrappedFile = { format: "dpapi-v1"; wrapped: string; createdAt?: string };
const isWrapped = (raw: unknown): raw is WrappedFile =>
  (raw as WrappedFile | null)?.format === "dpapi-v1" && typeof (raw as WrappedFile).wrapped === "string";

export type SecretsStorage = "dpapi" | "plain" | "plain_dpapi_failed";
export type LoadedAppSecrets = { secrets: AppSecrets; created: boolean; legacyMismatch: boolean; storage: SecretsStorage; protectError?: string };
export type SecretsProtection = {
  /** null = hệ điều hành không có DPAPI */
  protector: SecretProtector | null;
  /** Người dùng có muốn bọc không (SECRETS_DPAPI_ENABLED). false mà file đang bọc thì mở ra, ghi lại chữ thường */
  enabled: boolean;
};

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Bọc rồi MỞ THỬ ngay: không khớp thì coi như hỏng, không bao giờ bỏ bản đang đọc được để lấy bản chưa chắc mở được */
function wrap(protector: SecretProtector, secrets: AppSecrets, createdAt: string | undefined): WrappedFile {
  const plain = JSON.stringify(secrets);
  const wrapped = protector.protect(plain);
  if (protector.unprotect(wrapped) !== plain) throw new Error("bọc xong mở thử không khớp");
  return { format: "dpapi-v1", wrapped, ...(createdAt ? { createdAt } : {}) };
}

function unwrap(protector: SecretProtector | null, raw: WrappedFile): AppSecrets {
  if (!protector) throw new Error("File data/app-secrets.json được khóa bằng tài khoản Windows (DPAPI) - chỉ mở được trên đúng máy Windows đó.");
  let plain: string;
  try {
    plain = protector.unprotect(raw.wrapped);
  } catch {
    try {
      // PowerShell có thể quá giờ lúc máy vừa bật: thử thêm một lần
      plain = protector.unprotect(raw.wrapped);
    } catch (err) {
      throw new Error(
        "Không mở được khóa trong data/app-secrets.json. File được gắn với tài khoản Windows đã tạo ra nó: chạy bằng tài khoản khác, " +
          "chép sang máy khác, hoặc mật khẩu Windows bị ĐẶT LẠI (không phải đổi) đều không mở được. Nếu chắc chắn không mở lại được: đổi " +
          `tên file thành app-secrets.cu.json, chạy lại rồi quét QR đăng nhập Zalo; tin đã lưu không mất. Chi tiết: ${errorText(err).slice(0, 300)}`,
      );
    }
  }
  return parseSecrets(JSON.parse(plain));
}

/**
 * Đọc khóa; chưa có thì tạo. `legacyMismatch`: `.env` còn khóa cũ KHÁC khóa trong
 * file (file thắng) - caller ghi cảnh báo để người dùng biết dòng đó không còn tác dụng.
 *
 * Có DPAPI thì file được bọc; file chữ thường của bản cũ được chuyển sang ngay lần chạy đầu, GIỮ NGUYÊN khóa. Bọc không được
 * (PowerShell bị chặn...) thì vẫn chạy với chữ thường và báo `plain_dpapi_failed` để caller cảnh báo.
 */
export function loadOrCreateAppSecrets(
  dataDir: string,
  legacyCredentialsKeyHex?: string,
  protection: SecretsProtection = { protector: null, enabled: false },
): LoadedAppSecrets {
  const file = appSecretsFile(dataDir);
  const wanted = protection.enabled ? protection.protector : null;
  const existing = readJsonFile(file);
  if (existing === null) {
    const fresh: AppSecrets = {
      credentialsKeyHex: legacyCredentialsKeyHex?.toLowerCase() ?? crypto.randomBytes(32).toString("hex"),
      sessionSecretHex: crypto.randomBytes(32).toString("hex"),
    };
    const createdAt = new Date().toISOString();
    const packed = pack(wanted, fresh, createdAt);
    // Hai tiến trình cùng tạo (daemon + lệnh login): bên tạo sau đọc lại file của bên trước
    if (createJsonFileExclusive(file, packed.value)) {
      return { secrets: fresh, created: true, legacyMismatch: false, storage: packed.storage, protectError: packed.error };
    }
    return loadOrCreateAppSecrets(dataDir, legacyCredentialsKeyHex, protection);
  }

  const wrappedOnDisk = isWrapped(existing);
  const secrets = wrappedOnDisk ? unwrap(protection.protector, existing) : parseSecrets(existing);
  const legacyMismatch =
    legacyCredentialsKeyHex !== undefined && legacyCredentialsKeyHex.toLowerCase() !== secrets.credentialsKeyHex.toLowerCase();
  if (wrappedOnDisk === (wanted !== null)) {
    return { secrets, created: false, legacyMismatch, storage: wrappedOnDisk ? "dpapi" : "plain" };
  }
  // Đổi dạng cất: chữ thường -> DPAPI (bản cũ vừa nâng cấp), hoặc ngược lại khi người dùng tắt
  const createdAt = (existing as { createdAt?: unknown }).createdAt;
  const packed = pack(wanted, secrets, typeof createdAt === "string" ? createdAt : undefined);
  if (packed.storage !== "plain_dpapi_failed") writeJsonFileAtomic(file, packed.value);
  return { secrets, created: false, legacyMismatch, storage: packed.storage, protectError: packed.error };
}

/** Nội dung file cần ghi theo cách cất mong muốn; bọc hỏng thì trả chữ thường kèm lý do */
function pack(protector: SecretProtector | null, secrets: AppSecrets, createdAt: string | undefined): { value: unknown; storage: SecretsStorage; error?: string } {
  const plain = { ...secrets, ...(createdAt ? { createdAt } : {}) };
  if (!protector) return { value: plain, storage: "plain" };
  try {
    return { value: wrap(protector, secrets, createdAt), storage: "dpapi" };
  } catch (err) {
    return { value: plain, storage: "plain_dpapi_failed", error: errorText(err).slice(0, 300) };
  }
}
