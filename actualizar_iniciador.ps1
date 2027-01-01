$ErrorActionPreference = 'Stop'

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Write-Host 'ADVERTENCIA: Git no esta instalado. Saltando actualizacion.'
    exit 1
}

git fetch origin Flashcards
if ($LASTEXITCODE -ne 0) {
    Write-Host 'ADVERTENCIA: No se pudo consultar GitHub. Se conserva la version actual.'
    exit 1
}

$behind = git rev-list --count HEAD..origin/Flashcards
if ($LASTEXITCODE -ne 0 -or $behind -notmatch '^\d+$') {
    Write-Host 'ADVERTENCIA: No se pudo comparar la version actual con GitHub.'
    exit 1
}
if ($behind -eq '0') {
    Write-Host '[OK] No hay actualizaciones pendientes para este commit.'
    exit 0
}

Write-Host "Hay $behind commit(s) disponibles en origin/Flashcards."
Write-Host 'Elige A para actualizar o C para conservar este commit en este inicio.'
$answer = Read-Host 'Actualizar o conservar [A/C]'
if ($answer -notmatch '^[aA]$') {
    Write-Host 'Se conserva el commit actual; no se modificaron los cambios locales.'
    exit 0
}

$branch = git symbolic-ref --quiet --short HEAD
$branchResult = $LASTEXITCODE
if ($branchResult -ne 0 -and $branchResult -ne 1) {
    Write-Host 'ADVERTENCIA: No se pudo identificar la rama actual.'
    exit 1
}
if ($branchResult -eq 0 -and $branch -ne 'Flashcards') {
    Write-Host "ADVERTENCIA: La rama actual es $branch, no Flashcards. No se actualizara."
    exit 1
}

git merge-base --is-ancestor HEAD origin/Flashcards
if ($LASTEXITCODE -ne 0) {
    Write-Host 'ADVERTENCIA: El historial local no permite una actualizacion fast-forward. No se modifico.'
    exit 1
}

$conflicts = @(git diff --name-only --diff-filter=U)
if ($LASTEXITCODE -ne 0 -or $conflicts.Count -gt 0) {
    Write-Host 'ADVERTENCIA: No se pueden aislar cambios con conflictos sin resolver.'
    exit 1
}

$changes = @(git status --porcelain --untracked-files=all)
if ($LASTEXITCODE -ne 0) {
    Write-Host 'ADVERTENCIA: No se pudo comprobar el estado de los archivos.'
    exit 1
}
if ($changes.Count -gt 0) {
    $stashMessage = 'Examinator antes de actualizar ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')
    git stash push --include-untracked -m $stashMessage
    if ($LASTEXITCODE -ne 0) {
        Write-Host 'ADVERTENCIA: No se pudieron aislar todos los cambios. No se actualizara.'
        exit 1
    }
    Write-Host 'Cambios guardados en Git stash. Usa git stash list para encontrarlos.'
    $remaining = @(git status --porcelain --untracked-files=all)
    if ($LASTEXITCODE -ne 0 -or $remaining.Count -gt 0) {
        Write-Host 'ADVERTENCIA: Aun hay cambios locales o no se pudo comprobar el estado. No se actualizara.'
        exit 1
    }
}

git merge --ff-only --no-overwrite-ignore origin/Flashcards
if ($LASTEXITCODE -ne 0) {
    Write-Host 'ADVERTENCIA: No se pudo actualizar. Los cambios aislados permanecen en Git stash.'
    exit 1
}
Write-Host '[OK] Actualizacion completada.'
