<#
.SYNOPSIS
    Publica o filemanager no Clevo, em ~/docker/filemanager (contentor "filemanager").

.DESCRIPTION
    1. Confirma que a versão é a mesma em package.json, package-lock.json, index.js e public/sw.js
       (CACHE_NAME), porque o service worker só se atualiza nas apps instaladas quando ela muda.
    2. Confirma que a partilha SMB dos ficheiros (/mnt/filemanager-uploads) está montada no Clevo.
    3. Faz backup do que está instalado em ~/docker/filemanager-bak-AAAAMMDD-v<versão> (guarda os 3 mais recentes).
    4. Copia index.js, package*.json, Dockerfile, public/ e deploy/docker-compose.yml (SSH "clevo").
    5. docker compose up -d --build no Clevo, e espera que a aplicação responda com a versão nova.
    Os ficheiros enviados vivem na partilha SMB e não são tocados.

.EXAMPLE
    pwsh deploy/deploy.ps1
#>
param([switch]$SkipBackup)

$ErrorActionPreference = 'Stop'
$root    = Resolve-Path (Join-Path $PSScriptRoot '..')
$here    = $PSScriptRoot
$remote  = '~/docker/filemanager'
$url     = 'http://192.168.1.10:5031/'
$staging = Join-Path ([IO.Path]::GetTempPath()) "filemanager-$([guid]::NewGuid().ToString('N'))"

function Run([string]$what, [scriptblock]$cmd) {
    Write-Host "== $what"
    & $cmd
    if ($LASTEXITCODE -ne 0) { throw "$what falhou." }
}

try {
    # 1. Versão coerente
    $version = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
    $lock    = (Get-Content (Join-Path $root 'package-lock.json') -Raw | ConvertFrom-Json -AsHashtable).version
    $index   = Select-String -Path (Join-Path $root 'index.js') -Pattern 'version: ([\d.]+)' | Select-Object -First 1
    $sw      = Select-String -Path (Join-Path $root 'public\sw.js') -Pattern "filemanager-static-v([\d.]+)" | Select-Object -First 1
    $found   = @{ 'package-lock.json' = $lock; 'index.js' = $index.Matches[0].Groups[1].Value; 'public/sw.js' = $sw.Matches[0].Groups[1].Value }
    foreach ($f in $found.Keys) {
        if ($found[$f] -ne $version) { throw "Versão diferente em ${f}: $($found[$f]) (package.json tem $version)." }
    }
    Write-Host "== Versão $version"
    $dirty = git -C $root status --porcelain
    if ($dirty) { Write-Warning "Há alterações por fazer commit; vão ser publicadas na mesma." }

    # 2. Partilha SMB
    Run "Verificar a partilha SMB no Clevo" {
        ssh clevo "ls /mnt/filemanager-uploads >/dev/null 2>&1 && mountpoint -q /mnt/filemanager-uploads || { echo 'A partilha /mnt/filemanager-uploads não está montada (o PC está ligado?)'; exit 1; }"
    }

    # 3. Backup do que está instalado
    if (-not $SkipBackup) {
        Run "Backup da versão instalada" {
            # sem \r: a checkout no Windows pode ter CRLF e o bash do Clevo não os aceita
            ssh clevo ((@"
set -e
cd ~/docker
if [ -f filemanager/package.json ]; then
  v=`$(grep -m1 '"version"' filemanager/package.json | sed 's/[^0-9.]//g' | tr -d .)
  dest=filemanager-bak-`$(date +%Y%m%d)-v`$v
  if [ ! -e "`$dest" ]; then cp -a filemanager "`$dest" && touch "`$dest"; echo "   backup em ~/docker/`$dest"; else echo "   backup ~/docker/`$dest já existe"; fi
  ls -1dt filemanager-bak-* 2>/dev/null | tail -n +4 | xargs -r rm -rf
fi
"@) -replace "`r", "")
        }
    }

    # 4. Copiar
    New-Item -ItemType Directory -Path $staging | Out-Null
    Run "Empacotar a aplicação" {
        # relative archive name: Git's GNU tar would read "C:" in a full path as a host name
        Push-Location $staging
        try { tar -czf app.tgz -C $root index.js package.json package-lock.json Dockerfile public }
        finally { Pop-Location }
    }
    Run "Copiar para o Clevo" {
        scp -q (Join-Path $staging 'app.tgz') "clevo:$remote/app.tgz"
        scp -q (Join-Path $here 'docker-compose.yml') "clevo:$remote/docker-compose.yml"
        ssh clevo "cd $remote && rm -rf public && tar -xzf app.tgz && rm app.tgz"
    }

    # 5. Construir e arrancar
    Run "Construir e arrancar o contentor" { ssh clevo "cd $remote && docker compose up -d --build" }

    Write-Host "== À espera da aplicação"
    $ok = $false
    for ($i = 0; $i -lt 30 -and -not $ok; $i++) {
        Start-Sleep -Seconds 2
        $code = ssh clevo "curl -s -o /dev/null -w '%{http_code}' $url"
        $log  = ssh clevo "docker logs filemanager 2>&1 | grep -m1 'version:'"
        $ok = ($code -eq '200') -and ($log -match [regex]::Escape("version: $version"))
    }
    if (-not $ok) { ssh clevo "docker logs --tail 40 filemanager"; throw "A aplicação não respondeu com a versão $version em $url." }
    Write-Host "Feito: versão $version a responder em $url (https://filemanager.netclockwork.ddns.net)"
}
finally {
    Remove-Item $staging -Recurse -Force -ErrorAction SilentlyContinue
}
