@echo off
chcp 65001 >nul
title GTA Cerro - Sincronizador automatico con GitHub
set "SYNC_DIR=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$c = [System.IO.File]::ReadAllText('%~f0', [System.Text.Encoding]::UTF8); $m = '#__PS_' + 'START__'; $i = $c.IndexOf($m); Invoke-Expression $c.Substring($i + $m.Length)"
if errorlevel 1 (
  echo.
  echo Ocurrio un error en el sincronizador.
  pause
)
exit /b

#__PS_START__
$ErrorActionPreference = 'Stop'

$root = [System.IO.Path]::GetFullPath($env:SYNC_DIR.TrimEnd('\', '/'))
Set-Location -LiteralPath $root

$configPath = Join-Path $root '.github-sync.json'
$logPath    = Join-Path $root '.github-sync.log'

function Write-Log {
  param(
    [string]$Message,
    [string]$Color = 'Gray',
    [switch]$FileOnly
  )
  $ts = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
  $line = "[$ts] $Message"
  if (-not $FileOnly) {
    Write-Host $line -ForegroundColor $Color
  }
  try {
    Add-Content -LiteralPath $logPath -Value $line -Encoding UTF8
  } catch {}
}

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
    } catch {
      Write-Log "No se pudo leer .github-sync.json; se volvera a configurar." 'Yellow'
    }
  }
  return $null
}

function Save-Config {
  param($Config)
  $Config | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $configPath -Encoding UTF8
}

