$ErrorActionPreference = 'Stop'

$Downloads = Join-Path $env:USERPROFILE 'Downloads'
$PackageName = 'Divine-SafetyOps-verified-workflows.zip'
$ScriptPackage = if ($PSScriptRoot) { Join-Path $PSScriptRoot $PackageName } else { $null }
$DownloadsPackage = Join-Path $Downloads $PackageName
$ZipPath = if ($ScriptPackage -and (Test-Path -LiteralPath $ScriptPackage)) { $ScriptPackage } else { $DownloadsPackage }
$WorkerName = 'divine-safetyops'
$DatabaseName = 'divine-safetyops-demo'
$KvNamespaceName = 'divine-safetyops-demo-evidence'
$Stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$WorkRoot = Join-Path $env:TEMP ("DivineSafetyOps-" + $Stamp)
$ProjectRoot = Join-Path $WorkRoot 'Divine-SafetyOps'
$ConfigPath = Join-Path $ProjectRoot 'wrangler.test.jsonc'
$SecretsPath = Join-Path $ProjectRoot '.deploy-secrets.json'
$CredentialPath = Join-Path $env:USERPROFILE 'Downloads\Divine-SafetyOps-Demo-Credentials.txt'
$DemoEmail = 'demo@divinesafetyops.test'
$DemoOrganizationName = 'Midwest Precision Manufacturing'
$DemoFacilityName = 'Main Plant'
$ExpectedAppUrl = 'https://divine-safetyops.darryckwork.workers.dev'
$ValidationUserAgent = 'DivineSafetyOps-LiveValidation/1.1'

function Step([string]$Text) {
    Write-Host ''
    Write-Host ('=' * 72)
    Write-Host $Text
    Write-Host ('=' * 72)
}

function Fail([string]$Message) {
    throw $Message
}

function New-RandomSecret([int]$ByteCount = 48) {
    $bytes = New-Object byte[] $ByteCount
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return ([Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_'))
}

function Write-Utf8NoBom([string]$Path, [string]$Text) {
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Path, $Text, $utf8)
}

function Run-Wrangler([string[]]$WranglerArgs) {
    Write-Host ('> npx wrangler@latest ' + ($WranglerArgs -join ' '))
    & $script:Npx '--yes' 'wrangler@latest' @WranglerArgs
    if ($LASTEXITCODE -ne 0) { Fail ('Wrangler command failed: ' + ($WranglerArgs -join ' ')) }
}


function Test-WranglerCommand([string[]]$WranglerArgs) {
    $previousPreference = $ErrorActionPreference
    try {
        # Probe commands are allowed to return a non-zero exit code (for example,
        # a resource lookup that does not exist yet). Do not let PowerShell turn native
        # stderr into a terminating NativeCommandError before we can inspect it.
        $ErrorActionPreference = 'Continue'
        & $script:Npx '--yes' 'wrangler@latest' @WranglerArgs *> $null
        return ($LASTEXITCODE -eq 0)
    } finally {
        $ErrorActionPreference = $previousPreference
    }
}

function Put-WranglerSecret([string]$Name, [string]$Value, [string]$Config) {
    Write-Host "Configuring missing Worker secret: $Name"
    $previousPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $Value | & $script:Npx '--yes' 'wrangler@latest' 'secret' 'put' $Name '--config' $Config
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previousPreference
    }
    if ($code -ne 0) { Fail "Could not configure Worker secret: $Name" }
}

function Get-WranglerSecretNames([string]$Config) {
    $previousPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $lines = @(& $script:Npx '--yes' 'wrangler@latest' 'secret' 'list' '--config' $Config '--format' 'json' 2>&1)
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previousPreference
    }
    if ($code -ne 0) { return $null }
    $text = ($lines | ForEach-Object { [string]$_ }) -join "`n"
    $start = $text.IndexOf('[')
    $end = $text.LastIndexOf(']')
    if ($start -lt 0 -or $end -lt $start) { return @() }
    try {
        $rows = @($text.Substring($start, $end - $start + 1) | ConvertFrom-Json)
        return @($rows | ForEach-Object { [string]$_.name })
    } catch {
        Fail 'Wrangler returned an unreadable Worker secret list.'
    }
}

function Get-WranglerOutputWithRetry([string[]]$WranglerArgs, [int]$Attempts = 3) {
    for ($attempt = 1; $attempt -le $Attempts; $attempt++) {
        $previousPreference = $ErrorActionPreference
        try {
            $ErrorActionPreference = 'Continue'
            $lines = @(& $script:Npx '--yes' 'wrangler@latest' @WranglerArgs 2>&1)
            $code = $LASTEXITCODE
        } finally {
            $ErrorActionPreference = $previousPreference
        }
        if ($code -eq 0) { return (($lines | ForEach-Object { [string]$_ }) -join "`n").Trim() }
        if ($attempt -lt $Attempts) {
            Write-Host "Cloudflare API call failed; retrying ($attempt/$Attempts)..."
            Start-Sleep -Seconds (2 * $attempt)
        } else {
            $lines | ForEach-Object { Write-Host $_ }
            Fail ('Cloudflare API call failed after retries: ' + ($WranglerArgs -join ' '))
        }
    }
}

function Convert-JsonArrayFromText([string]$Text, [string]$Label) {
    if (-not $Text) { return @() }
    $start = $Text.IndexOf('[')
    $end = $Text.LastIndexOf(']')
    if ($start -lt 0 -or $end -lt $start) { Fail "$Label returned unreadable JSON." }
    try { return @($Text.Substring($start, $end - $start + 1) | ConvertFrom-Json) }
    catch { Fail "$Label returned invalid JSON: $($_.Exception.Message)" }
}

function Invoke-JsonPost([string]$Uri, $Body, $Session = $null, $Headers = $null) {
    $json = $Body | ConvertTo-Json -Depth 20 -Compress
    $params = @{
        Uri = $Uri
        Method = 'POST'
        ContentType = 'application/json'
        Body = $json
    }
    if ($Session) { $params.WebSession = $Session; $Session.UserAgent = $ValidationUserAgent }
    if ($Headers) { $params.Headers = $Headers }
    return Invoke-RestMethod @params
}

Step 'DIVINE SAFETYOPS - CUSTOMER DEMO DEPLOYMENT + LIVE VALIDATION'

if (-not (Test-Path -LiteralPath $ZipPath)) {
    Fail "Missing $ZipPath`nDownload Divine-SafetyOps-verified-workflows.zip into your Downloads folder, then run this script again."
}

$node = Get-Command node.exe -ErrorAction SilentlyContinue
$npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
$npx = Get-Command npx.cmd -ErrorAction SilentlyContinue
$script:Npx = if ($npx) { $npx.Source } else { $null }
if (-not $node -or -not $npm -or -not $script:Npx) {
    Fail 'Node.js/npm/npx are required. Install Node.js 22.13 or newer, reopen PowerShell, and rerun this script.'
}

$nodeVersionText = (& node.exe --version).Trim().TrimStart('v')
$nodeParts = $nodeVersionText.Split('.')
$nodeMajor = [int]$nodeParts[0]
$nodeMinor = if ($nodeParts.Count -gt 1) { [int]$nodeParts[1] } else { 0 }
if ($nodeMajor -lt 22 -or ($nodeMajor -eq 22 -and $nodeMinor -lt 13)) { Fail "Node.js 22.13+ is required by the full verification harness. Found $nodeVersionText." }
Write-Host "Node.js: $nodeVersionText"

