<#
  Registra las tareas programadas de Windows para el sync Fastrax.
  Correr UNA VEZ como administrador en PowerShell:
    PS> cd C:\NEURA\neura-erp-sistemas-propio-main\dropshipping-worker\windows
    PS> Set-ExecutionPolicy -Scope Process RemoteSigned -Force
    PS> .\install-scheduled-tasks.ps1

  Para desinstalarlas:
    PS> .\install-scheduled-tasks.ps1 -Uninstall
#>
[CmdletBinding()]
param(
  [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
$HERE = Split-Path -Parent $MyInvocation.MyCommand.Path

$taskFolder = '\NeuraFastrax'

$tasks = @(
  @{
    Name = 'Fastrax Stock y Precio'
    Script = Join-Path $HERE 'run-stock.cmd'
    # cada 30 min, todos los días, empezando a las 00:00
    Trigger = New-ScheduledTaskTrigger -Once -At (Get-Date -Hour 0 -Minute 0 -Second 0) `
              -RepetitionInterval (New-TimeSpan -Minutes 30) `
              -RepetitionDuration ([TimeSpan]::FromDays(3650))
  }
  @{
    Name = 'Fastrax Catalogo y Fotos de Categorias'
    Script = Join-Path $HERE 'run-catalogo.cmd'
    Trigger = New-ScheduledTaskTrigger -Daily -At '03:00'
  }
  @{
    Name = 'Fastrax Imagenes de Productos'
    Script = Join-Path $HERE 'run-imagenes.cmd'
    Trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At '04:00'
  }
)

if ($Uninstall) {
  foreach ($t in $tasks) {
    $full = "$taskFolder\$($t.Name)"
    try {
      Unregister-ScheduledTask -TaskPath "$taskFolder\" -TaskName $t.Name -Confirm:$false -ErrorAction Stop
      Write-Host "[x] Desinstalada: $($t.Name)"
    } catch {
      Write-Host "   (no estaba: $($t.Name))"
    }
  }
  exit 0
}

$user = "$env:USERDOMAIN\$env:USERNAME"

foreach ($t in $tasks) {
  if (-not (Test-Path $t.Script)) {
    throw "No se encuentra el script: $($t.Script)"
  }
  $action = New-ScheduledTaskAction -Execute $t.Script
  $settings = New-ScheduledTaskSettingsSet `
      -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
      -StartWhenAvailable `
      -MultipleInstances IgnoreNew `
      -ExecutionTimeLimit ([TimeSpan]::FromHours(2))
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited

  # Si ya existe, la borramos
  try { Unregister-ScheduledTask -TaskPath "$taskFolder\" -TaskName $t.Name -Confirm:$false -ErrorAction Stop } catch {}

  Register-ScheduledTask -TaskName $t.Name -TaskPath $taskFolder `
      -Action $action -Trigger $t.Trigger -Settings $settings -Principal $principal `
      -Description "Sync Fastrax DropShipping → Neura ERP ($($t.Script))" | Out-Null
  Write-Host "[OK] Instalada: $($t.Name)"
}

Write-Host ""
Write-Host "Tareas registradas en: $taskFolder"
Write-Host "Ver en taskschd.msc -> Biblioteca del Programador de tareas -> NeuraFastrax"
Write-Host "Logs en: $HERE\logs"
