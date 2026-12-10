#Requires -Version 5.1
<#
Nipe isolated recovery preflight on a trusted Windows computer.
By default, only read-only QA catalogue queries run.
Two direct QA connection URLs are entered through hidden input, never printed.
The -ApplySchemaOnly switch requires an exact named-database confirmation.
No backup decryption, student-data import or production access is supported.
#>
param([switch]$ApplySchemaOnly)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$Project = 'damp-bird-25634962'
$Branch = 'br-withered-mode-bezu6i5q'
$Source = 'edusentia_qa_000001'
$Target = 'edusentia_nipe_disaster_recovery_20261207'
$HostName = 'ep-wandering-feather-bect5esb.c-9.us-east-2.aws.neon.tech'
$EntryPoint = Join-Path $PSScriptRoot 'nipe-qa-synthetic-schema-bootstrap.mjs'
$SecretVariables = @(
  'NIPE_QA_SYNTHETIC_SOURCE_URL', 'NIPE_QA_RECOVERY_URL',
  'NIPE_QA_SCHEMA_CONFIRM', 'NIPE_QA_SYNTHETIC_SOURCE_CONFIRM',
  'NIPE_QA_TARGET_PROJECT', 'NIPE_QA_TARGET_BRANCH',
  'NIPE_QA_TARGET_PROTECTED_ATTESTATION'
)

function Read-PrivateConnection([string]$Label) {
  Write-Host ''
  Write-Host $Label
  Write-Host 'Paste the direct Neon QA URL. Input is hidden.'
  $secure = Read-Host -AsSecureString
  $handle = [IntPtr]::Zero
  try {
    $handle = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    $value = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($handle)
    if ([string]::IsNullOrWhiteSpace($value)) {
      throw 'Missing QA connection URL.'
    }
    return $value
  }
  finally {
    if ($handle -ne [IntPtr]::Zero) {
      [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($handle)
    }
    $secure.Dispose()
  }
}

try {
  if (-not (Test-Path -LiteralPath $EntryPoint -PathType Leaf)) {
    throw 'The QA bootstrap script is not present in this scripts folder.'
  }
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw 'Node.js 22 or later is required.'
  }
  $nodeMajor = [int]((& node --version).TrimStart('v').Split('.')[0])
  if ($nodeMajor -lt 22) {
    throw 'Node.js 22 or later is required.'
  }
  if (-not (Get-Command psql -ErrorAction SilentlyContinue)) {
    throw 'PostgreSQL psql command-line client is required.'
  }
  if ($ApplySchemaOnly) {
    if (-not (Get-Command pg_dump -ErrorAction SilentlyContinue)) {
      throw 'PostgreSQL 17 or later pg_dump command-line client is required.'
    }
    $versionLine = & pg_dump --version
    if ($versionLine -notmatch '(\d+)\.') {
      throw 'Cannot verify pg_dump version.'
    }
    if ([int]$Matches[1] -lt 17) {
      throw 'pg_dump must be version 17 or later.'
    }
    Write-Host 'WARNING: This mode writes SCHEMA ONLY into the isolated QA database.'
    Write-Host "Project $Project; branch $Branch; database $Target."
    Write-Host 'Verify branch protection in Neon immediately before proceeding.'
    $targetConfirmation = Read-Host 'Type the exact destination database name'
    if ($targetConfirmation -cne $Target) {
      throw 'QA destination confirmation did not match; no write began.'
    }
    $actionConfirmation = Read-Host 'Type APPLY-SCHEMA-ONLY-TO-NIPE-QA to authorize'
    if ($actionConfirmation -cne 'APPLY-SCHEMA-ONLY-TO-NIPE-QA') {
      throw 'Schema-only authorization missing.'
    }
  }

  Write-Host 'Nipe QA recovery preflight'
  Write-Host "Project: $Project. Branch: $Branch."
  Write-Host "Expected host: $HostName. Use DIRECT connection, pooling OFF."
  $env:NIPE_QA_SYNTHETIC_SOURCE_URL = Read-PrivateConnection "QA SOURCE database: $Source"
  $env:NIPE_QA_RECOVERY_URL = Read-PrivateConnection "QA DESTINATION database: $Target"

  if ($ApplySchemaOnly) {
    $env:NIPE_QA_SCHEMA_CONFIRM = 'APPLY-SCHEMA-ONLY-TO-NIPE-QA'
    $env:NIPE_QA_SYNTHETIC_SOURCE_CONFIRM = 'USE-REVIEWED-QA-SYNTHETIC-SCHEMA'
    $env:NIPE_QA_TARGET_PROJECT = $Project
    $env:NIPE_QA_TARGET_BRANCH = $Branch
    $env:NIPE_QA_TARGET_PROTECTED_ATTESTATION = 'PROTECTED-QA-BRANCH-VERIFIED'
    & node $EntryPoint --apply-qa-synthetic-schema-only
  }
  else {
    & node $EntryPoint --preflight
  }

  if ($LASTEXITCODE -ne 0) {
    throw "QA operation refused with exit code $LASTEXITCODE."
  }
}
finally {
  foreach ($name in $SecretVariables) {
    Remove-Item -LiteralPath "Env:\$name" -ErrorAction SilentlyContinue
  }
}