New-Item -ItemType Directory -Path $WorkRoot -Force | Out-Null
Expand-Archive -LiteralPath $ZipPath -DestinationPath $WorkRoot -Force
if (-not (Test-Path -LiteralPath (Join-Path $ProjectRoot 'package.json'))) {
    Fail 'The ZIP did not contain the expected Divine-SafetyOps project.'
}
Set-Location $ProjectRoot
Write-Host "Project: $ProjectRoot"

$checkScript = Get-Content -LiteralPath (Join-Path $ProjectRoot 'scripts\check.mjs') -Raw
$releaseCheckScript = Get-Content -LiteralPath (Join-Path $ProjectRoot 'scripts\release-check.mjs') -Raw
if ($checkScript -notmatch 'fileURLToPath' -or $releaseCheckScript -notmatch 'fileURLToPath') {
    Fail 'This ZIP does not contain the Windows-portable verification fix. Use Divine-SafetyOps-workflow-first-verified.zip.'
}
Write-Host 'Windows validator path handling: PASS'

Step '[1/8] Re-running the complete local verification before deployment'
& npm.cmd install --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { Fail 'The packages could not be installed. Nothing was deployed.' }
& npm.cmd run verify:full
if ($LASTEXITCODE -ne 0) { Fail 'Local verification failed. Nothing was deployed.' }
Write-Host 'LOCAL VERIFICATION: PASS'
Write-Host 'Deployment target: Workers Free + D1 Free + Workers KV Free (no R2 subscription required).'

Step '[2/8] Authenticating Wrangler with Cloudflare'
if (-not (Test-WranglerCommand @('whoami'))) {
    Write-Host 'Wrangler is not authenticated. Complete the Cloudflare device login shown next.'
    & $script:Npx '--yes' 'wrangler@latest' 'login' '--device'
    if ($LASTEXITCODE -ne 0) { Fail 'Cloudflare login did not complete.' }
}
Run-Wrangler @('whoami')

Step '[3/8] Creating/reusing free-tier D1 and Workers KV resources'
$d1Text = Get-WranglerOutputWithRetry @('d1','list','--json')
$d1List = Convert-JsonArrayFromText $d1Text 'D1 list'
$db = $d1List | Where-Object { $_.name -eq $DatabaseName } | Select-Object -First 1
if (-not $db) {
    $oldCI = $env:CI
    $env:CI = 'true'
    try { Run-Wrangler @('d1','create',$DatabaseName,'--location','enam') } finally { $env:CI = $oldCI }
    $d1Text = Get-WranglerOutputWithRetry @('d1','list','--json')
    $d1List = Convert-JsonArrayFromText $d1Text 'D1 list'
    $db = $d1List | Where-Object { $_.name -eq $DatabaseName } | Select-Object -First 1
}
if (-not $db) { Fail 'Could not resolve the D1 database after creation.' }
$dbId = $db.uuid
if (-not $dbId) { $dbId = $db.id }
if (-not $dbId) { $dbId = $db.database_id }
if (-not $dbId) { Fail 'Could not determine the D1 database ID from Wrangler.' }
Write-Host "D1: $DatabaseName ($dbId)"

$kvText = Get-WranglerOutputWithRetry @('kv','namespace','list')
$kvList = Convert-JsonArrayFromText $kvText 'KV namespace list'
$kv = $kvList | Where-Object { $_.title -eq $KvNamespaceName -or $_.title -eq ($WorkerName + '-' + $KvNamespaceName) -or $_.title -like ('*-' + $KvNamespaceName) } | Select-Object -First 1
if (-not $kv) {
    Write-Host 'Creating the Workers KV evidence namespace (Workers Free plan resource)...'
    $oldCI = $env:CI
    $env:CI = 'true'
    try {
        & $script:Npx '--yes' 'wrangler@latest' 'kv' 'namespace' 'create' $KvNamespaceName '--jurisdiction' 'us'
        if ($LASTEXITCODE -ne 0) { Fail 'Workers KV namespace creation failed.' }
    } finally { $env:CI = $oldCI }
    $kvText = Get-WranglerOutputWithRetry @('kv','namespace','list')
    $kvList = Convert-JsonArrayFromText $kvText 'KV namespace list'
    $kv = $kvList | Where-Object { $_.title -eq $KvNamespaceName -or $_.title -eq ($WorkerName + '-' + $KvNamespaceName) -or $_.title -like ('*-' + $KvNamespaceName) } | Select-Object -First 1
}
if (-not $kv -or -not $kv.id) { Fail 'Could not resolve the Workers KV namespace after creation.' }
$kvId = [string]$kv.id
Write-Host "KV: $KvNamespaceName ($kvId)"

Step '[4/8] Building the customer-demo configuration and applying all migrations'
$config = Get-Content -LiteralPath (Join-Path $ProjectRoot 'wrangler.jsonc') -Raw | ConvertFrom-Json
$config.name = $WorkerName
$config.workers_dev = $true
$config.d1_databases[0].database_name = $DatabaseName
$config.d1_databases[0].database_id = [string]$dbId
$config.PSObject.Properties.Remove('r2_buckets')
$config | Add-Member -NotePropertyName kv_namespaces -NotePropertyValue @(@{ binding = 'EVIDENCE_KV'; id = $kvId }) -Force
$config.vars.APP_ENV = 'production'
$config.vars.NOTIFICATION_EMAIL_PROVIDER = 'RESEND'
$config.vars.NOTIFICATION_FROM_NAME = 'Divine SafetyOps'
$config.vars | Add-Member -NotePropertyName PUBLIC_APP_URL -NotePropertyValue 'https://pending.workers.dev' -Force
Write-Utf8NoBom $ConfigPath (($config | ConvertTo-Json -Depth 30) + "`n")

$oldCI = $env:CI
$env:CI = 'true'
try {
    Run-Wrangler @('d1','migrations','apply','DB','--remote','--config',$ConfigPath)
} finally {
    $env:CI = $oldCI
}

Step '[5/8] Preserving Worker secrets and deploying to workers.dev'
$requiredSecrets = @('MFA_ENCRYPTION_KEY','OIDC_STATE_KEY','PASSWORD_PEPPER')
$secretNames = Get-WranglerSecretNames $ConfigPath
$firstDeployUsesSecretsFile = ($null -eq $secretNames)

if ($firstDeployUsesSecretsFile) {
    Write-Host 'Worker does not exist yet. Creating it with stable security secrets.'
    $secrets = @{
        MFA_ENCRYPTION_KEY = New-RandomSecret 48
        OIDC_STATE_KEY = New-RandomSecret 48
        PASSWORD_PEPPER = New-RandomSecret 48
    }
    Write-Utf8NoBom $SecretsPath (($secrets | ConvertTo-Json -Compress) + "`n")
} else {
    foreach ($secretName in $requiredSecrets) {
        if ($secretNames -notcontains $secretName) {
            Put-WranglerSecret $secretName (New-RandomSecret 48) $ConfigPath
        } else {
            Write-Host "Preserving existing Worker secret: $secretName"
        }
    }
}

