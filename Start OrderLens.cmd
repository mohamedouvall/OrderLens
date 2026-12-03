@echo off
setlocal
title OrderLens
pushd "%~dp0" || goto :failed
where node.exe >nul 2>&1 || goto :need_node
where npm.cmd >nul 2>&1 || goto :need_node

if exist ".venv\Scripts\python.exe" goto :dependencies
echo Creating the OrderLens Python environment...
where python.exe >nul 2>&1 && python -m venv ".venv"
if exist ".venv\Scripts\python.exe" goto :dependencies
where py.exe >nul 2>&1 && py -3 -m venv ".venv"
if not exist ".venv\Scripts\python.exe" goto :need_python

:dependencies
".venv\Scripts\python.exe" -m pip --disable-pip-version-check install -q -r "backend\requirements.txt" || goto :failed
if exist "frontend\node_modules\vite\bin\vite.js" goto :launch
echo Installing frontend packages...
call npm.cmd --prefix frontend ci --no-audit --no-fund || goto :failed

:launch
".venv\Scripts\python.exe" "scripts\start_local.py"
if errorlevel 1 goto :failed
popd
exit /b 0

:need_node
echo Install Node.js 20 or newer with npm, then run this file again.
goto :failed
:need_python
echo Install Python 3.10 or newer, then run this file again.
:failed
echo OrderLens could not start. See the message above.
pause
exit /b 1
