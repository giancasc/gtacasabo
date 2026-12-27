@echo off
chcp 65001 >nul
title GTA Cerro - Pull desde GitHub
set "PULL_DIR=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$c = [System.IO.File]::ReadAllText('%~f0', [System.Text.Encoding]::UTF8); $m = '#__PS_' + 'START__'; $i = $c.IndexOf($m); Invoke-Expression $c.Substring($i + $m.Length)"
set "PULL_EXIT=%errorlevel%"
if not "%~1"=="--no-pause" (
  echo.
  pause
)
exit /b %PULL_EXIT%

#__PS_START__
$ErrorActionPreference = 'Stop'

$root = [System.IO.Path]::GetFullPath($env:PULL_DIR.TrimEnd('\', '/'))
Set-Location -LiteralPath $root

$configPath = Join-Path $root '.github-sync.json'

function Find-Git {
  $cmd = Get-Command git -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $candidates = @(
    (Join-Path $env:ProgramFiles 'Git\cmd\git.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'Git\cmd\git.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\Git\cmd\git.exe'),
    (Join-Path $env:USERPROFILE 'scoop\shims\git.exe')
  )
  foreach ($c in $candidates) {
    if ($c -and (Test-Path -LiteralPath $c)) { return $c }
  }
  return $null
}

function Invoke-Git {
  param([string[]]$GitArgs)
  $prevEAP = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $out = & $script:gitExe @GitArgs 2>&1
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prevEAP
  }
  $text = ($out | ForEach-Object { $_.ToString() }) -join "`n"
  return [PSCustomObject]@{
    ExitCode = $code
    Output   = $text.Trim()
  }
}

function Load-Config {
  if (Test-Path -LiteralPath $configPath) {
    try {
      return Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
    } catch {}
  }
  return $null
}

Write-Host '=================================================' -ForegroundColor Cyan
Write-Host '  GTA Cerro - Traer cambios de GitHub (Pull)     ' -ForegroundColor Cyan
Write-Host '=================================================' -ForegroundColor Cyan
Write-Host "Carpeta: $root" -ForegroundColor DarkGray
Write-Host ''

$script:gitExe = Find-Git
if (-not $script:gitExe) {
  Write-Host 'No se encontro Git instalado en este equipo.' -ForegroundColor Red
  Write-Host 'Instala Git desde: https://git-scm.com/download/win (o ejecuta SINCRONIZAR_GITHUB.bat).' -ForegroundColor Yellow
  exit 1
}

$gitDir = Join-Path $root '.git'
if (-not (Test-Path -LiteralPath $gitDir)) {
  Write-Host 'Esta carpeta todavia no esta conectada a un repositorio Git.' -ForegroundColor Red
  Write-Host 'Ejecuta primero SINCRONIZAR_GITHUB.bat para configurarla.' -ForegroundColor Yellow
  exit 1
}

if ((Test-Path -LiteralPath (Join-Path $gitDir 'rebase-merge')) -or
    (Test-Path -LiteralPath (Join-Path $gitDir 'rebase-apply')) -or
    (Test-Path -LiteralPath (Join-Path $gitDir 'MERGE_HEAD'))) {
  Write-Host 'Hay un rebase o merge sin terminar en este repositorio.' -ForegroundColor Red
  Write-Host 'Resuelve los conflictos pendientes o ejecuta "git rebase --abort" / "git merge --abort" antes de hacer pull.' -ForegroundColor Yellow
  exit 1
}

$cfg = Load-Config

$remoteRes = Invoke-Git @('remote', 'get-url', 'origin')
if ($remoteRes.ExitCode -ne 0 -or [string]::IsNullOrWhiteSpace($remoteRes.Output)) {
  if ($cfg -and -not [string]::IsNullOrWhiteSpace($cfg.repoUrl)) {
    Invoke-Git @('remote', 'add', 'origin', $cfg.repoUrl) | Out-Null
    $remoteUrl = $cfg.repoUrl
  } else {
    Write-Host 'No se encontro el remoto "origin". Configuralo primero con SINCRONIZAR_GITHUB.bat.' -ForegroundColor Red
    exit 1
  }
} else {
  $remoteUrl = $remoteRes.Output
}

$branch = (Invoke-Git @('branch', '--show-current')).Output
if ([string]::IsNullOrWhiteSpace($branch)) {
  if ($cfg -and -not [string]::IsNullOrWhiteSpace($cfg.branch)) {
    $branch = $cfg.branch
  } else {
    $branch = 'main'
  }
}

Write-Host "Repositorio: $remoteUrl" -ForegroundColor DarkGray
Write-Host "Rama:        $branch" -ForegroundColor DarkGray
Write-Host ''

Write-Host "Consultando cambios en GitHub (origin/$branch)..." -ForegroundColor Cyan
$fetch = Invoke-Git @('fetch', 'origin')
if ($fetch.ExitCode -ne 0) {
  Write-Host 'Error al conectar con GitHub:' -ForegroundColor Red
  if (-not [string]::IsNullOrWhiteSpace($fetch.Output)) {
    Write-Host $fetch.Output -ForegroundColor DarkRed
  }
  exit 1
}

$remoteRef = Invoke-Git @('show-ref', '--verify', "refs/remotes/origin/$branch")
if ($remoteRef.ExitCode -ne 0) {
  Write-Host "La rama 'origin/$branch' no existe en GitHub." -ForegroundColor Yellow
  exit 1
}

$incomingRes = Invoke-Git @('rev-list', '--count', "HEAD..origin/$branch")
$incomingCount = 0
if ($incomingRes.ExitCode -eq 0 -and $incomingRes.Output -match '^\d+$') {
  $incomingCount = [int]$incomingRes.Output
}

if ($incomingCount -eq 0) {
  Write-Host "Ya estas actualizado con origin/$branch. No hay cambios nuevos." -ForegroundColor Green
  exit 0
}

Write-Host "Se encontraron $incomingCount commit(s) nuevo(s) en GitHub:" -ForegroundColor Yellow
$logRes = Invoke-Git @('log', '--oneline', '-n', '15', "HEAD..origin/$branch")
if ($logRes.ExitCode -eq 0 -and -not [string]::IsNullOrWhiteSpace($logRes.Output)) {
  Write-Host $logRes.Output -ForegroundColor Gray
  if ($incomingCount -gt 15) {
    Write-Host "... y $($incomingCount - 15) commit(s) mas." -ForegroundColor DarkGray
  }
}
Write-Host ''

$statusRes = Invoke-Git @('status', '--porcelain')
if (-not [string]::IsNullOrWhiteSpace($statusRes.Output)) {
  Write-Host 'Cambios locales detectados: se guardaran temporalmente y se volveran a aplicar (--autostash).' -ForegroundColor DarkYellow
}

$beforeHead = (Invoke-Git @('rev-parse', 'HEAD')).Output

Write-Host "Descargando y aplicando cambios desde origin/$branch..." -ForegroundColor Cyan
$pull = Invoke-Git @('pull', '--rebase', '--autostash', 'origin', $branch)

if ($pull.ExitCode -ne 0) {
  Write-Host ''
  Write-Host 'No se pudo completar el pull:' -ForegroundColor Red
  if (-not [string]::IsNullOrWhiteSpace($pull.Output)) {
    Write-Host $pull.Output -ForegroundColor DarkRed
  }
  if ((Test-Path -LiteralPath (Join-Path $gitDir 'rebase-merge')) -or
      (Test-Path -LiteralPath (Join-Path $gitDir 'rebase-apply'))) {
    Write-Host ''
    Write-Host 'Hubo un conflicto con tus cambios locales.' -ForegroundColor Yellow
    Write-Host 'Resuelve los conflictos y ejecuta "git rebase --continue", o ejecuta "git rebase --abort" para deshacer.' -ForegroundColor Yellow
  }
  exit 1
}

$afterHead = (Invoke-Git @('rev-parse', 'HEAD')).Output

Write-Host ''
Write-Host "Pull completado correctamente desde origin/$branch." -ForegroundColor Green

if (-not [string]::IsNullOrWhiteSpace($beforeHead) -and
    -not [string]::IsNullOrWhiteSpace($afterHead) -and
    $beforeHead -ne $afterHead) {
  $diffRes = Invoke-Git @('diff', '--stat', "$beforeHead..$afterHead")
  if ($diffRes.ExitCode -eq 0 -and -not [string]::IsNullOrWhiteSpace($diffRes.Output)) {
    Write-Host ''
    Write-Host 'Archivos actualizados:' -ForegroundColor Cyan
    Write-Host $diffRes.Output -ForegroundColor Gray
  }
}

exit 0
