# Bản vá bảo mật 0.10.0-va.1

Dựa trên [andyluu98/zalo-mcp](https://github.com/andyluu98/zalo-mcp) v0.10.0, commit `0254c14`. Tác giả gốc: Vũ Văn Hải, giấy
phép MIT (xem `LICENSE`). Đây là bản sửa riêng, không phải bản phát hành của tác giả.

## Đã thay đổi

| # | Vấn đề | Cách xử lý | File chính |
|---|---|---|---|
| 1 | 16 cảnh báo `pnpm audit` | Nâng `hono`, `@hono/node-server`, `ws`, `semver`, `cross-spawn`, `react-router`, `vite` | `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml` |
| 2 | Đường dẫn có `%0A` bỏ qua lớp kiểm đăng nhập (GHSA-h7mg-cq63-vhpq) | Nâng `hono` + lớp chặn riêng trước bộ định tuyến | `src/dashboard/reject-unsafe-request-path.ts` |
| 3 | Lệnh gửi không được đánh dấu nguy hiểm | 8 lệnh tác động ra ngoài đều mang `destructiveHint: true`. **Vẫn gửi ngay** khi được gọi | `src/mcp/register-send-tools.ts`... |
| 4 | `send_file` / `send_batch` lấy được gần như mọi file | Chỉ nhận file trong `data/gui-di` (đổi bằng `SEND_FILES_DIR`) và file đã có trong kho; chặn `..`, symlink, junction, đường dẫn mạng | `src/outbox/resolve-outbox-files.ts` |
| 5 | Tự hỏi GitHub khi khởi động | `UPDATE_CHECK_ENABLED` mặc định `false` | `src/config/env-schema.ts` |
| 6 | Có thể mở dashboard ra mạng do cấu hình nhầm | `DASHBOARD_HOST` chỉ nhận `127.x.x.x` / `localhost` | `src/config/env-schema.ts` |
| 7 | Khóa giải mã cookie để chữ thường cạnh cookie | Windows: bọc bằng DPAPI, gắn với tài khoản Windows | `src/config/app-secrets-store.ts`, `src/shared/windows-dpapi-key-protector.*` |
| 8 | Test SSE hỏng trên Node 22; vài test chỉ đạt trên Windows | Sửa test và cách tách đường dẫn | `*.test.ts`, `src/outbox/blocked-secret-files.ts` |

## Cài trên Windows (PowerShell)

Cần Node 24 (tối thiểu 22.13). Giải nén vào một thư mục trong thư mục người dùng, **không** đặt trong OneDrive / Google Drive, rồi
mở PowerShell tại đó và chạy lần lượt:

```powershell
npm install -g pnpm@11.28.7
```

```powershell
pnpm install --frozen-lockfile
```

```powershell
pnpm build:web
```

Kiểm DPAPI thật trên máy này, TRƯỚC khi đăng nhập Zalo. Phải thấy `fail 0` và `skipped 0`:

```powershell
node --import tsx --test src/config/app-secrets-store.test.ts
```

```powershell
pnpm start
```

Cửa sổ phải hiện dòng `Khóa mã hóa cookie đang được bảo vệ bằng tài khoản Windows (DPAPI)`. Nếu hiện `Không bọc được khóa bằng
DPAPI` thì app vẫn chạy nhưng khóa đang ở dạng chữ thường. Sau đó mở http://127.0.0.1:3210 và **tạo mật khẩu ngay**.

Gắn vào Claude: xem mục "Gắn vào Claude" trong `README.md`.

## Bắt Claude Code luôn hỏi trước khi gửi

Bản này vẫn gửi ngay khi lệnh được gọi, nên hộp hỏi của ứng dụng Claude là chốt chặn chính. Dấu `destructiveHint` chỉ là gợi ý,
ứng dụng có thể bỏ qua. Với Claude Code, thêm vào `%USERPROFILE%\.claude\settings.json` (gộp với nội dung có sẵn):

```json
{
  "permissions": {
    "ask": [
      "mcp__zalo-archive__send_message",
      "mcp__zalo-archive__send_file",
      "mcp__zalo-archive__send_batch",
      "mcp__zalo-archive__schedule_message",
      "mcp__zalo-archive__forward_message",
      "mcp__zalo-archive__react_to_message",
      "mcp__zalo-archive__recall_message",
      "mcp__zalo-archive__lookup_phones"
    ]
  }
}
```

Đừng bấm "luôn cho phép" với các lệnh này.

## DPAPI: khi nào không mở được khóa

Chép `data/` sang máy khác, chạy bằng tài khoản Windows khác, cài lại Windows, hoặc mật khẩu Windows bị **đặt lại** (tự đổi mật khẩu
bình thường thì không sao). Khi đó daemon dừng và ghi lý do vào `data/logs/daemon.log`. Cách khôi phục: đổi tên
`data/app-secrets.json` thành `app-secrets.cu.json`, chạy lại, quét QR đăng nhập Zalo. Tin đã lưu không mất.

Sắp chuyển máy: đặt `SECRETS_DPAPI_ENABLED=false` trong `.env`, chạy `pnpm start` một lần để khóa trở lại chữ thường, rồi mới chép.
Quay lại bản gốc của tác giả cũng phải làm bước này trước.

## Giới hạn còn lại

- DPAPI không chống được mã độc chạy bằng chính tài khoản Windows của bạn.
- `archive.db` (toàn bộ tin nhắn) và media không mã hóa. Nên bật BitLocker.
- Claude có quyền chạy lệnh trên máy vẫn có thể tự chép file vào thư mục gửi đi: đọc kỹ hộp hỏi.
- API Zalo không chính thức: Zalo có thể hạn chế hoặc khóa tài khoản.
- Không cập nhật bằng `git pull` từ repo gốc hay bằng nút "Có bản mới": sẽ mất các sửa đổi này.
