# Windows auto-start

1. Install PM2: `npm install --global pm2 pm2-windows-startup`.
2. Run `pm2-startup install` in an elevated PowerShell window.
3. Run `scripts\start-server.bat` once from the project folder.
4. In Task Scheduler, create a task named `OD ADS server`, trigger **At startup**, choose **Run whether user is logged on or not**, and set the action to run `C:\Users\kasim\Downloads\OD ADS\scripts\start-server.bat`.
5. Confirm with `pm2 status` and `Invoke-WebRequest http://localhost:3000/api/health`.

To stop automatic start, remove the Task Scheduler task and run `pm2 delete od-ads`.

To prevent sleep while connected to AC power, run these commands manually after reviewing the impact:

```powershell
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
```
