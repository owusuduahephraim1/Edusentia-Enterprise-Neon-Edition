# Nipe International School: PRIVATE Windows operator runbook.
# Source = real Nipe production. Target = separately protected Neon recovery DB.
# Credentials are entered as SecureString and cleared from this PowerShell
# process after each operation. NEVER copy credentials into chat or GitHub.
# No direct in-place recovery operation exists in this launcher.
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)]
  [ValidateSet("Preflight","ExportFullDatabase","VerifyFullDatabaseArchive","RestoreIsolatedDatabaseOnly","CreatePrivateRecoveryBucket")]
  [string]$Action
)
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

function Read-Private([string]$Prompt) {
  $secure = Read-Host -Prompt $Prompt -AsSecureString
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}
function Need-Text([string]$Prompt) {
  $value = Read-Host -Prompt $Prompt
  if ([string]::IsNullOrWhiteSpace($value)) { throw "Required value missing." }
  return $value.Trim()
}
function Put-Env([string]$Name, [string]$Value) {
  [Environment]::SetEnvironmentVariable($Name,$Value,"Process")
}
$managed = New-Object "System.Collections.Generic.List[string]"
function Secret-Env([string]$Name, [string]$Value) {
  Put-Env $Name $Value
  $script:managed.Add($Name)
}
function Confirm-Phrase([string]$Expected) {
  $given = Need-Text "Type exactly: $Expected"
  if ($given -cne $Expected) { throw "Authorization phrase did not match. No operation was started." }
  return $given
}
function Invoke-Node([string]$Script,[string]$Mode) {
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Node.js 22+ is required." }
  $scriptPath=Join-Path $root $Script
  if (-not (Test-Path -LiteralPath $scriptPath)) { throw "Missing local recovery script." }
  & node $scriptPath $Mode
  if ($LASTEXITCODE -ne 0) { throw "Recovery command refused or failed. Review the sanitized error code." }
}

