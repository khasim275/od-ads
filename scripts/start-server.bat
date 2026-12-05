@echo off
cd /d "C:\Users\kasim\Downloads\OD ADS"
if not exist logs mkdir logs
pm2 start ecosystem.config.js
pm2 save
