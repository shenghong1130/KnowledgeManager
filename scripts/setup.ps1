param([switch]$SkipBrowser)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $projectRoot
if (-not (Get-Command python -ErrorAction SilentlyContinue)) { throw '请先安装 Python 3.11 或更新版本，并加入 PATH。' }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw '请先安装 Node.js 22.12 或更新版本，并加入 PATH。' }
python -c "import sys; assert sys.version_info >= (3,11), 'Python 3.11+ required'"
if ($LASTEXITCODE -ne 0) { throw 'Python 版本过低' }
node -e "const v=process.versions.node.split('.').map(Number); if(v[0]<22||(v[0]===22&&v[1]<12))process.exit(1)"
if ($LASTEXITCODE -ne 0) { throw 'Node.js 版本过低，需要 22.12+' }
if (-not (Test-Path -LiteralPath '.venv\Scripts\python.exe')) { python -m venv .venv }
& '.\.venv\Scripts\python.exe' -m pip install -r app/backend/requirements-lock.txt
if ($LASTEXITCODE -ne 0) { throw '后端依赖安装失败' }
Push-Location app/frontend
try {
  if ((Test-Path package-lock.json) -and -not (Test-Path node_modules/.package-lock.json)) { npm.cmd ci --prefer-offline --no-audit --no-fund } else { npm.cmd install --prefer-offline --no-audit --no-fund }
  if ($LASTEXITCODE -ne 0) { throw '前端依赖安装失败' }
  npm.cmd run build
  if ($LASTEXITCODE -ne 0) { throw '前端构建失败' }
} finally { Pop-Location }
& '.\.venv\Scripts\python.exe' -c "from app.backend.main import create_app; create_app(watch=False); print('Database initialized safely')"
if ($LASTEXITCODE -ne 0) { throw '数据库初始化失败，现有数据已保留，请检查错误信息。' }
Write-Host '安装完成。运行 .\scripts\start.ps1 启动系统。'
