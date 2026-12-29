# Cài zalo-mcp bản vá bảo mật 0.10.0-va.1 cho tài khoản Windows đang dùng. Không cần quyền quản trị.
# KHÔNG đặt mật khẩu dashboard, KHÔNG đăng nhập Zalo, KHÔNG gửi tin, KHÔNG bật tự khởi động cùng Windows.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$Commit = '32202263190d1c1af7ff09bfab3f0f306cf9f5c2'
$RepoUrl = "https://codeload.github.com/TuanPV2803/zalo-mcp-va/zip/$Commit"
$NodeName = 'node-v24.24.0-win-x64'
$NodeUrl = "https://nodejs.org/dist/v24.24.0/$NodeName.zip"
$NodeSha = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
$PnpmVersion = '11.28.7'
$Url = 'http://127.0.0.1:3210'

$Repo = Join-Path $env:USERPROFILE 'zalo-mcp'
$Tools = Join-Path $env:USERPROFILE 'zalo-mcp-tools'
$NodeDir = Join-Path $Tools $NodeName
$Node = Join-Path $NodeDir 'node.exe'
$Pnpm = Join-Path $Tools 'pnpm\node_modules\pnpm\bin\pnpm.mjs'
$Marker = Join-Path $Repo '.cai-dat-va'