Write-Host "NIPE_FULL_PRODUCTION_RECOVERY_OPERATOR"
Write-Host "Only the isolated recovery database and bucket may receive restored data."
Write-Host "Never use the existing red live Restore backup action for testing."
try {
  switch ($Action) {
    "Preflight" {
      # No database, Cloudflare, internet connection or secrets are opened.
      $node = Get-Command node -ErrorAction SilentlyContinue
      $dump = Get-Command pg_dump -ErrorAction SilentlyContinue
      $restore = Get-Command pg_restore -ErrorAction SilentlyContinue
      $psql = Get-Command psql -ErrorAction SilentlyContinue
      if (-not $node) { throw "Node.js 22 or newer is required before real recovery." }
      if (-not $dump -or -not $restore -or -not $psql) {
        throw "PostgreSQL 17 client tools must be in PATH before real recovery."
      }
      $nodeVersion = (& node --version).Trim()
      $dumpVersion = (& pg_dump --version).Trim()
      $restoreVersion = (& pg_restore --version).Trim()
      $psqlVersion = (& psql --version).Trim()
      if ($nodeVersion -notmatch '^v(2[2-9]|[3-9][0-9])\.') {
        throw "Node.js v22 or newer is required."
      }
      foreach ($toolVersion in @($dumpVersion,$restoreVersion,$psqlVersion)) {
        if ($toolVersion -notmatch '\b17\.[0-9]+\b') {
          throw "PostgreSQL 17 client tools are required and must be version-compatible."
        }
      }
      if (-not (Test-Path -LiteralPath (Join-Path $root "scripts/nipe-full-pg-archive-toc.mjs"))) {
        throw "The required authenticated Nipe archive preflight is missing. Download the latest reviewed PR #155 branch."
      }
      Write-Host "NIS_REAL_RECOVERY_OPERATOR_PREFLIGHT_PASSED"
      Write-Host "Node: $nodeVersion"
      Write-Host "PostgreSQL client version: $dumpVersion"
      Write-Host "No database connection, backup operation, R2 object, or production data was touched."
      Write-Host "This preflight alone does not authorize production snapshot export or restore."
    }
    "ExportFullDatabase" {
      if (-not (Get-Command pg_dump -ErrorAction SilentlyContinue)) { throw "PostgreSQL 17 pg_dump is required in PATH." }
      $path=Need-Text "Absolute OUTSIDE-REPOSITORY .nipg output path"
      $phrase=Confirm-Phrase "NIPE-FULL-SNAPSHOT-READ-ONLY"
      Secret-Env "NIS_RECOVERY_OUTPUT_FILE" $path
      Secret-Env "NIS_PRODUCTION_SOURCE_BRANCH_ID" "br-billowing-sun-b5jctvmk"
      Secret-Env "NIS_READ_ONLY_SNAPSHOT_APPROVAL" $phrase
      Secret-Env "NIS_PRODUCTION_SOURCE_URL" (Read-Private "Production read-authorized nipe_backup_readonly DIRECT connection URL (hidden)")
      Secret-Env "NIS_FULL_PG_KEY_HEX" (Read-Private "64-character offline-kept encryption key (hidden)")
      Invoke-Node "scripts/nipe-real-production-snapshot.mjs" "export"
      Write-Host "Encrypted database snapshot created. R2 storage is NOT included."
    }
    "VerifyFullDatabaseArchive" {
      $path=Need-Text "Absolute .nipg encrypted database archive path"
      Secret-Env "NIS_RECOVERY_OUTPUT_FILE" $path
      Secret-Env "NIS_FULL_PG_KEY_HEX" (Read-Private "Original 64-character encryption key (hidden)")
      Invoke-Node "scripts/nipe-real-production-snapshot.mjs" "verify"
      Write-Host "Authentication verified only. No database was restored."
    }
    "RestoreIsolatedDatabaseOnly" {
      if (-not (Get-Command pg_restore -ErrorAction SilentlyContinue) -or
          -not (Get-Command psql -ErrorAction SilentlyContinue)) {
         throw "PostgreSQL 17 psql and pg_restore must be on PATH."
      }
      $path=Need-Text "Full .nipg encrypted database archive absolute path"
      $digest=Need-Text "Expected encrypted archive SHA-256 from verified export"
      $phrase=Confirm-Phrase "RESTORE-NIPE-FULL-PG-TO-ISOLATED-DB-ONLY"
      Secret-Env "NIS_RECOVERY_INPUT_FILE" $path
      Secret-Env "NIS_EXPECTED_ENCRYPTED_SHA256" $digest
      Secret-Env "NIS_FULL_PG_KEY_HEX" (Read-Private "Original archive encryption key (hidden)")
      Secret-Env "NIS_ISOLATED_DATABASE_URL" (Read-Private "Recovery-only role DIRECT Neon URL (hidden)")
      Secret-Env "NIS_RECOVERY_TARGET_PROJECT_ID" "calm-grass-25059501"
      Secret-Env "NIS_RECOVERY_TARGET_BRANCH_ID" "br-morning-block-b5d9nn4y"
      Secret-Env "NIS_RECOVERY_TARGET_PROTECTED" "true"
      Secret-Env "NIS_REAL_DB_RESTORE_APPROVAL" $phrase
      Secret-Env "NIS_RECOVERY_INVALIDATE_SESSIONS" "YES_ISOLATED_ONLY"
      Invoke-Node "scripts/nipe-real-isolated-db-restore.mjs" ""
      Write-Host "Isolated DB result only. Real R2 restoration and application validation remain required."
    }
    "CreatePrivateRecoveryBucket" {
      $phrase=Confirm-Phrase "CREATE-PRIVATE-NIPE-RECOVERY-BUCKET-ONLY"
      Secret-Env "NIS_R2_BUCKET_SETUP_APPROVAL" $phrase
      Secret-Env "CLOUDFLARE_ACCOUNT_ID" (Need-Text "Existing Cloudflare account ID (32 hex)")
      Secret-Env "CLOUDFLARE_API_TOKEN" (Read-Private "Scoped Cloudflare bucket-management API token (hidden)")
      Invoke-Node "scripts/nipe-cloudflare-recovery-bucket.mjs" ""
      Write-Host "Private bucket created; object-scoped R2 credentials still required."
    }
  }
}
finally {
  foreach ($name in $managed) {
    [Environment]::SetEnvironmentVariable($name,$null,"Process")
  }
}
