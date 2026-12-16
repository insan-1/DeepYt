@echo off
setlocal

set "ZEN_EXE="
if exist "%ProgramFiles%\Zen Browser\zen.exe" set "ZEN_EXE=%ProgramFiles%\Zen Browser\zen.exe"
if not defined ZEN_EXE if exist "%ProgramFiles(x86)%\Zen Browser\zen.exe" set "ZEN_EXE=%ProgramFiles(x86)%\Zen Browser\zen.exe"
if not defined ZEN_EXE if exist "%LOCALAPPDATA%\Programs\Zen Browser\zen.exe" set "ZEN_EXE=%LOCALAPPDATA%\Programs\Zen Browser\zen.exe"
if not defined ZEN_EXE if exist "%LOCALAPPDATA%\Zen Browser\zen.exe" set "ZEN_EXE=%LOCALAPPDATA%\Zen Browser\zen.exe"

if not defined ZEN_EXE (
    for /f "delims=" %%I in ('where zen.exe 2^>nul') do (
        if not defined ZEN_EXE set "ZEN_EXE=%%I"
    )
)

if not defined ZEN_EXE (
    echo [HATA] Zen Browser ^(zen.exe^) bulunamadi.
    pause
    exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
    if exist "C:\Program Files\nodejs\npm.cmd" (
        set "PATH=C:\Program Files\nodejs;%PATH%"
    ) else (
        echo [HATA] Node.js / npm kurulu degil. Kurmak icin: winget install OpenJS.NodeJS.LTS
        pause
        exit /b 1
    )
)

cd /d "%~dp0"

if not exist "node_modules" (
    echo [BILGI] web-ext bagimliliklari yukleniyor...
    call npm install
    if errorlevel 1 exit /b 1
)

echo [BILGI] Zen Browser hot-reload ile baslatiliyor: "%ZEN_EXE%"
call npx web-ext run --firefox="%ZEN_EXE%" --ignore-files _reference _reference/** tests tests/** AGENTS.md OPTIMIZATIONS.md SECURITY_AUDIT.md ARCHITECTURE.md README.md .gitignore package.json package-lock.json test-zen.bat
endlocal