try {
    $deployArgs = @('--yes','wrangler@latest','deploy','--config',$ConfigPath)
    if ($firstDeployUsesSecretsFile) { $deployArgs += @('--secrets-file',$SecretsPath) }
    $deployLines = @(& $script:Npx @deployArgs 2>&1)
    $deployCode = $LASTEXITCODE
    $deployLines | ForEach-Object { Write-Host $_ }
    if ($deployCode -ne 0) { Fail 'Initial Cloudflare deployment failed.' }

    $deployText = $deployLines -join "`n"
    $matches = [regex]::Matches($deployText, 'https://[A-Za-z0-9.-]+\.workers\.dev')
    if ($matches.Count -lt 1) { Fail 'Deployment succeeded but the workers.dev URL could not be read from Wrangler output.' }
    $AppUrl = $matches[$matches.Count - 1].Value.TrimEnd('/')
    if ($AppUrl -ne $ExpectedAppUrl) { Fail "Unexpected Worker URL: $AppUrl. Expected $ExpectedAppUrl." }

    $config = Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json
    $config.vars.PUBLIC_APP_URL = $AppUrl
    Write-Utf8NoBom $ConfigPath (($config | ConvertTo-Json -Depth 30) + "`n")

    Write-Host "Redeploying with PUBLIC_APP_URL=$AppUrl while preserving existing secrets"
    $deployLines = @(& $script:Npx '--yes' 'wrangler@latest' 'deploy' '--config' $ConfigPath 2>&1)
    $deployCode = $LASTEXITCODE
    $deployLines | ForEach-Object { Write-Host $_ }
    if ($deployCode -ne 0) { Fail 'Final Cloudflare deployment failed.' }
} finally {
    if (Test-Path -LiteralPath $SecretsPath) { Remove-Item -LiteralPath $SecretsPath -Force }
}

Step '[6/8] Validating the deployed website, D1 binding, migrations, and security readiness'
$health = Invoke-RestMethod -Uri "$AppUrl/api/health" -Method GET
if (-not $health.ok -or $health.version -ne '1.0.2') { Fail 'Live /api/health did not return the expected Divine SafetyOps application version.' }

$ready = Invoke-RestMethod -Uri "$AppUrl/api/ready" -Method GET
if (-not $ready.ok) { Fail 'Live /api/ready reports a critical production-readiness failure.' }
Write-Host ('Readiness: ' + (($ready.checks | ForEach-Object { "$($_.key)=$($_.status)" }) -join ', '))

foreach ($path in @('/','/app.js','/styles.css','/manifest.webmanifest','/sw.js')) {
    $r = Invoke-WebRequest -Uri ($AppUrl + $path) -Method GET -UseBasicParsing
    if ($r.StatusCode -ne 200) { Fail "Live asset failed: $path" }
}
Write-Host 'LIVE ASSETS: PASS'

Run-Wrangler @('d1','execute','DB','--remote','--config',$ConfigPath,'--command','SELECT COUNT(*) AS applied_migrations FROM d1_migrations; PRAGMA foreign_key_check;','--json')

Step '[7/8] Creating/reusing the demo workspace and validating every live page API'
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$session.UserAgent = $ValidationUserAgent
$demoPassword = $null
$savedDemoEmail = $null

if (Test-Path -LiteralPath $CredentialPath) {
    foreach ($line in Get-Content -LiteralPath $CredentialPath) {
        if ($line -like 'EMAIL=*') { $savedDemoEmail = $line.Substring(6).Trim() }
        if ($line -like 'PASSWORD=*') { $demoPassword = $line.Substring(9) }
    }
}

$reuseWorkspace = $false
if ($savedDemoEmail -and $demoPassword) {
    $DemoEmail = $savedDemoEmail
    try {
        $login = Invoke-JsonPost "$AppUrl/api/auth/login" @{ email = $DemoEmail; password = $demoPassword } $session
        if ($login.ok) {
            $reuseWorkspace = $true
            Write-Host 'Reusing the existing demo workspace and saved credentials.'
        }
    } catch {
        Write-Warning 'The saved demo credential file is stale for the current D1 data. A fresh demo workspace will be created automatically; the existing data is not deleted.'
        $session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
        $session.UserAgent = $ValidationUserAgent
        $demoPassword = $null
    }
}

if (-not $reuseWorkspace) {
    $demoPassword = 'DemoA1-' + ([Guid]::NewGuid().ToString('N').Substring(0,22))
    if ($savedDemoEmail) {
        $DemoEmail = 'demo-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '@divinesafetyops.test'
    }
    try {
        $registration = Invoke-JsonPost "$AppUrl/api/auth/register" @{
            name = 'Jordan Blake'
            organizationName = $DemoOrganizationName
            email = $DemoEmail
            password = $demoPassword
        } $session
    } catch {
        # If the clean default demo email already exists but its credential file was lost,
        # preserve that account and create a uniquely named convention workspace instead.
        if ($DemoEmail -eq 'demo@divinesafetyops.test') {
            $DemoEmail = 'demo-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '@divinesafetyops.test'
            $session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
            $session.UserAgent = $ValidationUserAgent
            $registration = Invoke-JsonPost "$AppUrl/api/auth/register" @{
                name = 'Jordan Blake'
                organizationName = $DemoOrganizationName
                email = $DemoEmail
                password = $demoPassword
            } $session
        } else {
            throw
        }
    }
    if (-not $registration.ok -or -not $registration.organizationId) { Fail 'Demo workspace registration failed.' }
    $credentialText = @(
        "URL=$AppUrl"
        "WORKSPACE=$DemoOrganizationName"
        "EMAIL=$DemoEmail"
        "PASSWORD=$demoPassword"
    ) -join "`r`n"
    Write-Utf8NoBom $CredentialPath ($credentialText + "`r`n")
    Write-Host "Created a fresh demo workspace and saved credentials to $CredentialPath"
}

$me = Invoke-RestMethod -Uri "$AppUrl/api/auth/me" -Method GET -WebSession $session
if (-not $me.authenticated -or @($me.memberships).Count -lt 1) { Fail 'Demo authentication/session validation failed.' }
$orgId = [string]$me.memberships[0].organizationId
$orgSlug = [string]$me.memberships[0].organizationSlug
$orgHeaders = @{ 'x-organization-id' = $orgId }

# Ensure a realistic primary manufacturing facility exists.
$facilitiesResponse = Invoke-RestMethod -Uri "$AppUrl/api/facilities" -Method GET -WebSession $session -Headers $orgHeaders
$facility = @($facilitiesResponse.facilities | Where-Object { $_.name -eq $DemoFacilityName }) | Select-Object -First 1
if (-not $facility) {
    $createdFacility = Invoke-JsonPost "$AppUrl/api/facilities" @{
        name = $DemoFacilityName
        code = 'PLANT-01'
        city = 'Blue Springs'
        state = 'MO'
        country = 'US'
    } $session $orgHeaders
    $facility = $createdFacility.facility
}
if (-not $facility.id) { Fail 'Could not resolve the demo facility.' }
$facilityId = [string]$facility.id

