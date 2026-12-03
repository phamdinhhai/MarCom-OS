# Applies migrations and runs assertions in a disposable, network-isolated Supabase database.
param([switch]$VerifyRestore)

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
  if ($VerifyRestore) {
    # Keep the synthetic rows only in this disposable database to test a populated restore.
    $fixtureSql = $fixtureSql -replace '^rollback;$', 'commit;'
  }
  $fixtureSql | docker exec -i $container psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres
  if ($LASTEXITCODE -ne 0) { throw 'CSV and reporting fixture assertions failed' }
  Write-Output ('PASS: ' + @($migrations).Count + ' migrations, ' + (@($tests).Count + 1) + ' SQL test files plus concurrent worker test')
  if ($VerifyRestore) {
    $archive = '/tmp/marcom-fixture.dump'
    docker exec $container pg_dump -U supabase_admin -d postgres --format=custom --schema=public --schema=marcom_private --schema=auth --file=$archive
    if ($LASTEXITCODE -ne 0) { throw 'Disposable backup failed' }
    docker exec $container createdb -U supabase_admin -T template0 marcom_restored
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the disposable restore target' }
    docker exec $container pg_restore -U supabase_admin --clean --if-exists --exit-on-error --dbname=marcom_restored $archive
    if ($LASTEXITCODE -ne 0) { throw 'Disposable restore failed' }
    Get-Content -Raw -Encoding UTF8 (Join-Path $root 'tests/restored_reporting.sql') |
      docker exec -i $container psql -X -q -v ON_ERROR_STOP=1 -U postgres -d marcom_restored
    if ($LASTEXITCODE -ne 0) { throw 'Restored reporting assertions failed' }
    Write-Output 'PASS: restored synthetic CSV reporting and tenant isolation'
  }
} finally {
  if ($null -ne (docker ps -aq --filter "name=^/$container$" | Select-Object -First 1)) {
    docker rm -f $container | Out-Null
  }
  [Console]::OutputEncoding = $encoding
  $OutputEncoding = $originalOutputEncoding
}
