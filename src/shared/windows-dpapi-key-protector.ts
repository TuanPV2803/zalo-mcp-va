import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Bọc / mở một chuỗi bí mật bằng khóa của hệ điều hành. Hỏng thì ném lỗi. */
export type SecretProtector = { protect: (plain: string) => string; unprotect: (wrapped: string) => string };

const SCRIPT = fileURLToPath(new URL("./windows-dpapi-key-protector.ps1", import.meta.url));
/** Lúc vừa bật máy PowerShell khởi động chậm */
const TIMEOUT_MS = 60_000;

function runDpapi(mode: "protect" | "unprotect", inputBase64: string): string {
  // Đường dẫn đầy đủ: không để một powershell.exe lạ trong thư mục đang đứng / PATH nhận được khóa
  const powershell = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const out = execFileSync(powershell, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", SCRIPT], {
    env: { ...process.env, ZAM_DPAPI_MODE: mode },
    input: inputBase64,
    encoding: "utf8",
    windowsHide: true,
    timeout: TIMEOUT_MS,
    stdio: ["pipe", "pipe", "pipe"],
  }).trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(out)) throw new Error("DPAPI trả kết quả lạ");
  return out;
}

const dpapi: SecretProtector = {
  protect: (plain) => runDpapi("protect", Buffer.from(plain, "utf-8").toString("base64")),
  unprotect: (wrapped) => Buffer.from(runDpapi("unprotect", wrapped), "base64").toString("utf-8"),
};

/** DPAPI chỉ có trên Windows; máy khác trả null (khóa để chữ thường, quyền file 0600) */
export const platformSecretProtector = (): SecretProtector | null => (process.platform === "win32" ? dpapi : null);
