@echo off
setlocal
chcp 65001 >nul

set "APP_EXE=%~dp0Zvuk-Nova-5.1.0.exe"
if not exist "%APP_EXE%" set "APP_EXE=%~dp0zvuk-glass.exe"
if not exist "%APP_EXE%" set "APP_EXE=%~dp0src-tauri\target\release\zvuk-glass.exe"
if not exist "%APP_EXE%" (
  echo Не найден EXE плеера Zvuk Nova. Распакуйте архив целиком.
  pause
  exit /b 1
)

rem /shared — явно использовать данные основной установленной версии.
if /I "%~1"=="/shared" (
  shift
  start "" /D "%~dp0" "%APP_EXE%" %*
  exit /b
)

set "APPDATA=%~dp0Data"
if not exist "%APPDATA%" md "%APPDATA%"
start "" /D "%~dp0" "%APP_EXE%" --portable %*
