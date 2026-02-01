---
name: TCP Tunnel Public Server Client
overview: "Implement a three-part system: a public server that accepts user HTTP and forwards via a persistent TCP tunnel to a client; the client proxies requests to a local HTTP server that serves static data; responses flow back through the tunnel to the user."
todos: []
isProject: false
---

# TCP Tunnel: Public Server, Client, and Local Server

## Architecture

```mermaid
sequenceDiagram
    participant User
    participant PublicServer
    participant Tunnel as TCP_Tunnel
    participant Client
    participant LocalServer

    Client->>PublicServer: Persistent TCP connection
    User->>PublicServer: HTTP GET
    PublicServer->>Tunnel: Forward request (length + payload)
    Tunnel->>Client: Request payload
    Client->>LocalServer: HTTP GET (proxy)
    LocalServer->>Client: Static data response
    Client->>Tunnel: Response (length + payload)
    Tunnel->>PublicServer: Response payload
    PublicServer->>User: HTTP response
```



- **Public Server**: Listens on two ports — one for **user HTTP** (e.g. 4040) and one for **tunnel TCP** (e.g. 4041). When a user hits the HTTP port, it sends the request over the existing tunnel and waits for the response, then replies to the user.
- **Client**: Opens a **single persistent TCP connection** to the public server’s tunnel port. When it receives a request over this connection, it performs an HTTP GET to the local server, then sends the response back over the same connection.
- **Local Server**: Simple HTTP server with a GET endpoint that returns static data (e.g. JSON or HTML).

## Tunnel protocol (over the single TCP connection)

To support multiple in-flight requests later, use a simple **length-prefixed, request‑ID‑based** framing:

- **Message format**: `[4 bytes: length (big-endian uint32)][1 byte: type][4 bytes: requestId][N bytes: payload]`
  - **Type**: `0x01` = request (server → client), `0x02` = response (client → server).
  - **RequestId**: correlates response with request.
  - **Payload**: raw HTTP request bytes (server→client) or raw HTTP response bytes (client→server).

Alternatively, for a **single request at a time** (simpler first version): omit requestId and enforce one request/response pair at a time.

## Suggested tech stack

- **Node.js + TypeScript** for all three apps (shared types, good async support).
- **No framework** for the local server (plain `http`); optional minimal router if you add more routes later.

## Repository layout

```
ngrok/
├── package.json
├── tsconfig.json
├── src/
│   ├── public-server/
│   │   └── index.ts        # HTTP server (user-facing) + TCP server (tunnel)
│   ├── client/
│   │   └── index.ts        # TCP client + HTTP client to local server
│   ├── local-server/
│   │   └── index.ts        # GET API serving static data
│   └── shared/
│       └── protocol.ts     # Encode/decode tunnel messages (length + type + id + payload)
├── scripts/
│   └── run-all.sh          # Optional: run all three (e.g. via concurrently)
```

## Implementation details

### 1. Shared protocol ([src/shared/protocol.ts](src/shared/protocol.ts))

- `encodeTunnelMessage(type, requestId, payload: Buffer): Buffer` — prepend length (4 bytes), type (1), requestId (4), then payload.
- `decodeTunnelMessage(buffer): { type, requestId, payload }` — parse and return; handle buffering if messages are split across TCP chunks (e.g. return `null` when incomplete and keep remainder in a module-level or caller-managed buffer).

### 2. Public server ([src/public-server/index.ts](src/public-server/index.ts))

- **TCP server** on port **4041**: on connection, store the client socket as “the tunnel”; if a previous tunnel exists, close it or reject (single client). On socket close/error, clear the reference.
- **HTTP server** on port **4040**: on each incoming request, if no tunnel is connected, respond with 503. Otherwise, assign a `requestId`, serialize the incoming HTTP request (method, url, headers, body) into a buffer (e.g. simple key-value or raw HTTP string), send via `encodeTunnelMessage(REQUEST, requestId, serializedRequest)` over the tunnel. Wait for the response message with the same `requestId`, then parse the payload as HTTP response and send it back to the user (status, headers, body).

### 3. Client ([src/client/index.ts](src/client/index.ts))

- Connect to `localhost:4041` (or configurable host/port). Keep the socket open (persistent connection). Use the shared protocol to read messages; buffer incomplete reads.
- On receiving a **request** message: parse payload to reconstruct HTTP request (or treat as GET to a fixed path if you simplify), perform `http.get` (or `fetch`) to `http://localhost:3000/` (or configurable local server URL). Once the full response is received, send it back with `encodeTunnelMessage(RESPONSE, requestId, responseBuffer)`.
- Handle reconnect: if the tunnel socket closes, optionally reconnect with backoff.

### 4. Local server ([src/local-server/index.ts](src/local-server/index.ts))

- `http.createServer`: for `GET /` (and optionally `GET /health`), respond with static data (e.g. `Content-Type: application/json` and a fixed JSON body, or simple HTML). Listen on port **3000**.

## Configuration

- Use environment variables or a small config for:
  - Public server: HTTP port (4040), tunnel port (4041).
  - Client: public server host/port (4041), local server URL (e.g. `http://localhost:3000`).
  - Local server: port (3000), static response body/path.

## Order of implementation

1. **Shared protocol** — encoding/decoding and buffering for TCP.
2. **Local server** — GET API and static response (no tunnel dependency).
3. **Public server** — TCP tunnel listener + HTTP server that forwards via tunnel.
4. **Client** — TCP connection to public server, receive request → GET to local server → send response back.
5. **Integration** — start local server, then client, then public server; hit `http://localhost:4040` and verify response matches local server’s static data.

## Optional enhancements (out of scope for minimal version)

- Multiple concurrent requests over one tunnel (requestId already supports this if you implement a pending map on both sides).
- HTTPS on the public server or TLS on the tunnel.
- Multiple clients / tunnel registration by ID.
- Run all three from a single process (e.g. `node dist/public-server`, `node dist/client`, `node dist/local-server`) or a simple `run-all` script.

