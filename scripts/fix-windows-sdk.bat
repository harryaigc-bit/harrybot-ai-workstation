@echo off
echo ======================================================================
echo Fix Windows SDK Registration for VS2022 BuildTools
echo This script must be run as Administrator
echo ======================================================================
echo.

:: Check for admin rights
net session >nul 2>&1
if %errorLevel% neq 0 (
    echo ERROR: This script must be run as Administrator!
    echo Right-click and select "Run as administrator"
    pause
    exit /b 1
)

echo Installing Windows 10 SDK component for VS2022 BuildTools...
echo.

"C:\Program Files (x86)\Microsoft Visual Studio\Installer\vs_installer.exe" ^
  modify ^
  --installPath "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools" ^
  --add Microsoft.VisualStudio.Component.Windows10SDK.22621 ^
  --passive ^
  --wait

if %errorLevel% equ 0 (
    echo.
    echo SUCCESS: Windows SDK component installed successfully!
    echo Now run: pnpm rebuild better-sqlite3
) else (
    echo.
    echo ERROR: Failed to install Windows SDK component.
    echo Try running the VS Installer manually and select:
    echo   "Desktop development with C++" workload
    echo   OR
    echo   "Windows 10 SDK (10.0.22621.0)" individual component
)

echo.
pause