function Ensure-DemoMember([string]$EmailLocalPart, [string]$Name, [string]$Role) {
    $membersResponse = Invoke-RestMethod -Uri "$AppUrl/api/members" -Method GET -WebSession $session -Headers $orgHeaders
    $found = @($membersResponse.members | Where-Object { $_.name -eq $Name }) | Select-Object -First 1
    if ($found) {
        if ($found.role -ne $Role -or $found.facilityScope -ne 'LIMITED' -or -not (@($found.facilityIds) -contains $facilityId)) {
            $memberPatch = @{
                role = $Role
                status = 'ACTIVE'
                facilityScope = 'LIMITED'
                facilityIds = @($facilityId)
            } | ConvertTo-Json -Depth 10 -Compress
            Invoke-RestMethod -Uri "$AppUrl/api/members/$($found.id)" -Method PATCH -ContentType 'application/json' -Body $memberPatch -WebSession $session -Headers $orgHeaders | Out-Null
            $membersResponse = Invoke-RestMethod -Uri "$AppUrl/api/members" -Method GET -WebSession $session -Headers $orgHeaders
            $found = @($membersResponse.members | Where-Object { $_.name -eq $Name }) | Select-Object -First 1
        }
        return $found
    }

    # User emails are globally unique in the application. Derive a workspace-specific
    # address so automatic recovery can create a fresh demo workspace even if an older
    # demo workspace already contains Amanda, Marcus, or Elena.
    $memberSuffix = $orgId.Replace('-','')
    if ($memberSuffix.Length -gt 8) { $memberSuffix = $memberSuffix.Substring(0,8) }
    $Email = "$EmailLocalPart+$memberSuffix@divinesafetyops.test"
    $invite = Invoke-JsonPost "$AppUrl/api/invitations" @{
        email = $Email
        firstName = $Name.Split(' ')[0]
        lastName = $Name.Split(' ')[-1]
        role = $Role
        facilityScope = 'LIMITED'
        facilityIds = @($facilityId)
    } $session $orgHeaders
    $match = [regex]::Match([string]$invite.inviteUrl, '[?&]invite=([^&]+)')
    if (-not $match.Success) { Fail "Could not extract invitation token for $Email" }
    $inviteToken = [Uri]::UnescapeDataString($match.Groups[1].Value)
    $memberPassword = 'TeamA1-' + ([Guid]::NewGuid().ToString('N').Substring(0,22))
    $acceptSession = New-Object Microsoft.PowerShell.Commands.WebRequestSession
    $acceptSession.UserAgent = $ValidationUserAgent
    $accepted = Invoke-JsonPost "$AppUrl/api/invitations/accept" @{
        token = $inviteToken
        name = $Name
        password = $memberPassword
    } $acceptSession
    if (-not $accepted.ok) { Fail "Invitation acceptance failed for $Name" }
    $membersResponse = Invoke-RestMethod -Uri "$AppUrl/api/members" -Method GET -WebSession $session -Headers $orgHeaders
    $found = @($membersResponse.members | Where-Object { $_.name -eq $Name }) | Select-Object -First 1
    if (-not $found) { Fail "Could not resolve seeded member $Name" }
    return $found
}

# A small, believable manufacturing team gives the demo useful role context.
$safetyManager = Ensure-DemoMember 'amanda.ruiz' 'Amanda Ruiz' 'SAFETY_MANAGER'
$supervisor = Ensure-DemoMember 'marcus.lee' 'Marcus Lee' 'SUPERVISOR'
$employee = Ensure-DemoMember 'elena.torres' 'Elena Torres' 'EMPLOYEE'
Write-Host 'DEMO TEAM: Jordan Blake (owner), Amanda Ruiz (safety manager), Marcus Lee (supervisor), Elena Torres (employee)'

# Seed a report and immediately move it into the real triage -> corrective-action workflow.
$reportsResponse = Invoke-RestMethod -Uri "$AppUrl/api/reports" -Method GET -WebSession $session -Headers $orgHeaders
$demoReport = @($reportsResponse.reports | Where-Object { $_.description -eq 'Material staged at the end of an assembly aisle is narrowing the marked pedestrian path.' }) | Select-Object -First 1
if (-not $demoReport) {
    $createdReport = Invoke-JsonPost "$AppUrl/api/reports" @{
        facilityId = $facilityId
        reportType = 'UNSAFE_CONDITION'
        description = 'Material staged at the end of an assembly aisle is narrowing the marked pedestrian path.'
        locationText = 'Assembly area - south aisle'
        equipmentText = 'Pallet staging area'
        immediateDanger = $false
        injuryOccurred = $false
        suggestedFix = 'Move staged material inside the designated storage zone and verify the pedestrian path is fully clear.'
    } $session $orgHeaders
    $demoReport = $createdReport.report
}
if (-not $demoReport.id) { Fail 'Could not resolve the seeded demo safety report.' }
$demoReportId = [string]$demoReport.id
if ($demoReport.status -in @('RECEIVED','UNDER_REVIEW')) {
    $riskPatch = @{
        status = 'ACTION_ASSIGNED'
        severity = 3
        likelihood = 3
        exposure = 3
        assignedToUserId = [string]$supervisor.userId
    } | ConvertTo-Json -Depth 10 -Compress
    Invoke-RestMethod -Uri "$AppUrl/api/reports/$demoReportId" -Method PATCH -ContentType 'application/json' -Body $riskPatch -WebSession $session -Headers $orgHeaders | Out-Null
}

# Ensure the linked corrective action has a practical target date and clear ownership.
$correctiveResponse = Invoke-RestMethod -Uri "$AppUrl/api/corrective-actions" -Method GET -WebSession $session -Headers $orgHeaders
$demoCorrective = @($correctiveResponse.correctiveActions | Where-Object { $_.reportId -eq $demoReportId }) | Select-Object -First 1
if (-not $demoCorrective) { Fail 'Report triage did not create its linked corrective action.' }
$correctivePatch = @{
    assignedToUserId = [string]$supervisor.userId
    targetDate = (Get-Date).AddDays(5).ToString('yyyy-MM-dd')
    controlType = 'ADMINISTRATIVE'
    interimControls = 'Keep material inside the marked staging zone and maintain the full pedestrian aisle width.'
} | ConvertTo-Json -Depth 10 -Compress
Invoke-RestMethod -Uri "$AppUrl/api/corrective-actions/$($demoCorrective.id)" -Method PATCH -ContentType 'application/json' -Body $correctivePatch -WebSession $session -Headers $orgHeaders | Out-Null

