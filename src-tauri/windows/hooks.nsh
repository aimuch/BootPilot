!macro NSIS_HOOK_POSTINSTALL
  nsExec::ExecToLog `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -Command "$$dir = '$INSTDIR'.TrimEnd('\'); $$cur = [Environment]::GetEnvironmentVariable('Path', 'User'); $$parts = @(); if ($$cur) { $$parts = $$cur.Split(';') | Where-Object { $$_ -and $$_.Trim() -ne '' } }; if (-not ($$parts | Where-Object { $$_.TrimEnd('\') -ieq $$dir })) { [Environment]::SetEnvironmentVariable('Path', (($$parts + $$dir) -join ';'), 'User') }"`
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  nsExec::ExecToLog `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -Command "$$dir = '$INSTDIR'.TrimEnd('\'); $$cur = [Environment]::GetEnvironmentVariable('Path', 'User'); if ($$cur) { $$parts = $$cur.Split(';') | Where-Object { $$_ -and $$_.Trim() -ne '' -and $$_.TrimEnd('\') -ine $$dir }; [Environment]::SetEnvironmentVariable('Path', ($$parts -join ';'), 'User') }"`
!macroend
