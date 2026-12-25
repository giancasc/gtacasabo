@echo off
chcp 65001 >nul
title GTA Cerro - Servidor Local
set "GAME_DIR=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$c = [System.IO.File]::ReadAllText('%~f0', [System.Text.Encoding]::UTF8); $m = '#__PS_' + 'START__'; $i = $c.IndexOf($m); Invoke-Expression $c.Substring($i + $m.Length)"
if errorlevel 1 (
  echo.
  echo Ocurrio un error al iniciar el servidor.
  pause
)
exit /b

#__PS_START__
$ErrorActionPreference = 'Stop'

$root = [System.IO.Path]::GetFullPath($env:GAME_DIR.TrimEnd('\', '/'))
if (-not (Test-Path -LiteralPath (Join-Path $root 'index.html'))) {
  Write-Host "No se encontro index.html en: $root" -ForegroundColor Red
  exit 1
}

$mime = @{
  '.html' = 'text/html; charset=utf-8'
  '.htm'  = 'text/html; charset=utf-8'
  '.js'   = 'application/javascript; charset=utf-8'
  '.mjs'  = 'application/javascript; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.glb'  = 'model/gltf-binary'
  '.gltf' = 'model/gltf+json'
  '.png'  = 'image/png'
  '.jpg'  = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.webp' = 'image/webp'
  '.svg'  = 'image/svg+xml'
  '.ico'  = 'image/x-icon'
  '.woff' = 'font/woff'
  '.woff2'= 'font/woff2'
  '.ttf'  = 'font/ttf'
  '.mp3'  = 'audio/mpeg'
  '.wav'  = 'audio/wav'
  '.ogg'  = 'audio/ogg'
  '.m4a'  = 'audio/mp4'
}

$listener = $null
$port = 0
foreach ($p in 8080..8099) {
  try {
    $l = New-Object System.Net.HttpListener
    $l.Prefixes.Add("http://localhost:$p/")
    $l.Start()
    $listener = $l
    $port = $p
    break
  } catch {
    if ($l) { try { $l.Close() } catch {} }
  }
}

if (-not $listener) {
  Write-Host "No se pudo abrir ningun puerto entre 8080 y 8099." -ForegroundColor Red
  exit 1
}

$url = "http://localhost:$port/"
Write-Host ""
Write-Host "  ==========================================" -ForegroundColor Cyan
Write-Host "              GTA CERRO - LISTO             " -ForegroundColor Green
Write-Host "  ==========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "  Abriendo el juego en: $url" -ForegroundColor Yellow
Write-Host "  Carpeta: $root" -ForegroundColor DarkGray
Write-Host ""
Write-Host "  Deja esta ventana abierta mientras juegas." -ForegroundColor White
Write-Host "  Cierrala (o pulsa Ctrl+C) para salir." -ForegroundColor White
Write-Host ""

Start-Process $url

$rootPrefix = $root.TrimEnd('\') + '\'

try {
  while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $req = $ctx.Request
    $res = $ctx.Response
    try {
      $rawPath = [System.Uri]::UnescapeDataString($req.Url.AbsolutePath)
      if ($rawPath -eq '/' -or $rawPath -eq '') { $rawPath = '/index.html' }
      $rel = $rawPath.TrimStart('/').Replace('/', '\')
      $fullPath = [System.IO.Path]::GetFullPath((Join-Path $root $rel))

      if (-not $fullPath.StartsWith($rootPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
        $res.StatusCode = 403
        $res.Close()
        continue
      }

      if (-not (Test-Path -LiteralPath $fullPath -PathType Leaf)) {
        $res.StatusCode = 404
        $res.Close()
        continue
      }

      $ext = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
      $ct = $mime[$ext]
      if (-not $ct) { $ct = 'application/octet-stream' }
      $res.ContentType = $ct
      $res.AddHeader('Cache-Control', 'no-cache')
      $res.AddHeader('Accept-Ranges', 'bytes')

      $fi = New-Object System.IO.FileInfo($fullPath)
      $total = $fi.Length

      if ($req.HttpMethod -eq 'HEAD') {
        $res.ContentLength64 = $total
        $res.StatusCode = 200
        $res.Close()
        continue
      }

      $start = 0L
      $end = $total - 1L
      $rangeHeader = $req.Headers['Range']
      if ($rangeHeader -and $rangeHeader -match '^bytes=(\d*)-(\d*)$' -and $total -gt 0) {
        if ($Matches[1] -ne '') { $start = [int64]$Matches[1] }
        if ($Matches[2] -ne '') { $end = [int64]$Matches[2] }
        if ($start -ge $total -or $end -lt $start) {
          $res.StatusCode = 416
          $res.AddHeader('Content-Range', "bytes */$total")
          $res.Close()
          continue
        }
        if ($end -ge $total) { $end = $total - 1L }
        $res.StatusCode = 206
        $res.AddHeader('Content-Range', "bytes $start-$end/$total")
      } else {
        $res.StatusCode = 200
      }

      $length = $end - $start + 1L
      if ($total -eq 0) { $length = 0L }
      $res.ContentLength64 = $length

      if ($length -gt 0) {
        $fs = [System.IO.File]::Open($fullPath, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::Read)
        try {
          if ($start -gt 0) { [void]$fs.Seek($start, [System.IO.SeekOrigin]::Begin) }
          $buf = New-Object byte[] 65536
          $rem = $length
          while ($rem -gt 0) {
            $toRead = [int][Math]::Min($buf.Length, $rem)
            $read = $fs.Read($buf, 0, $toRead)
            if ($read -le 0) { break }
            $res.OutputStream.Write($buf, 0, $read)
            $rem -= $read
          }
        } finally {
          $fs.Close()
        }
      }
      $res.Close()
    } catch {
      try { $res.Abort() } catch {}
    }
  }
} finally {
  try { $listener.Stop() } catch {}
  try { $listener.Close() } catch {}
}
