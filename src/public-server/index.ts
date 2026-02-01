/**
 * Public server: HTTP (user-facing) + TCP (tunnel from client).
 * Forwards user HTTP requests through the tunnel and returns responses.
 */

import * as net from "net";
import * as http from "http";
import {
  encodeTunnelMessage,
  decodeTunnelMessage,
  MSG_TYPE_REQUEST,
  MSG_TYPE_RESPONSE,
  TunnelMessage,
} from "../shared/protocol";

const HTTP_PORT = parseInt(process.env.PUBLIC_HTTP_PORT ?? "4040", 10);
const TUNNEL_PORT = parseInt(process.env.PUBLIC_TUNNEL_PORT ?? "4041", 10);

let tunnelSocket: net.Socket | null = null;
const pendingResponses = new Map<
  number,
  { resolve: (payload: Buffer) => void; reject: (err: Error) => void }
>();
let nextRequestId = 1;
let recvBuffer: Buffer = Buffer.alloc(0);

function setTunnelSocket(socket: net.Socket) {
  if (tunnelSocket) {
    tunnelSocket.destroy();
  }
  tunnelSocket = socket;
  recvBuffer = Buffer.alloc(0);
  socket.on("data", (data: Buffer) => {
    recvBuffer = Buffer.concat([recvBuffer, data]) as Buffer;
    for (;;) {
      const { message, remainder } = decodeTunnelMessage(recvBuffer);
      recvBuffer = remainder as Buffer;
      if (!message) break;
      if (message.type === MSG_TYPE_RESPONSE) {
        const pending = pendingResponses.get(message.requestId);
        if (pending) {
          pendingResponses.delete(message.requestId);
          pending.resolve(message.payload);
        }
      }
    }
  });
  socket.on("close", () => {
    if (tunnelSocket === socket) tunnelSocket = null;
    for (const [, { reject }] of pendingResponses) {
      reject(new Error("Tunnel closed"));
    }
    pendingResponses.clear();
  });
  socket.on("error", (err) => {
    if (tunnelSocket === socket) tunnelSocket = null;
    for (const [, { reject }] of pendingResponses) {
      reject(err);
    }
    pendingResponses.clear();
  });
}

function serializeHttpRequest(
  method: string,
  url: string,
  headers: http.IncomingHttpHeaders,
  body: Buffer
): Buffer {
  const requestLine = `${method} ${url} HTTP/1.1\r\n`;
  const headerLines = Object.entries(headers)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : v}\r\n`)
    .join("");
  return Buffer.concat([
    Buffer.from(requestLine + headerLines + "\r\n", "utf8"),
    body,
  ]);
}

function parseHttpResponse(payload: Buffer): {
  statusCode: number;
  headers: Record<string, string | string[]>;
  body: Buffer;
} {
  const doubleCrlf = payload.indexOf("\r\n\r\n");
  if (doubleCrlf < 0) {
    return { statusCode: 502, headers: {}, body: payload };
  }
  const head = payload.subarray(0, doubleCrlf).toString("utf8");
  const body = payload.subarray(doubleCrlf + 4);
  const lines = head.split("\r\n");
  const statusLine = lines[0];
  const statusMatch = /^HTTP\/[\d.]+\s+(\d+)/.exec(statusLine);
  const statusCode = statusMatch ? parseInt(statusMatch[1], 10) : 502;
  const headers: Record<string, string | string[]> = {};
  for (let i = 1; i < lines.length; i++) {
    const idx = lines[i].indexOf(":");
    if (idx > 0) {
      const key = lines[i].slice(0, idx).trim().toLowerCase();
      const value = lines[i].slice(idx + 1).trim();
      if (headers[key] === undefined) headers[key] = value;
      else if (Array.isArray(headers[key])) (headers[key] as string[]).push(value);
      else headers[key] = [headers[key] as string, value];
    }
  }
  return { statusCode, headers, body };
}

const httpServer = http.createServer((req, res) => {
  const bodyChunks: Buffer[] = [];
  req.on("data", (chunk: Buffer) => bodyChunks.push(chunk));
  req.on("end", () => {
    const body = Buffer.concat(bodyChunks);
    if (!tunnelSocket || tunnelSocket.destroyed) {
      res.writeHead(503, { "Content-Type": "text/plain" });
      res.end("Service Unavailable: no tunnel connected");
      return;
    }
    const requestId = nextRequestId++;
    const url = req.url ?? "/";
    const serialized = serializeHttpRequest(req.method ?? "GET", url, req.headers, body);
    const frame = encodeTunnelMessage(MSG_TYPE_REQUEST, requestId, serialized);
    const pending = new Promise<Buffer>((resolve, reject) => {
      pendingResponses.set(requestId, { resolve, reject });
    });
    tunnelSocket.write(frame, (err) => {
      if (err) {
        pendingResponses.delete(requestId);
        res.writeHead(502, { "Content-Type": "text/plain" });
        res.end("Bad Gateway: failed to send to tunnel");
        return;
      }
    });
    pending
      .then((responsePayload) => {
        const { statusCode, headers, body: resBody } = parseHttpResponse(responsePayload);
        res.writeHead(statusCode, headers);
        res.end(resBody);
      })
      .catch(() => {
        res.writeHead(502, { "Content-Type": "text/plain" });
        res.end("Bad Gateway: tunnel error");
      });
  });
});

const tcpServer = net.createServer((socket) => {
  setTunnelSocket(socket);
  console.log("Tunnel client connected");
});

tcpServer.listen(TUNNEL_PORT, () => {
  console.log(`Tunnel TCP server listening on port ${TUNNEL_PORT}`);
});

httpServer.listen(HTTP_PORT, () => {
  console.log(`Public HTTP server listening on http://localhost:${HTTP_PORT}`);
});
