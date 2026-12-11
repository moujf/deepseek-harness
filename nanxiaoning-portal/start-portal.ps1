param(
  [int]$Port = 3199,
  [string]$Patch = 'C:/tmp/nx-demo-user.yml'
)

if (-not (Test-Path $Patch)) {
  throw "Patch overlay not found: $Patch (local demo overlay, kept outside the repo)"
}

if (-not $env:NX_PORTAL_DEMO_PASSWORD) {
  $env:NX_PORTAL_DEMO_PASSWORD = Read-Host 'NX_PORTAL_DEMO_PASSWORD'
}

Set-Location (Split-Path -Parent $PSScriptRoot)
pnpm dsh --profile nanxiaoning --patch $Patch --no-open --port $Port