function Should-IgnorePath {
  param([string]$RelPath)
  if ([string]::IsNullOrWhiteSpace($RelPath)) { return $true }
  $n = $RelPath.Replace('/', '\').TrimStart('\')
  if ($n -eq '.git' -or $n.StartsWith('.git\')) { return $true }
  if ($n -eq '.github-sync.log' -or $n -eq '.github-sync.json') { return $true }
  if ($n.StartsWith('node_modules\')) { return $true }
  $leaf = [System.IO.Path]::GetFileName($n)
  if ($leaf -like '*.tmp' -or $leaf -like '*.swp' -or $leaf -like '*.part' -or $leaf -like '*.bak' -or $leaf -like '~$*') { return $true }
  return $false
}

function Ensure-GitInstalled {
  $script:gitExe = Find-Git
  if ($script:gitExe) { return }

  Write-Host ''
  Write-Host 'No se encontro Git instalado en este equipo.' -ForegroundColor Yellow
  $resp = Read-Host 'Quieres descargar e instalar Git para Windows automaticamente? (S/N)'
  if ($resp -notmatch '^[sSyY]') {
    Write-Host 'Instalacion cancelada. Puedes descargarlo desde: https://git-scm.com/download/win' -ForegroundColor Yellow
    exit 1
  }

  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Write-Log 'Buscando la ultima version oficial de Git para Windows...' 'Cyan'
    $release = Invoke-RestMethod -Uri 'https://api.github.com/repos/git-for-windows/git/releases/latest' -Headers @{ 'User-Agent' = 'GTA-Cerro-Sync' }
    $asset = $release.assets | Where-Object { $_.name -match '^Git-[\d\.]+-64-bit\.exe$' } | Select-Object -First 1
    if (-not $asset) {
      throw 'No se encontro el instalador 64-bit en la ultima release de Git.'
    }

    $installerPath = Join-Path $env:TEMP $asset.name
    Write-Log "Descargando $($asset.name)..." 'Cyan'
    $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
    if ($curl) {
      & $curl.Source -L --fail --progress-bar -o $installerPath $asset.browser_download_url
      if ($LASTEXITCODE -ne 0) {
        throw "curl fallo con codigo $LASTEXITCODE"
      }
    } else {
      Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $installerPath -UseBasicParsing
    }

    Write-Log 'Abriendo instalador de Git (pulsa Siguiente -> Instalar en la ventana que se abre)...' 'Cyan'
    $proc = Start-Process -FilePath $installerPath -Wait -PassThru
    Remove-Item -LiteralPath $installerPath -ErrorAction SilentlyContinue

    $script:gitExe = Find-Git
    if ($script:gitExe) {
      Write-Log "Git instalado correctamente: $script:gitExe" 'Green'
      return
    }

    Write-Log "El instalador termino (codigo $($proc.ExitCode)), pero Git no se encontro en las rutas esperadas." 'Yellow'
    Write-Host 'Si lo instalaste en otra carpeta, agregalo al PATH o vuelve a abrir esta ventana.' -ForegroundColor Yellow
    exit 1
  } catch {
    Write-Log "Error al descargar o instalar Git: $($_.Exception.Message)" 'Red'
    Write-Host 'Puedes descargarlo manualmente desde: https://git-scm.com/download/win' -ForegroundColor Cyan
    exit 1
  }
}

function Ensure-GitIdentity {
  $name = (Invoke-Git @('config', 'user.name')).Output
  $email = (Invoke-Git @('config', 'user.email')).Output

  if ([string]::IsNullOrWhiteSpace($name)) {
    $name = Read-Host 'Tu nombre para los commits de Git'
    if ([string]::IsNullOrWhiteSpace($name)) { $name = 'Auto Sync' }
    Invoke-Git @('config', 'user.name', $name) | Out-Null
  }
  if ([string]::IsNullOrWhiteSpace($email)) {
    $email = Read-Host 'Tu email de GitHub para los commits'
    if ([string]::IsNullOrWhiteSpace($email)) { $email = 'autosync@users.noreply.github.com' }
    Invoke-Git @('config', 'user.email', $email) | Out-Null
  }
}

function Ensure-RepoConfigured {
  $cfg = Load-Config
  if (-not $cfg) {
    $cfg = [PSCustomObject]@{
      repoUrl         = ''
      branch          = 'main'
      debounceSeconds = 5
      pullBeforePush  = $true
    }
  }

  $gitDir = Join-Path $root '.git'
  if (-not (Test-Path -LiteralPath $gitDir)) {
    Write-Host ''
    Write-Host '=== Configuracion inicial del repositorio de GitHub ===' -ForegroundColor Cyan
    if ([string]::IsNullOrWhiteSpace($cfg.repoUrl)) {
      $url = Read-Host 'Pega la URL de tu repo de GitHub (ej. https://github.com/usuario/mi-repo.git)'
      $url = $url.Trim()
      if ([string]::IsNullOrWhiteSpace($url)) {
        Write-Host 'URL vacia. Saliendo.' -ForegroundColor Red
        exit 1
      }
      $cfg.repoUrl = $url
    }

    $branchInput = Read-Host "Rama a sincronizar [$($cfg.branch)]"
    if (-not [string]::IsNullOrWhiteSpace($branchInput)) {
      $cfg.branch = $branchInput.Trim()
    }

    Write-Log "Inicializando repositorio Git en la rama '$($cfg.branch)'..." 'Cyan'
    $r = Invoke-Git @('init', '-b', $cfg.branch)
    if ($r.ExitCode -ne 0) {
      # Compatibilidad con versiones antiguas de Git
      Invoke-Git @('init') | Out-Null
      Invoke-Git @('checkout', '-B', $cfg.branch) | Out-Null
    }
    Invoke-Git @('remote', 'add', 'origin', $cfg.repoUrl) | Out-Null
    Save-Config $cfg

    Write-Log 'Conectando con GitHub (si te pide iniciar sesion, completalo en el navegador)...' 'Cyan'
    $fetch = Invoke-Git @('fetch', 'origin')
    if ($fetch.ExitCode -eq 0) {
      $remoteRef = Invoke-Git @('show-ref', '--verify', "refs/remotes/origin/$($cfg.branch)")
      if ($remoteRef.ExitCode -eq 0) {
        # Alinea el indice con el remoto SIN sobrescribir archivos locales
        Invoke-Git @('reset', '--mixed', "origin/$($cfg.branch)") | Out-Null
        Invoke-Git @('branch', "--set-upstream-to=origin/$($cfg.branch)", $cfg.branch) | Out-Null
        Write-Log "Historial alineado con origin/$($cfg.branch) sin borrar tus archivos locales." 'Green'
      } else {
        Write-Log "La rama '$($cfg.branch)' aun no existe en GitHub; se creara con el primer envio." 'Yellow'
      }
    } else {
      Write-Log "Aviso al consultar origin: $($fetch.Output)" 'Yellow'
    }
  } else {
    $remoteUrl = (Invoke-Git @('remote', 'get-url', 'origin')).Output
    if ([string]::IsNullOrWhiteSpace($remoteUrl)) {
      $url = Read-Host 'No hay remote "origin". Pega la URL de tu repo de GitHub'
      $url = $url.Trim()
      if ([string]::IsNullOrWhiteSpace($url)) {
        Write-Host 'URL vacia. Saliendo.' -ForegroundColor Red
        exit 1
      }
      Invoke-Git @('remote', 'add', 'origin', $url) | Out-Null
      $cfg.repoUrl = $url
    } elseif ([string]::IsNullOrWhiteSpace($cfg.repoUrl)) {
      $cfg.repoUrl = $remoteUrl
    }

    $currentBranch = (Invoke-Git @('branch', '--show-current')).Output
    if (-not [string]::IsNullOrWhiteSpace($currentBranch)) {
      $cfg.branch = $currentBranch
    }
    Save-Config $cfg
  }

  Ensure-GitIdentity
  return $cfg
}

function Sync-Now {
  param($Config, [switch]$ForcePull)

  if ($ForcePull) {
    Write-Log "Buscando cambios en GitHub (origin/$($Config.branch))..." 'Cyan'
    $pull = Invoke-Git @('pull', '--rebase', '--autostash', 'origin', $Config.branch)
    if ($pull.ExitCode -eq 0) {
      Write-Log 'Pull completado.' 'Green'
    } else {
      Write-Log "No se pudo hacer pull: $($pull.Output)" 'Red'
    }
    return
  }

  $status = Invoke-Git @('status', '--porcelain')
  if ($status.ExitCode -ne 0) {
    Write-Log "Error al leer estado de Git: $($status.Output)" 'Red'
    return
  }

  if ([string]::IsNullOrWhiteSpace($status.Output)) {
    # Comprobar si hay commits locales sin subir
    $ahead = Invoke-Git @('rev-list', '--count', "origin/$($Config.branch)..HEAD")
    if ($ahead.ExitCode -ne 0 -or $ahead.Output -eq '0' -or [string]::IsNullOrWhiteSpace($ahead.Output)) {
      return
    }
    Write-Log "Subiendo $($ahead.Output) commit(s) pendiente(s)..." 'Cyan'
  } else {
    $lines = @($status.Output -split "`r?`n" | Where-Object { $_.Trim().Length -gt 0 })
    $count = $lines.Count
    $sample = ($lines | Select-Object -First 3 | ForEach-Object { $_.Substring([Math]::Min(3, $_.Length)).Trim() }) -join ', '
    if ($count -gt 3) { $sample += ", +$($count - 3) mas" }

    Write-Log "Cambios detectados ($count): $sample" 'Yellow'

    $add = Invoke-Git @('add', '-A')
    if ($add.ExitCode -ne 0) {
      Write-Log "Error en git add: $($add.Output)" 'Red'
      return
    }

    $msg = "Auto-sync $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ($count cambio(s))"
    $commit = Invoke-Git @('commit', '-m', $msg)
    if ($commit.ExitCode -ne 0) {
      if ($commit.Output -match 'nothing to commit') {
        return
      }
      Write-Log "Error en git commit: $($commit.Output)" 'Red'
      return
    }
    Write-Log "Commit creado: $msg" 'DarkCyan'
  }

  if ($Config.pullBeforePush) {
    $remoteExists = Invoke-Git @('ls-remote', '--heads', 'origin', $Config.branch)
    if ($remoteExists.ExitCode -eq 0 -and -not [string]::IsNullOrWhiteSpace($remoteExists.Output)) {
      $pull = Invoke-Git @('pull', '--rebase', '--autostash', 'origin', $Config.branch)
      if ($pull.ExitCode -ne 0) {
        Write-Log "Conflicto o error al actualizar desde GitHub. Resuelvelo antes de seguir subiendo: $($pull.Output)" 'Red'
        return
      }
    }
  }

  $push = Invoke-Git @('push', '-u', 'origin', $Config.branch)
  if ($push.ExitCode -eq 0) {
    Write-Log "Subido correctamente a origin/$($Config.branch)." 'Green'
  } else {
    Write-Log "Error al subir a GitHub: $($push.Output)" 'Red'
  }
}

Clear-Host
Write-Host '=================================================' -ForegroundColor Cyan
Write-Host '  GTA Cerro - Sincronizador automatico GitHub    ' -ForegroundColor Cyan
Write-Host '=================================================' -ForegroundColor Cyan
Write-Host "Carpeta: $root" -ForegroundColor DarkGray

Ensure-GitInstalled
$cfg = Ensure-RepoConfigured

$debounce = if ($cfg.debounceSeconds -and [int]$cfg.debounceSeconds -ge 1) { [int]$cfg.debounceSeconds } else { 5 }

Write-Host ''
Write-Log "Vigilando cambios en: $root" 'Green'
Write-Log "Destino: $($cfg.repoUrl) (rama: $($cfg.branch), espera: ${debounce}s)" 'Green'
Write-Host 'Atajos: [S] Subir ahora  |  [P] Traer cambios (pull)  |  [Q] Salir' -ForegroundColor DarkGray
Write-Host ''

# Primera sincronizacion por si ya habia cambios pendientes
Sync-Now -Config $cfg

$watcher = New-Object System.IO.FileSystemWatcher
$watcher.Path = $root
$watcher.IncludeSubdirectories = $true
$watcher.NotifyFilter = [System.IO.NotifyFilters]'FileName, DirectoryName, LastWrite, Size'
$watcher.InternalBufferSize = 65536

$pending = $false
$lastChange = Get-Date
$lastPeriodicCheck = Get-Date

try {
  while ($true) {
    # Teclas de atajo sin bloquear
    if ([Console]::KeyAvailable) {
      $key = [Console]::ReadKey($true)
      switch ($key.KeyChar.ToString().ToUpper()) {
        'Q' {
          Write-Log 'Sincronizador detenido por el usuario.' 'Yellow'
          break
        }
        'S' {
          Write-Log 'Sincronizacion manual solicitada...' 'Cyan'
          $pending = $false
          Sync-Now -Config $cfg
        }
        'P' {
          Sync-Now -Config $cfg -ForcePull
        }
      }
      if ($key.KeyChar.ToString().ToUpper() -eq 'Q') { break }
    }

    $res = $watcher.WaitForChanged([System.IO.WatcherChangeTypes]::All, 1000)
    if (-not $res.TimedOut) {
      $changedPath = $res.Name
      if (-not (Should-IgnorePath $changedPath)) {
        if (-not $pending) {
          Write-Log "Cambio detectado: $changedPath (esperando ${debounce}s...)" 'DarkYellow'
        }
        $pending = $true
        $lastChange = Get-Date
      }
    }

    if ($pending) {
      $elapsed = ((Get-Date) - $lastChange).TotalSeconds
      if ($elapsed -ge $debounce) {
        $pending = $false
        Sync-Now -Config $cfg
        $lastPeriodicCheck = Get-Date
      }
    } elseif (((Get-Date) - $lastPeriodicCheck).TotalSeconds -ge 15) {
      # Respaldo periodico por si algun editor guarda de forma atomica
      Sync-Now -Config $cfg
      $lastPeriodicCheck = Get-Date
    }
  }
} finally {
  $watcher.Dispose()
}