# Schedule a due-soon production walkthrough for the supervisor.
$inspectionData = Invoke-RestMethod -Uri "$AppUrl/api/inspections" -Method GET -WebSession $session -Headers $orgHeaders
$demoTemplate = @($inspectionData.templates | Where-Object { $_.name -eq 'Daily Production Area Walkthrough' }) | Select-Object -First 1
if (-not $demoTemplate) {
    $createdTemplate = Invoke-JsonPost "$AppUrl/api/inspections/templates" @{
        name = 'Daily Production Area Walkthrough'
        description = 'Short frontline walkthrough for aisles, guarding, housekeeping, and emergency access.'
        category = 'FACILITY'
        facilityId = $facilityId
        requiresVerification = $true
        sections = @(
            @{ title = 'Production area'; instructions = 'Walk the area and record any condition that needs follow-up.'; items = @(
                @{ prompt = 'Marked aisles and pedestrian paths are clear.'; defaultPriority = 'HIGH' },
                @{ prompt = 'Machine guards and protective devices are in place.'; defaultPriority = 'CRITICAL' },
                @{ prompt = 'Emergency exits and access to emergency equipment are unobstructed.'; defaultPriority = 'HIGH' },
                @{ prompt = 'Floors and work areas are orderly and free of slip or trip hazards.'; defaultPriority = 'MEDIUM' }
            ) }
        )
    } $session $orgHeaders
    $demoTemplate = $createdTemplate.template
    $inspectionData = Invoke-RestMethod -Uri "$AppUrl/api/inspections" -Method GET -WebSession $session -Headers $orgHeaders
}
if ($demoTemplate.id) {
    $existingRun = @($inspectionData.runs | Where-Object { $_.templateId -eq $demoTemplate.id -and $_.status -notin @('VERIFIED','CANCELLED') }) | Select-Object -First 1
    if (-not $existingRun) {
        Invoke-JsonPost "$AppUrl/api/inspections/schedules" @{
            templateId = $demoTemplate.id
            facilityId = $facilityId
            assignedToUserId = [string]$supervisor.userId
            recurrenceType = 'ONE_TIME'
            recurrenceInterval = 1
            nextDueDate = (Get-Date).AddDays(1).ToString('yyyy-MM-dd')
        } $session $orgHeaders | Out-Null
    }
}

# Make the employee training profile and assignment look like normal plant operations.
$trainingData = Invoke-RestMethod -Uri "$AppUrl/api/training" -Method GET -WebSession $session -Headers $orgHeaders
$profilePatch = @{
    primaryFacilityId = $facilityId
    jobTitle = 'Machine Operator'
    department = 'Production'
    equipmentTags = @('press')
    hazardTags = @('machine guarding','hazard communication')
    notes = 'Production operator assigned to the main plant.'
} | ConvertTo-Json -Depth 10 -Compress
Invoke-RestMethod -Uri "$AppUrl/api/training/profiles/$($employee.userId)" -Method PATCH -ContentType 'application/json' -Body $profilePatch -WebSession $session -Headers $orgHeaders | Out-Null
$starterCourse = @($trainingData.courses | Where-Object { $_.title -match 'Hazard|Communication' }) | Select-Object -First 1
if (-not $starterCourse) { $starterCourse = @($trainingData.courses) | Select-Object -First 1 }

# A demo training assignment must be backed by the actual training material, not only course metadata.
if ($starterCourse -and -not [bool]$starterCourse.documented) {
    $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
    if (-not $curl) { Fail 'curl.exe is required to seed documented training material.' }
    $cookies = $session.Cookies.GetCookies([Uri]$AppUrl)
    $trainingSessionCookie = @($cookies | Where-Object { $_.Name -eq 'sp_session' }) | Select-Object -First 1
    if (-not $trainingSessionCookie -or -not $trainingSessionCookie.Value) { Fail 'Could not read the authenticated session cookie while seeding training documentation.' }
    $trainingGuidePath = Join-Path $WorkRoot 'main-plant-hazard-communication-training-guide.txt'
    $trainingGuideLines = @(
        'Main Plant Hazard Communication Training Guide',
        '',
        'Purpose: Prepare employees to recognize chemical hazards and use the Main Plant hazard communication program.',
        'Employees must know where the written HazCom program and current Safety Data Sheets are available.',
        'Training covers container labels, signal words, pictograms, hazard statements, precautionary statements, and SDS sections.',
        'Employees review the chemical hazards present in their assigned work area, required PPE, safe handling and storage, and spill/exposure response.',
        'Employees must report damaged labels, missing SDS information, spills, releases, or unexpected exposure conditions immediately.',
        'Supervisors confirm site-specific chemical hazards and emergency procedures before employee completion is verified.',
        '',
        'Recordkeeping: completion evidence and employee acknowledgment are retained with the assignment in Divine SafetyOps.'
    )
    [System.IO.File]::WriteAllLines($trainingGuidePath, $trainingGuideLines)
    $trainingUploadBodyPath = Join-Path $WorkRoot 'training-material-upload-response.json'
    $trainingCookieArg = "sp_session=$($trainingSessionCookie.Value)"
    $trainingHeaderArg = "x-organization-id: $orgId"
    $trainingUploadUrl = "$AppUrl/api/training/courses/$($starterCourse.id)/materials"
    $trainingUploadStatus = (& curl.exe -sS -A $ValidationUserAgent -o $trainingUploadBodyPath -w '%{http_code}' -X POST -b $trainingCookieArg -H $trainingHeaderArg -F 'title=Main Plant Hazard Communication Training Guide' -F 'materialType=TRAINING_DOCUMENT' -F 'versionLabel=2026' -F 'required=true' -F "file=@$trainingGuidePath;filename=Main-Plant-HazCom-Training-Guide.txt;type=text/plain" $trainingUploadUrl | Out-String).Trim()
    $trainingCurlExit = $LASTEXITCODE
    $trainingUploadText = if (Test-Path -LiteralPath $trainingUploadBodyPath) { Get-Content -LiteralPath $trainingUploadBodyPath -Raw } else { '' }
    if ($trainingCurlExit -ne 0) { Fail "Training-document upload failed at curl transport level. Exit code: $trainingCurlExit" }
    if ($trainingUploadStatus -notmatch '^2\d\d$') { Fail "Training-document upload failed with HTTP ${trainingUploadStatus}: $trainingUploadText" }
    $trainingData = Invoke-RestMethod -Uri "$AppUrl/api/training" -Method GET -WebSession $session -Headers $orgHeaders
    $starterCourse = @($trainingData.courses | Where-Object { $_.id -eq $starterCourse.id }) | Select-Object -First 1
    if (-not $starterCourse -or -not [bool]$starterCourse.documented) { Fail 'Demo training material uploaded but the course is still not marked documented.' }
}
$employeeAssignment = @($trainingData.assignments | Where-Object { $_.employeeUserId -eq [string]$employee.userId -and $_.courseId -eq [string]$starterCourse.id -and $_.status -notin @('VERIFIED','WAIVED','EXPIRED') }) | Select-Object -First 1
if (-not $employeeAssignment -and $starterCourse -and $starterCourse.id) {
    Invoke-JsonPost "$AppUrl/api/training/assignments" @{
        employeeUserId = [string]$employee.userId
        courseId = [string]$starterCourse.id
        facilityId = $facilityId
        dueDate = (Get-Date).AddDays(7).ToString('yyyy-MM-dd')
    } $session $orgHeaders | Out-Null
}

