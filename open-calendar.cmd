@echo off
cd /d "%~dp0"
python -B calendar_server.py --open
if errorlevel 1 pause