function Step($text) { Write-Host ''; Write-Host "== $text" -ForegroundColor Cyan }
function Run([string]$what, [scriptblock]$block) {
  & $block | Out-Host
  if ($LASTEXITCODE -ne 0) { throw "$what thất bại (mã $LASTEXITCODE)" }
}
function Unzip([string]$zip, [string]$inner, [string]$dest) {
  # Giải nén ra chỗ tạm rồi mới đổi tên: đứt giữa chừng không để lại thư mục dở dang
  $tmp = Join-Path $Tools ('tam-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [System.IO.Compression.ZipFile]::ExtractToDirectory($zip, $tmp)
  Move-Item -LiteralPath (Join-Path $tmp $inner) -Destination $dest
  Remove-Item -LiteralPath $tmp -Recurse -Force
}

try {
  Step '1/8 Kiểm tra trước khi cài'
  if (-not [Environment]::Is64BitOperatingSystem) { throw 'Cần Windows 64-bit' }
  if ((Test-Path -LiteralPath $Repo) -and -not ((Test-Path -LiteralPath $Marker) -and ((Get-Content -LiteralPath $Marker -Raw).Trim() -eq $Commit))) {
    throw "Thư mục $Repo đã có sẵn và không phải do bản cài này tạo. Không đụng vào - hãy đổi tên nó rồi chạy lại."
  }
  if (Get-NetTCPConnection -LocalPort 3210 -State Listen -ErrorAction SilentlyContinue) {
    throw "Cổng 3210 đang có chương trình dùng. Nếu là zalo-mcp thì chỉ cần mở $Url"
  }
  New-Item -ItemType Directory -Force -Path $Tools | Out-Null
  Write-Host 'Ổn.'

  Step '2/8 Tải Node 24 (bản riêng, không ảnh hưởng Node có sẵn)'
  if (-not (Test-Path -LiteralPath $Node)) {
    $zip = Join-Path $Tools 'node.zip'
    Invoke-WebRequest -UseBasicParsing -Uri $NodeUrl -OutFile $zip
    if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $NodeSha) { throw 'File Node tải về sai mã kiểm SHA-256' }
    Unzip $zip $NodeName $NodeDir
    Remove-Item -LiteralPath $zip
  }
  $env:Path = "$NodeDir;$env:Path"
  Run 'Chạy Node' { & $Node --version }

  Step '3/8 Tải mã nguồn đã vá'
  if (-not (Test-Path -LiteralPath $Repo)) {
    $zip = Join-Path $Tools 'zalo-mcp.zip'
    Invoke-WebRequest -UseBasicParsing -Uri $RepoUrl -OutFile $zip
    Unzip $zip "zalo-mcp-va-$Commit" $Repo
    Set-Content -LiteralPath $Marker -Value $Commit -Encoding ASCII
    Remove-Item -LiteralPath $zip
  }
  Set-Location -LiteralPath $Repo
  Write-Host "Mã nguồn: $Repo"

  Step '4/8 Cài thư viện'
  if (-not (Test-Path -LiteralPath $Pnpm)) {
    Run 'Cài pnpm' { & $Node (Join-Path $NodeDir 'node_modules\npm\bin\npm-cli.js') install --prefix (Join-Path $Tools 'pnpm') --ignore-scripts --no-audit --no-fund "pnpm@$PnpmVersion" }
  }
  Run 'Cài thư viện' { & $Node $Pnpm install --frozen-lockfile --reporter=append-only }

  Step '5/8 Dựng giao diện'
  Run 'Dựng giao diện' { & $Node 'node_modules/vite/bin/vite.js' build web }

  Step '6/8 Kiểm khóa DPAPI trên máy này'
  $test = & $Node --import tsx --test --test-reporter=tap 'src/config/app-secrets-store.test.ts'
  if (-not (($test -contains '# fail 0') -and ($test -contains '# skipped 0') -and ($test -contains '# cancelled 0'))) {
    $test | Out-Host
    throw 'Kiểm DPAPI không đạt. Chưa khởi động gì - hãy gửi lại toàn bộ chữ trong cửa sổ này.'
  }
  Write-Host 'DPAPI hoạt động đúng.'

  Step '7/8 Gắn vào Claude'
  $desktop = @()
  foreach ($d in @((Join-Path $env:APPDATA 'Claude')) + @(Get-Item -Path (Join-Path $env:LOCALAPPDATA 'Packages\Claude_*\LocalCache\Roaming\Claude') -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })) {
    if (Test-Path -LiteralPath $d) { $desktop += $d }
  }
  $js = Join-Path $Tools 'gan-vao-claude.mjs'
  [System.IO.File]::WriteAllText($js, @'
// Gộp cấu hình vào các file của Claude: luôn sao lưu trước, file hỏng thì bỏ qua chứ không ghi đè.
import fs from "node:fs";
import path from "node:path";
const [repo, node, home, ...desktopDirs] = process.argv.slice(2);
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const slash = (p) => p.replace(/\\/g, "/");
function merge(file, change) {
  let cfg = {};
  if (fs.existsSync(file)) {
    const text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    try {
      cfg = text.trim() ? JSON.parse(text) : {};
    } catch {
      console.log(`  BỎ QUA (file không phải JSON hợp lệ): ${file}`);
      return;
    }
    if (typeof cfg !== "object" || cfg === null || Array.isArray(cfg)) return console.log(`  BỎ QUA (nội dung lạ): ${file}`);
    fs.copyFileSync(file, `${file}.truoc-zalo-${stamp}.bak`);
  }
  change(cfg);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.zalo-tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(cfg, null, 2)}\n`);
  fs.renameSync(tmp, file);
  console.log(`  Đã ghi: ${file}`);
}
const TOOLS = ["send_message", "send_file", "send_batch", "schedule_message", "forward_message", "react_to_message", "recall_message", "lookup_phones"];
merge(path.join(home, ".claude", "settings.json"), (c) => {
  c.permissions ??= {};
  c.permissions.ask = [...new Set([...(c.permissions.ask ?? []), ...TOOLS.map((t) => `mcp__zalo-archive__${t}`)])];
});
for (const dir of desktopDirs) {
  merge(path.join(dir, "claude_desktop_config.json"), (c) => {
    c.mcpServers ??= {};
    c.mcpServers["zalo-archive"] = {
      command: slash(node),
      args: [`${slash(repo)}/node_modules/tsx/dist/cli.mjs`, "--disable-warning=ExperimentalWarning", `${slash(repo)}/src/bin/run-mcp-stdio-server.ts`],
    };
  });
}
'@)
  & $Node $js $Repo $Node $env:USERPROFILE @desktop | Out-Host
  if ($LASTEXITCODE -ne 0) { Write-Warning 'Chưa ghi được hết cấu hình Claude; phần còn lại vẫn tiếp tục.' }
  if ($desktop.Count -eq 0) { Write-Warning 'Không thấy cấu hình Claude Desktop trên máy này.' }
  $claude = Get-Command claude -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($claude) {
    $r = $Repo.Replace('\', '/')
    & $claude.Source mcp add --scope user zalo-archive '--' $Node.Replace('\', '/') "$r/node_modules/tsx/dist/cli.mjs" '--disable-warning=ExperimentalWarning' "$r/src/bin/run-mcp-stdio-server.ts" | Out-Host
    if ($LASTEXITCODE -ne 0) { Write-Warning 'Lệnh claude mcp add báo lỗi (có thể đã đăng ký từ trước).' }
  } else {
    Write-Host '  Không có lệnh claude trong PATH - bỏ qua phần Claude Code dòng lệnh.'
  }

  Step '8/8 Khởi động'
  $cmd = Join-Path $Repo 'chay-zalo-mcp.cmd'
  $lines = '@echo off', 'title Zalo MCP - dong cua so nay la tat', 'chcp 65001 >nul', 'cd /d "%~dp0"', "`"%~dp0..\zalo-mcp-tools\$NodeName\node.exe`" --disable-warning=ExperimentalWarning --import tsx src\bin\run-archive-daemon.ts", 'pause'
  Set-Content -LiteralPath $cmd -Value $lines -Encoding ASCII
  $lnk = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Zalo MCP.lnk'))
  $lnk.TargetPath = $cmd
  $lnk.WorkingDirectory = $Repo
  $lnk.Save()
  Start-Process -FilePath $cmd -WorkingDirectory $Repo -WindowStyle Minimized
  $ok = $false
  foreach ($i in 1..60) {
    Start-Sleep -Seconds 1
    try { if ((Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec 3).StatusCode -eq 200) { $ok = $true; break } } catch { }
  }
  if (-not $ok) { throw 'Đã cài nhưng dashboard chưa lên sau 60 giây. Mở cửa sổ "Zalo MCP" ở thanh tác vụ và gửi lại chữ trong đó.' }
  $listen = @(Get-NetTCPConnection -LocalPort 3210 -State Listen | Select-Object -ExpandProperty LocalAddress -Unique)
  Write-Host "Đang nghe: $($listen -join ', ') cổng 3210"
  if (@($listen | Where-Object { $_ -ne '127.0.0.1' }).Count -gt 0) { Write-Warning 'Có địa chỉ khác 127.0.0.1 - hãy báo lại.' }
  $log = Get-Content -LiteralPath (Join-Path $Repo 'data\logs\daemon.log') -Raw -Encoding UTF8
  if ($log -match 'đang được bảo vệ bằng tài khoản Windows') { Write-Host 'Khóa cookie: đã bảo vệ bằng DPAPI.' } else { Write-Warning 'Không thấy dòng DPAPI trong nhật ký - hãy báo lại trước khi đăng nhập Zalo.' }

  Write-Host ''
  Write-Host 'CÀI XONG.' -ForegroundColor Green
  Write-Host "Trình duyệt sẽ mở ${Url}: tạo mật khẩu NGAY, rồi mới quét QR (nên dùng Zalo phụ)."
  Write-Host 'Lần sau: bấm đúp "Zalo MCP" trên màn hình nền. Thoát hẳn rồi mở lại Claude Desktop để nhận MCP.'
  Start-Process $Url
} catch {
  Write-Host ''
  Write-Host "DỪNG: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host 'Gửi lại toàn bộ chữ trong cửa sổ này để được hỗ trợ. Sửa xong có thể chạy lại, bản cài sẽ làm tiếp.'
  exit 1
}
