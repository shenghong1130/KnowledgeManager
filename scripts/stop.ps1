$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$pidPath = Join-Path $projectRoot 'data\server.json'
if (-not (Test-Path -LiteralPath $pidPath)) { Write-Host '没有由本项目启动的进程记录。'; return }
$saved = Get-Content -Raw -LiteralPath $pidPath | ConvertFrom-Json
$process = Get-Process -Id $saved.pid -ErrorAction SilentlyContinue
if ($process) {
  $expectedPath = Join-Path $projectRoot '.venv\Scripts\python.exe'
  $actualPath = $process.Path
  $startMatches = $process.StartTime.ToUniversalTime().ToString('o') -eq $saved.started
  $cim = Get-CimInstance Win32_Process -Filter "ProcessId=$($saved.pid)"
  if ($saved.project -ne $projectRoot -or -not $startMatches -or $actualPath -ne $saved.executable -or -not $cim.CommandLine.Contains($expectedPath) -or $cim.CommandLine -notmatch 'app.backend.main:create_app') {
    throw '进程身份校验失败，拒绝停止。请检查 data/server.json。'
  }
  Stop-Process -Id $process.Id
  Wait-Process -Id $process.Id -ErrorAction SilentlyContinue
}
Remove-Item -LiteralPath $pidPath
Write-Host 'KnowledgeManager 已停止。'