# Confirm one real compliance obligation so the compliance hub is not just an applicability questionnaire.
$profileBody = @{
    naicsCode = '332710'
    employeeCount = 48
    attributes = @{
        hasPortableExtinguishers = $true
        hasLockoutTagout = $true
        hasRequiredRespiratorUse = $false
        hasPoweredIndustrialTrucks = $true
    }
    notes = 'Precision manufacturing with powered industrial trucks and equipment requiring energy-control procedures.'
} | ConvertTo-Json -Depth 10 -Compress
Invoke-RestMethod -Uri "$AppUrl/api/compliance/profiles/$facilityId" -Method PATCH -ContentType 'application/json' -Body $profileBody -WebSession $session -Headers $orgHeaders | Out-Null
$complianceData = Invoke-RestMethod -Uri "$AppUrl/api/compliance" -Method GET -WebSession $session -Headers $orgHeaders
$lotoRequirement = @($complianceData.requirements | Where-Object { $_.starterKey -eq 'osha-1910-147-c6i' }) | Select-Object -First 1
if ($lotoRequirement) {
    $lotoApplicability = @($complianceData.applicability | Where-Object { $_.requirementId -eq $lotoRequirement.id -and $_.facilityId -eq $facilityId }) | Select-Object -First 1
    if ($lotoApplicability -and $lotoApplicability.status -ne 'APPLICABLE') {
        $applicabilityBody = @{
            status = 'APPLICABLE'
            rationale = 'Maintenance and production employees service equipment with hazardous energy sources.'
            startDate = (Get-Date).ToString('yyyy-MM-dd')
            assignedToUserId = [string]$safetyManager.userId
        } | ConvertTo-Json -Depth 10 -Compress
        Invoke-RestMethod -Uri "$AppUrl/api/compliance/applicability/$($lotoApplicability.id)" -Method PATCH -ContentType 'application/json' -Body $applicabilityBody -WebSession $session -Headers $orgHeaders | Out-Null
    }
}

# Add a few recognizable plant assets with realistic due dates.
$assetData = Invoke-RestMethod -Uri "$AppUrl/api/assets" -Method GET -WebSession $session -Headers $orgHeaders
$assetSeeds = @(
    @{ assetTag='FL-014'; assetType='FORKLIFT'; name='Shipping Forklift 14'; locationText='Shipping bay 2'; requiresAuthorization=$true; inspectionIntervalDays=30; maintenanceIntervalDays=90; nextInspectionDate=(Get-Date).AddDays(3).ToString('yyyy-MM-dd'); nextMaintenanceDate=(Get-Date).AddDays(28).ToString('yyyy-MM-dd'); safetyNotes='Complete the documented pre-use check before operation.' },
    @{ assetTag='PR-204'; assetType='MACHINE'; name='Hydraulic Press 204'; locationText='Press line 2'; requiresAuthorization=$true; inspectionIntervalDays=30; maintenanceIntervalDays=90; nextInspectionDate=(Get-Date).AddDays(6).ToString('yyyy-MM-dd'); nextMaintenanceDate=(Get-Date).AddDays(35).ToString('yyyy-MM-dd'); safetyNotes='Verify guarding and energy-isolation points before servicing.' },
    @{ assetTag='FE-032'; assetType='FIRE_EXTINGUISHER'; name='Extinguisher 32'; locationText='Assembly south aisle'; requiresAuthorization=$false; inspectionIntervalDays=30; maintenanceIntervalDays=365; nextInspectionDate=(Get-Date).AddDays(10).ToString('yyyy-MM-dd'); nextMaintenanceDate=(Get-Date).AddDays(120).ToString('yyyy-MM-dd'); safetyNotes='Keep access unobstructed and inspection tag current.' }
)
foreach ($seed in $assetSeeds) {
    $existingAsset = @($assetData.assets | Where-Object { $_.assetTag -eq $seed.assetTag }) | Select-Object -First 1
    if (-not $existingAsset) {
        Invoke-JsonPost "$AppUrl/api/assets" @{
            facilityId = $facilityId
            assetTag = $seed.assetTag
            assetType = $seed.assetType
            name = $seed.name
            locationText = $seed.locationText
            status = 'ACTIVE'
            requiresAuthorization = $seed.requiresAuthorization
            inspectionIntervalDays = $seed.inspectionIntervalDays
            maintenanceIntervalDays = $seed.maintenanceIntervalDays
            nextInspectionDate = $seed.nextInspectionDate
            nextMaintenanceDate = $seed.nextMaintenanceDate
            safetyNotes = $seed.safetyNotes
        } $session $orgHeaders | Out-Null
    }
}

# One recent near miss gives the incident workflow useful context without making the demo look unsafe.
$incidentData = Invoke-RestMethod -Uri "$AppUrl/api/incidents" -Method GET -WebSession $session -Headers $orgHeaders
$demoIncident = @($incidentData.incidents | Where-Object { $_.title -eq 'Pallet shifted near pedestrian aisle' }) | Select-Object -First 1
if (-not $demoIncident) {
    $occurred = (Get-Date).AddDays(-2).ToUniversalTime().ToString('o')
    Invoke-JsonPost "$AppUrl/api/incidents" @{
        facilityId = $facilityId
        incidentType = 'NEAR_MISS'
        title = 'Pallet shifted near pedestrian aisle'
        description = 'A staged pallet shifted while being moved and stopped short of the marked pedestrian aisle. No injury occurred.'
        locationText = 'Assembly area - south aisle'
        occurredAt = $occurred
        employerLearnedAt = $occurred
        privacyCase = $false
        assignedToUserId = [string]$safetyManager.userId
    } $session $orgHeaders | Out-Null
}

# Generate any newly-applicable recurring work before validating the seeded workspace.
Invoke-JsonPost "$AppUrl/api/compliance/generate" @{} $session $orgHeaders | Out-Null
Invoke-JsonPost "$AppUrl/api/inspections/generate" @{} $session $orgHeaders | Out-Null

# Prove the seeded workspace is actually useful and connected, rather than merely attempting inserts.
$seedMembers = (Invoke-RestMethod -Uri "$AppUrl/api/members" -Method GET -WebSession $session -Headers $orgHeaders).members
$seedReports = (Invoke-RestMethod -Uri "$AppUrl/api/reports" -Method GET -WebSession $session -Headers $orgHeaders).reports
$seedCorrective = (Invoke-RestMethod -Uri "$AppUrl/api/corrective-actions" -Method GET -WebSession $session -Headers $orgHeaders).correctiveActions
$seedInspections = Invoke-RestMethod -Uri "$AppUrl/api/inspections" -Method GET -WebSession $session -Headers $orgHeaders
$seedTraining = Invoke-RestMethod -Uri "$AppUrl/api/training" -Method GET -WebSession $session -Headers $orgHeaders
$seedCompliance = Invoke-RestMethod -Uri "$AppUrl/api/compliance" -Method GET -WebSession $session -Headers $orgHeaders
$seedAssets = (Invoke-RestMethod -Uri "$AppUrl/api/assets" -Method GET -WebSession $session -Headers $orgHeaders).assets
$seedIncidents = (Invoke-RestMethod -Uri "$AppUrl/api/incidents" -Method GET -WebSession $session -Headers $orgHeaders).incidents

