param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $projectRoot
$pythonPath = Join-Path $projectRoot '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $pythonPath)) { throw '请先运行 .\scripts\setup.ps1' }
if (-not (Test-Path -LiteralPath 'app\frontend\dist\index.html')) { throw '前端未构建，请先运行 setup.ps1' }
$port = 8502
$pidPath = Join-Path $projectRoot 'data\server.json'
$listeners = @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
if ($listeners.Count -gt 0) {
  if (Test-Path -LiteralPath $pidPath) {
    $saved = Get-Content -Raw -LiteralPath $pidPath | ConvertFrom-Json
    if ($listeners.OwningProcess -contains $saved.pid) {
      $health = Invoke-RestMethod 'http://127.0.0.1:8502/api/health'
      if ($health.project -eq $projectRoot) {
        Write-Host 'KnowledgeManager 已在运行：http://127.0.0.1:8502'
        if (-not $NoBrowser) { Start-Process 'http://127.0.0.1:8502' }
        return
      }
    }
  }
  throw '端口 8502 已被其他进程占用；不会停止其他应用。'
}
$process = Start-Process -FilePath $pythonPath -ArgumentList '-m','uvicorn','app.backend.main:create_app','--factory','--host','127.0.0.1','--port','8502' -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $projectRoot 'data\server.log') -RedirectStandardError (Join-Path $projectRoot 'data\server-error.log')
$ready = $false
for ($i=0;$i -lt 90;$i++) {
  Start-Sleep -Seconds 1
  if ($process.HasExited) { throw '服务启动失败，请查看 data/server-error.log。' }
  try { $health = Invoke-RestMethod 'http://127.0.0.1:8502/api/health' -TimeoutSec 2; if ($health.project -eq $projectRoot) { $ready=$true;break } } catch { }
}
if (-not $ready) { throw '启动尚未完成，请查看 data/server-error.log；首次扫描大型来源可能需要更久。' }
$listener = Get-NetTCPConnection -LocalPort $port -State Listen | Select-Object -First 1
$worker = Get-Process -Id $listener.OwningProcess
$workerCommand = (Get-CimInstance Win32_Process -Filter "ProcessId=$($worker.Id)").CommandLine
if (-not $workerCommand.Contains($pythonPath) -or $workerCommand -notmatch 'app.backend.main:create_app') { throw '端口监听进程身份验证失败。' }
@{pid=$worker.Id;started=$worker.StartTime.ToUniversalTime().ToString('o');executable=$worker.Path;project=$projectRoot;launcher=$process.Id} | ConvertTo-Json | Set-Content -LiteralPath $pidPath -Encoding UTF8
Write-Host 'KnowledgeManager 已启动：http://127.0.0.1:8502'
if (-not $NoBrowser) { Start-Process 'http://127.0.0.1:8502' }
