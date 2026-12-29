/**
 * Đường dẫn có ký tự điều khiển / ngắt dòng (thô hay mã hóa %0A, %E2%80%A8...) hoặc mã hóa phần trăm hỏng.
 *
 * Bộ định tuyến của Hono khớp mẫu "*" bằng biểu thức chính quy, mà dấu chấm không khớp ký tự ngắt dòng: đường dẫn như vậy
 * từng làm lớp kiểm Host và kiểm phiên bị BỎ QUA (GHSA-h7mg-cq63-vhpq). Bản Hono đã vá, đây là lớp chặn thứ hai, chạy TRƯỚC
 * bộ định tuyến nên không phụ thuộc cách nó khớp mẫu. Không route nào của dashboard cần các ký tự này.
 */
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

export function isUnsafeRequestPath(url: string): boolean {
  try {
    return UNSAFE.test(decodeURIComponent(new URL(url).pathname));
  } catch {
    return true;
  }
}