if (@($seedMembers).Count -lt 4) { Fail 'Demo seed validation failed: expected at least four visible team members.' }
if (-not (@($seedMembers | Where-Object { $_.name -eq 'Amanda Ruiz' -and $_.role -eq 'SAFETY_MANAGER' }).Count)) { Fail 'Demo seed validation failed: safety manager missing or incorrectly assigned.' }
if (-not (@($seedMembers | Where-Object { $_.name -eq 'Marcus Lee' -and $_.role -eq 'SUPERVISOR' }).Count)) { Fail 'Demo seed validation failed: supervisor missing or incorrectly assigned.' }
if (-not (@($seedMembers | Where-Object { $_.name -eq 'Elena Torres' -and $_.role -eq 'EMPLOYEE' }).Count)) { Fail 'Demo seed validation failed: employee missing or incorrectly assigned.' }
if (-not (@($seedReports | Where-Object { $_.id -eq $demoReportId }).Count)) { Fail 'Demo seed validation failed: safety report missing.' }
if (-not (@($seedCorrective | Where-Object { $_.reportId -eq $demoReportId }).Count)) { Fail 'Demo seed validation failed: report is not connected to a corrective action.' }
if (-not (@($seedInspections.runs | Where-Object { $_.templateId -eq $demoTemplate.id }).Count)) { Fail 'Demo seed validation failed: due inspection run missing.' }
$seedEmployeeAssignment = @($seedTraining.assignments | Where-Object { $_.employeeUserId -eq [string]$employee.userId }) | Select-Object -First 1
if (-not $seedEmployeeAssignment) { Fail 'Demo seed validation failed: employee training assignment missing.' }
$seedDocumentedCourse = @($seedTraining.courses | Where-Object { $_.id -eq $seedEmployeeAssignment.courseId }) | Select-Object -First 1
if (-not $seedDocumentedCourse -or -not [bool]$seedDocumentedCourse.documented -or [int]$seedDocumentedCourse.materialCount -lt 1) { Fail 'Demo seed validation failed: assigned training is missing actual training documentation.' }
if (-not (@($seedCompliance.instances | Where-Object { $_.assignedToUserId -eq [string]$safetyManager.userId }).Count)) { Fail 'Demo seed validation failed: assigned compliance work item missing.' }
if (@($seedAssets | Where-Object { $_.assetTag -in @('FL-014','PR-204','FE-032') }).Count -lt 3) { Fail 'Demo seed validation failed: expected three recognizable plant assets.' }
if (-not (@($seedIncidents | Where-Object { $_.title -eq 'Pallet shifted near pedestrian aisle' }).Count)) { Fail 'Demo seed validation failed: near-miss incident missing.' }
Write-Host 'DEMO SEED VALIDATION: PASS (facility, 4-person team, linked hazard/corrective workflow, due inspection, documented employee training, compliance work, 3 assets, near miss)'

$pageApis = @(
    '/api/auth/me','/api/dashboard','/api/reports','/api/facilities','/api/organization','/api/task-assignees',
    '/api/corrective-actions','/api/compliance','/api/training','/api/documents','/api/inspections','/api/incidents',
    '/api/assets','/api/chemicals','/api/jsas','/api/permits','/api/emergency','/api/contractors','/api/environmental',
    '/api/assistant/conversations','/api/analytics?days=365','/api/integrations','/api/security','/api/security/operations',
    '/api/notifications','/api/pilot','/api/pilot/operations','/api/pilot/acceptance','/api/pilot/deployment','/api/pilot/onboarding',
    '/api/security/me','/api/tasks','/api/members','/api/people','/api/employee-sync','/api/audit','/api/offline/status'
)
foreach ($path in $pageApis) {
    try {
        $response = Invoke-WebRequest -Uri ($AppUrl + $path) -Method GET -WebSession $session -Headers $orgHeaders -UseBasicParsing
        if ($response.StatusCode -ne 200) { Fail "Live page API failed: $path (HTTP $($response.StatusCode))" }
    } catch {
        Fail "Live page API failed: $path. $($_.Exception.Message)"
    }
}
Write-Host "LIVE CUSTOMER PAGE APIS: PASS ($($pageApis.Count)/$($pageApis.Count))"

# Re-prove password login after the workspace is established.
Invoke-JsonPost "$AppUrl/api/auth/logout" @{} $session | Out-Null
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$session.UserAgent = $ValidationUserAgent
$login = Invoke-JsonPost "$AppUrl/api/auth/login" @{ email = $DemoEmail; password = $demoPassword } $session
if (-not $login.ok) { Fail 'Live demo password login failed.' }
$me = Invoke-RestMethod -Uri "$AppUrl/api/auth/me" -Method GET -WebSession $session
if (-not $me.authenticated) { Fail 'Live post-login session validation failed.' }
Write-Host "LIVE REGISTER/LOGIN + D1 WRITE: PASS ($DemoEmail)"

$automation = Invoke-JsonPost "$AppUrl/api/notifications/run" @{} $session $orgHeaders
if (-not $automation.result -or $automation.result.status -ne 'SUCCEEDED') { Fail 'Live automation execution failed.' }
Invoke-JsonPost "$AppUrl/api/compliance/generate" @{} $session $orgHeaders | Out-Null
Invoke-JsonPost "$AppUrl/api/inspections/generate" @{} $session $orgHeaders | Out-Null
Write-Host 'LIVE AUTOMATION PATHS: PASS'

# Prove the real authenticated evidence upload/download path without adding throwaway QA records.
$reportDetail = Invoke-RestMethod -Uri "$AppUrl/api/reports/$demoReportId" -Method GET -WebSession $session -Headers $orgHeaders
$existingAttachment = @($reportDetail.attachments) | Select-Object -First 1
if ($existingAttachment) {
    $attachmentId = [string]$existingAttachment.id
    Write-Host 'Reusing the existing demo evidence attachment for download validation.'
} else {
    $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
    if (-not $curl) { Fail 'curl.exe is required for the live multipart evidence validation on Windows.' }
    $cookies = $session.Cookies.GetCookies([Uri]$AppUrl)
    $sessionCookie = @($cookies | Where-Object { $_.Name -eq 'sp_session' }) | Select-Object -First 1
    if (-not $sessionCookie -or -not $sessionCookie.Value) { Fail 'Could not read the authenticated session cookie for multipart evidence validation.' }
    $pngBytes = [Convert]::FromBase64String('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n1cAAAAASUVORK5CYII=')
    $pngPath = Join-Path $WorkRoot 'evidence-verification.png'
    $uploadBodyPath = Join-Path $WorkRoot 'evidence-upload-response.json'
    [System.IO.File]::WriteAllBytes($pngPath, $pngBytes)
    $uploadUrl = "$AppUrl/api/reports/$demoReportId/attachments"
    $cookieArg = "sp_session=$($sessionCookie.Value)"
    $headerArg = "x-organization-id: $orgId"
    $uploadStatus = (& curl.exe -sS -A $ValidationUserAgent -o $uploadBodyPath -w '%{http_code}' -X POST -b $cookieArg -H $headerArg -F "file=@$pngPath;filename=evidence-photo.png;type=image/png" $uploadUrl | Out-String).Trim()
    $curlExit = $LASTEXITCODE
    if ($curlExit -ne 0) { Fail "Worker-to-KV upload request failed at curl transport level. Exit code: $curlExit" }
    $uploadText = if (Test-Path -LiteralPath $uploadBodyPath) { Get-Content -LiteralPath $uploadBodyPath -Raw } else { '' }
    if ($uploadStatus -notmatch '^2\d\d$') { Fail "Worker-to-KV upload failed with HTTP ${uploadStatus}: $uploadText" }
    try { $upload = $uploadText | ConvertFrom-Json } catch { Fail "Worker-to-KV upload returned invalid JSON: $uploadText" }
    $attachmentId = [string]$upload.attachment.id
    if (-not $attachmentId) { Fail 'KV upload succeeded but no attachment ID was returned.' }
}
$download = Invoke-WebRequest -Uri "$AppUrl/api/report-attachments/$attachmentId" -Method GET -WebSession $session -Headers $orgHeaders -UseBasicParsing
if ($download.StatusCode -ne 200) { Fail 'Worker-to-KV download failed.' }
Write-Host 'LIVE EVIDENCE UPLOAD/DOWNLOAD: PASS'

