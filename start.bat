@echo off
chcp 65001 >nul
cd /d "%~dp0"
py start.py
if errorlevel 1 python start.py
pause
