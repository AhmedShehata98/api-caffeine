# Rehearses the whole collaboration upgrade on the LOCAL Supabase stack:
#   old schema + sample data -> before counts -> migrations -> after counts (fails on mismatch).
# Requires Docker and `supabase start`. Never points at a remote project.
# Usage (from the repo root):  powershell -File supabase/verification/rehearse_upgrade.ps1
$ErrorActionPreference = 'Stop'
$db = (docker ps --format '{{.Names}}' | Where-Object { $_ -like 'supabase_db_*' } | Select-Object -First 1)
if (-not $db) { throw 'Local Supabase database container not found. Run `supabase start`.' }

function Invoke-Sql([string]$file, [string[]]$vars = @()) {
    Get-Content -Raw $file | docker exec -i $db psql -U postgres -v ON_ERROR_STOP=1 @vars
    if ($LASTEXITCODE -ne 0) { throw "psql failed for $file" }
}

Write-Host '== 1. Reset to the pre-collaboration schema (no seed)'
supabase db reset --no-seed --version 20261129000000
if ($LASTEXITCODE -ne 0) { throw 'reset failed' }

Write-Host '== 2. Load sample data (old schema)'
Invoke-Sql 'supabase/verification/sample_pre_collaboration.sql' @('-q')

Write-Host '== 3. Counts BEFORE'
Invoke-Sql 'supabase/verification/collaboration_counts.sql' @('-v', 'stage=before')

Write-Host '== 4. Apply the collaboration migrations'
supabase migration up
if ($LASTEXITCODE -ne 0) { throw 'migration up failed' }

Write-Host '== 5. Counts AFTER (fails on any mismatch)'
Invoke-Sql 'supabase/verification/collaboration_counts.sql' @('-v', 'stage=after')

Write-Host '== Rehearsal passed. Restore the normal dev database with: supabase db reset'