Step '[8/8] Browser-render, workflow-shell check, customer-copy check, and final result'

# Prove the deployed JavaScript is the workflow-first customer shell before browser rendering.
$liveAppJsResponse = Invoke-WebRequest -Uri "$AppUrl/app.js" -UseBasicParsing -Headers @{ 'User-Agent' = $ValidationUserAgent }
if ($liveAppJsResponse.StatusCode -ne 200 -or -not $liveAppJsResponse.Content) { Fail 'Could not retrieve the deployed application JavaScript for workflow validation.' }
$liveAppJs = [string]$liveAppJsResponse.Content
foreach ($requiredText in @(
    "id: 'dashboard', label: 'Home', tier: 'core'",
    "id: 'safety-work', label: 'Safety Work', tier: 'core'",
    "id: 'people-training', label: 'People & Training', tier: 'core'",
    "id: 'programs', label: 'Programs', tier: 'core'",
    "id: 'settings', label: 'Settings', tier: 'footer'",
    "history.pushState({ page }",
    "window.addEventListener('popstate'",
    "const implementationPages = new Set(['pilot','pilot-operations','acceptance','pilot-deployment','customer-onboarding']);",
    "const internalAdminPages = new Set(['organization','notifications','integrations','security','audit']);",
    "assistant-bot-icon",
    "safety-hardhat",
    "Training documentation required",
    "enhanceRecordActionForms()"
)) {
    if ($liveAppJs.IndexOf($requiredText, [System.StringComparison]::Ordinal) -lt 0) { Fail "The deployed customer shell is missing required workflow/history behavior: $requiredText" }
}
foreach ($forbiddenText in @("tier: 'more'", "tier: 'admin'", "items.push({ id: 'assistant'", '<summary>More <span', '<summary>Admin & setup', '<label>Organization identifier')) {
    if ($liveAppJs.IndexOf($forbiddenText, [System.StringComparison]::Ordinal) -ge 0) { Fail "The deployed customer shell still exposes removed navigation: $forbiddenText" }
}
Write-Host 'LIVE WORKFLOW SHELL + HISTORY CONTRACT: PASS'
$browserCandidates = @( @(
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } )

if ($browserCandidates.Count -gt 0) {
    $browser = $browserCandidates[0]
    $browserProfile = Join-Path $WorkRoot 'browser-profile'
    New-Item -ItemType Directory -Path $browserProfile -Force | Out-Null

    function Invoke-BrowserValidation([string[]]$Arguments, [string]$OutputPath, [string]$ErrorPath) {
        if (Test-Path -LiteralPath $OutputPath) { Remove-Item -LiteralPath $OutputPath -Force }
        if (Test-Path -LiteralPath $ErrorPath) { Remove-Item -LiteralPath $ErrorPath -Force }
        $process = Start-Process -FilePath $browser -ArgumentList $Arguments -NoNewWindow -Wait -PassThru -RedirectStandardOutput $OutputPath -RedirectStandardError $ErrorPath
        return [int]$process.ExitCode
    }

    $domPath = Join-Path $WorkRoot 'browser-dom.html'
    $domErrPath = Join-Path $WorkRoot 'browser-dom-stderr.txt'
    $domCode = Invoke-BrowserValidation @('--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',("--user-data-dir=$browserProfile"),'--dump-dom',$AppUrl) $domPath $domErrPath
    $dom = if (Test-Path -LiteralPath $domPath) { Get-Content -LiteralPath $domPath -Raw } else { '' }
    if ($domCode -ne 0 -or $dom -notmatch 'Divine SafetyOps') {
        $diag = if (Test-Path -LiteralPath $domErrPath) { (Get-Content -LiteralPath $domErrPath -Raw).Trim() } else { '' }
        Fail "The deployed Divine SafetyOps sign-in page did not render successfully in the installed Chromium browser. Exit code: $domCode. $diag"
    }
    foreach ($badText in @('Safety Platform 1.0','Production regulatory controls','formal manufacturer acceptance gate','● Online')) {
        if ($dom -match [regex]::Escape($badText)) { Fail "Customer-facing browser output still contains legacy/internal copy: $badText" }
    }

    $desktopShot = Join-Path $WorkRoot 'browser-desktop-1440x900.png'
    $mobileShot = Join-Path $WorkRoot 'browser-mobile-390x844.png'
    $desktopOut = Join-Path $WorkRoot 'browser-desktop-stdout.txt'
    $desktopErr = Join-Path $WorkRoot 'browser-desktop-stderr.txt'
    $mobileOut = Join-Path $WorkRoot 'browser-mobile-stdout.txt'
    $mobileErr = Join-Path $WorkRoot 'browser-mobile-stderr.txt'

    $desktopCode = Invoke-BrowserValidation @('--headless=new','--disable-gpu','--hide-scrollbars','--no-first-run','--no-default-browser-check',("--user-data-dir=$browserProfile"),'--window-size=1440,900',("--screenshot=$desktopShot"),$AppUrl) $desktopOut $desktopErr
    if ($desktopCode -ne 0 -or -not (Test-Path -LiteralPath $desktopShot) -or (Get-Item -LiteralPath $desktopShot).Length -lt 1000) { Fail "Desktop-width browser rendering validation failed. Exit code: $desktopCode" }

    $mobileCode = Invoke-BrowserValidation @('--headless=new','--disable-gpu','--hide-scrollbars','--no-first-run','--no-default-browser-check',("--user-data-dir=$browserProfile"),'--window-size=390,844',("--screenshot=$mobileShot"),$AppUrl) $mobileOut $mobileErr
    if ($mobileCode -ne 0 -or -not (Test-Path -LiteralPath $mobileShot) -or (Get-Item -LiteralPath $mobileShot).Length -lt 1000) { Fail "Mobile-width browser rendering validation failed. Exit code: $mobileCode" }

    Write-Host "LIVE BROWSER + CUSTOMER COPY: PASS ($browser; desktop 1440x900 + mobile 390x844)"
} else {
    Fail 'Live browser rendering could not be verified because neither Microsoft Edge nor Google Chrome was found.'
}

Write-Host ''
Write-Host ('=' * 72)
Write-Host 'DIVINE SAFETYOPS CUSTOMER DEMO VALIDATION: PASS'
Write-Host ('=' * 72)
Write-Host "URL: $AppUrl"
Write-Host "Workspace: $DemoOrganizationName"
Write-Host "Demo login: $DemoEmail"
Write-Host "Demo password: $demoPassword"
Write-Host "Credentials file: $CredentialPath"
Write-Host "Working copy: $ProjectRoot"
Write-Host ''
Write-Host 'DEMO STORAGE: Workers KV. The convention/demo environment does not require R2 activation.'
Write-Host 'External providers (email delivery, enterprise SSO/directory, Teams, Slack, CMMS, OSHA ITA, SMS/push) require their real accounts/credentials before those external connections can be represented as live-accepted.'
Start-Process $AppUrl
