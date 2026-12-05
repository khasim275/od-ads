# Free online access from the Windows PC

Install `cloudflared`, then authenticate and create a tunnel to the local server:

```powershell
cloudflared tunnel login
cloudflared tunnel --url http://localhost:3000
```

The temporary HTTPS URL is public while the process runs. For a permanent hostname, create a named tunnel and route a domain you control to `http://localhost:3000`. The PC must stay powered on, connected, and running the server. Render remains the more reliable public deployment for OD ADS.
