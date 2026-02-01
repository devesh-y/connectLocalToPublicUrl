# TCP Tunnel: Public Server, Client, Local Server

User HTTP requests hit the public server, are forwarded through a persistent TCP tunnel to the client, which proxies to the local server; responses flow back the same way.

## Quick start

```bash
npm install
npm run build
npm run run-all
```

Then open http://localhost:4040 — you should see the local server’s static JSON response.

## Run components separately

```bash
npm run build

# Terminal 1: local server (port 3000)
npm run local-server

# Terminal 2: public server (HTTP 4040, tunnel TCP 4041)
npm run public-server

# Terminal 3: client (connects to tunnel, proxies to local server)
npm run client
```

## Configuration (environment variables)

| Variable | Default | Description |
|----------|---------|-------------|
| `LOCAL_SERVER_PORT` | 3000 | Local server port |
| `LOCAL_SERVER_URL` | http://localhost:3000 | URL the client uses to reach the local server |
| `PUBLIC_HTTP_PORT` | 4040 | Public HTTP port (user-facing) |
| `PUBLIC_TUNNEL_PORT` | 4041 | Tunnel TCP port (client connects here) |
| `TUNNEL_HOST` | localhost | Public server host for client |
| `TUNNEL_PORT` | 4041 | Public server tunnel port for client |
