@echo off
set PORT=4178
cd /d "%~dp0"
node run-server.js > server4178.out.log 2> server4178.err.log
