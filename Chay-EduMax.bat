@echo off
chcp 65001 >nul
title EduMax
cd /d "%~dp0"
where node >nul 2>nul || (echo Chua cai Node.js. Hay tai ban LTS tai https://nodejs.org roi chay lai. & pause & exit /b 1)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)" || (echo Can Node.js tu 22.13 tro len. Hay tai ban LTS moi tai https://nodejs.org & pause & exit /b 1)
start "" /min cmd /c "timeout /t 3 >nul & start http://localhost:3000"
node --disable-warning=ExperimentalWarning server/index.mjs
pause
