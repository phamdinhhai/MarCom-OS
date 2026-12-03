# Applies migrations and runs assertions in a disposable, network-isolated Supabase database.
$ErrorActionPreference = 'Stop'
$container = 'marcom-test-' + [guid]::NewGuid().ToString('N')
$image = 'public.ecr.aws/supabase/postgres@sha256:8630950b489ecc70563300180287a98c192a4a48f5ae00b4febdaeea1abe85de'
$root = Split-Path $PSScriptRoot
$encoding = [Console]::OutputEncoding
$originalOutputEncoding = $OutputEncoding
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$OutputEncoding = [Console]::OutputEncoding

try {
  $testPassword = [guid]::NewGuid().ToString('N')
  docker run --rm --pull missing --network none --name $container -e "POSTGRES_PASSWORD=$testPassword" -d $image | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Could not start the disposable Supabase database' }

  $ready = $false
  for ($attempt = 0; $attempt -lt 60; $attempt++) {
    docker exec $container pg_isready -q -h 127.0.0.1 -U postgres -d postgres
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 1
  }
  if (-not $ready) { throw 'Supabase database initialization timed out' }

  $migrations = Get-ChildItem (Join-Path $root 'supabase/migrations') -Filter '*.sql' | Sort-Object Name
  $tests = Get-ChildItem (Join-Path $root 'supabase/tests') -Filter '*.sql' | Sort-Object Name
  docker exec $container psql -qAt -U postgres -d postgres -c 'select version()'
  if ($LASTEXITCODE -ne 0) { throw 'Unable to check database version' }
  foreach ($file in (@($migrations) + @($tests))) {
    Write-Output $file.Name
    Get-Content -Raw -Encoding UTF8 $file.FullName |
      docker exec -i $container psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres
    if ($LASTEXITCODE -ne 0) { throw "SQL failed: $($file.Name)" }
  }
  python -B (Join-Path $root 'tests/job_concurrency.py') $container
  if ($LASTEXITCODE -ne 0) { throw 'Concurrent worker test failed' }
  $fixtureSql = python -B (Join-Path $root 'tests/csv_db_fixture.py')
  if ($LASTEXITCODE -ne 0) { throw 'CSV fixture parsing failed' }
  $fixtureSql | docker exec -i $container psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres
  if ($LASTEXITCODE -ne 0) { throw 'CSV and reporting fixture assertions failed' }
  Write-Output ('PASS: ' + @($migrations).Count + ' migrations, ' + (@($tests).Count + 1) + ' SQL test files plus concurrent worker test')
} finally {
  if ($null -ne (docker ps -aq --filter "name=^/$container$" | Select-Object -First 1)) {
    docker rm -f $container | Out-Null
  }
  [Console]::OutputEncoding = $encoding
  $OutputEncoding = $originalOutputEncoding
}
