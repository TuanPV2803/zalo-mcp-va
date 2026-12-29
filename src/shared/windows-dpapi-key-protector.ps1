# Mã hóa / giải mã một khối dữ liệu nhỏ bằng DPAPI của Windows, phạm vi CurrentUser: chỉ đúng tài khoản Windows này, trên máy
# này, mở lại được. Việc cần làm lấy từ biến môi trường ZAM_DPAPI_MODE (protect | unprotect); dữ liệu vào / ra là base64 qua
# stdin / stdout, KHÔNG đưa vào tham số dòng lệnh hay biến môi trường (tiến trình khác xem được).
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$entropy = [System.Text.Encoding]::UTF8.GetBytes('zalo-archive-mcp/app-secrets/v1')
$scope = [System.Security.Cryptography.DataProtectionScope]::CurrentUser
$data = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())
if ($env:ZAM_DPAPI_MODE -eq 'protect') {
  $result = [System.Security.Cryptography.ProtectedData]::Protect($data, $entropy, $scope)
} elseif ($env:ZAM_DPAPI_MODE -eq 'unprotect') {
  $result = [System.Security.Cryptography.ProtectedData]::Unprotect($data, $entropy, $scope)
} else {
  [Console]::Error.WriteLine('bad-mode')
  exit 2
}
[Console]::Out.Write([Convert]::ToBase64String($result))
