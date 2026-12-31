# Run with PowerShell 7 on a clean Windows host. Never execute downloaded assets.
[CmdletBinding()]
param([switch]$SelfTest)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (!$IsWindows) { throw 'Authenticode validation requires Windows.' }

function Confirm-EdusentiaPublisher {
    param([string]$File, [string]$FileHash, [string]$CertificateHash)
    if ($FileHash -cnotmatch '^[0-9a-f]{64}$' -or $CertificateHash -cnotmatch '^[0-9a-f]{64}$') {
        throw 'Invalid release pin.'
    }
    if ((Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash -ne $FileHash) {
        throw 'File hash mismatch.'
    }
    $signature = Get-AuthenticodeSignature -LiteralPath $File
    if ($signature.Status -ne 'Valid' -or $signature.SignatureType -ne 'Authenticode' -or !$signature.SignerCertificate) {
        throw 'Missing or untrusted embedded publisher signature.'
    }
    if (!$signature.TimeStamperCertificate) { throw 'Missing trusted timestamp.' }
    if ($signature.SignerCertificate.GetCertHashString('SHA256') -ne $CertificateHash) {
        throw 'Unexpected publisher certificate.'
    }
}

if ($SelfTest) {
    $tmp = New-TemporaryFile
    try {
        Set-Content -LiteralPath $tmp.FullName -Value 'inert verification fixture'
        $pin = (Get-FileHash $tmp.FullName).Hash.ToLowerInvariant()
        foreach ($ext in 'exe','msi') {
            $file = $tmp.FullName + '.' + $ext
            Copy-Item -LiteralPath $tmp.FullName -Destination $file
            try {
                Confirm-EdusentiaPublisher $file $pin ('0' * 64)
                throw 'Unsigned file accepted.'
            } catch {
                if ($_.Exception.Message -ne 'Missing or untrusted embedded publisher signature.') { throw }
                Write-Host "Rejected unsigned .$ext"
            } finally { Remove-Item -LiteralPath $file }
        }
    } finally { Remove-Item -LiteralPath $tmp.FullName }
    # The signed runner executable is a fixture only. Its certificate is never used for a release.
    $pwsh = Join-Path $PSHOME 'pwsh.exe'
    $hash = (Get-FileHash $pwsh).Hash.ToLowerInvariant()
    $signer = (Get-AuthenticodeSignature $pwsh).SignerCertificate.GetCertHashString('SHA256').ToLowerInvariant()
    Confirm-EdusentiaPublisher $pwsh $hash $signer
    try {
        Confirm-EdusentiaPublisher $pwsh $hash ('0' * 64)
        throw 'Wrong publisher accepted.'
    } catch {
        if ($_.Exception.Message -ne 'Unexpected publisher certificate.') { throw }
    }
    Write-Host 'Verified signed fixture and rejected a different publisher pin.'
    return
}

$pins = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'windows-releases.json') | ConvertFrom-Json -NoEnumerate
if ($pins -isnot [array]) { throw 'Expected release array.' }
if (!$pins.Count) { Write-Host 'No new Windows releases authorized.'; return }
$assets = @{
    'Edusentia-Enterprise-Neon-Setup-x64.exe' = 'sha256'
    'Edusentia-Enterprise-Neon-Windows-x64.msi' = 'msi_sha256'
}
foreach ($pin in $pins) {
    if ($pin.version -cnotmatch '^[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}$') { throw 'Unexpected version.' }
    $dir = [System.IO.Directory]::CreateTempSubdirectory('neon-verify-')
    try {
        foreach ($name in $assets.Keys) {
            gh release download "native-v$($pin.version)" --repo 'owusuduahephraim1/Edusentia-Enterprise-Neon-Edition' --dir $dir.FullName --pattern $name
            if ($LASTEXITCODE) { throw 'Release download failed.' }
            $field = $assets[$name]
            Confirm-EdusentiaPublisher (Join-Path $dir.FullName $name) $pin.$field $pin.publisher_sha256
            Write-Host "Verified publisher for $name $($pin.version)"
        }
    } finally { Remove-Item -LiteralPath $dir.FullName -Recurse -Force }
}
