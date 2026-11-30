param(
  [switch]$NoBrowser,
  [int]$StartPort = 8080
)

$ErrorActionPreference = 'Stop'
$root = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
$rootNorm = $root.TrimEnd('\') + '\'
$indexName = 'GTA_Casab' + [char]0x00F3 + '_11.html'
if (-not (Test-Path -LiteralPath (Join-Path $root $indexName) -PathType Leaf)) {
  $alt = Get-ChildItem -LiteralPath $root -Filter '*.html' | Where-Object { $_.Name -notlike '*.backup.html' } | Select-Object -First 1
  if ($alt) { $indexName = $alt.Name }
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
  '.mp3'  = 'audio/mpeg'
  '.ogg'  = 'audio/ogg'
  '.wav'  = 'audio/wav'
  '.png'  = 'image/png'
  '.jpg'  = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.svg'  = 'image/svg+xml'
  '.ico'  = 'image/x-icon'
  '.wasm' = 'application/wasm'
  '.woff' = 'font/woff'
  '.woff2' = 'font/woff2'
  '.ttf'  = 'font/ttf'
  '.otf'  = 'font/otf'
}

$listener = $null
$port = $StartPort
for ($p = $StartPort; $p -lt ($StartPort + 20); $p++) {
  $tryListener = New-Object System.Net.HttpListener
  $tryListener.Prefixes.Add("http://localhost:$p/")
  try {
    $tryListener.Start()
    $listener = $tryListener
    $port = $p
    break
  } catch {
    try { $tryListener.Close() } catch {}
  }
}

if (-not $listener) {
  Write-Host "[ERROR] No se encontro un puerto libre entre $StartPort y $($StartPort + 19)." -ForegroundColor Red
  exit 1
}

$url = "http://localhost:$port/"
Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "  GTA Casabo - Servidor local activo" -ForegroundColor Yellow
Write-Host "  URL: $url" -ForegroundColor Green
Write-Host "  Carpeta: $root"
Write-Host "  Deja esta ventana abierta mientras jugas."
Write-Host "  Presiona Ctrl+C para cerrar el servidor."
Write-Host "==================================================" -ForegroundColor Cyan

if (-not $NoBrowser) {
  try {
    Start-Process $url
  } catch {
    Write-Host "[AVISO] Abri manualmente en tu navegador: $url" -ForegroundColor Yellow
  }
}

try {
  while ($listener.IsListening) {
    $asyncTask = $listener.GetContextAsync()
    while (-not $asyncTask.Wait(250)) {
      if (-not $listener.IsListening) { break }
    }
    if (-not $listener.IsListening -or -not $asyncTask.IsCompleted) { break }
    $ctx = $asyncTask.Result
    $req = $ctx.Request
    $res = $ctx.Response
    try {
      $rawPath = $req.Url.AbsolutePath
      if ($rawPath -eq '/' -or $rawPath -eq '') {
        $relPath = $indexName
      } else {
        $relPath = [System.Uri]::UnescapeDataString($rawPath).TrimStart('/').Replace('/', '\')
      }
      $fullPath = [System.IO.Path]::GetFullPath((Join-Path $root $relPath))
      if (-not $fullPath.StartsWith($rootNorm, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $fullPath -PathType Leaf)) {
        $res.StatusCode = 404
        $res.ContentType = 'text/plain; charset=utf-8'
        $buf = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found: $rawPath")
        $res.ContentLength64 = $buf.Length
        if ($req.HttpMethod -ne 'HEAD') {
          $res.OutputStream.Write($buf, 0, $buf.Length)
        }
      } else {
        $ext = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
        $res.ContentType = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' }
        $res.AddHeader('Accept-Ranges', 'bytes')
        $res.AddHeader('Cache-Control', 'no-cache')
        $fi = New-Object System.IO.FileInfo($fullPath)
        $len = $fi.Length
        $range = $req.Headers['Range']
        if ($range -and $range -match '^bytes=(\d*)-(\d*)$') {
          $start = if ($matches[1] -ne '') { [int64]$matches[1] } else { 0 }
          $end = if ($matches[2] -ne '') { [int64]$matches[2] } else { $len - 1 }
          if ($end -ge $len) { $end = $len - 1 }
          if ($start -gt $end -or $start -lt 0) {
            $res.StatusCode = 416
            $res.AddHeader('Content-Range', "bytes */$len")
          } else {
            $chunkLen = $end - $start + 1
            $res.StatusCode = 206
            $res.AddHeader('Content-Range', "bytes $start-$end/$len")
            $res.ContentLength64 = $chunkLen
            if ($req.HttpMethod -ne 'HEAD') {
              $fs = [System.IO.File]::OpenRead($fullPath)
              try {
                $fs.Seek($start, [System.IO.SeekOrigin]::Begin) | Out-Null
                $buf = New-Object byte[] 65536
                $rem = $chunkLen
                while ($rem -gt 0) {
                  $r = $fs.Read($buf, 0, [Math]::Min($buf.Length, $rem))
                  if ($r -le 0) { break }
                  $res.OutputStream.Write($buf, 0, $r)
                  $rem -= $r
                }
              } finally { $fs.Dispose() }
            }
          }
        } else {
          $res.StatusCode = 200
          $res.ContentLength64 = $len
          if ($req.HttpMethod -ne 'HEAD') {
            $fs = [System.IO.File]::OpenRead($fullPath)
            try { $fs.CopyTo($res.OutputStream) } finally { $fs.Dispose() }
          }
        }
      }
    } catch {
      try {
        if ($res.OutputStream.CanWrite) { $res.StatusCode = 500 }
      } catch {}
    } finally {
      try { $res.OutputStream.Close() } catch {}
    }
  }
} finally {
  if ($listener) {
    try { $listener.Stop() } catch {}
    try { $listener.Close() } catch {}
  }
}
