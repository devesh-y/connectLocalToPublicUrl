/**
 * Tunnel client: persistent TCP to public server, proxies requests to local server.
 */

import * as net from "net";
import * as http from "http";
import * as https from "https";
import {
  encodeTunnelMessage,
  decodeTunnelMessage,
  MSG_TYPE_REQUEST,
  MSG_TYPE_RESPONSE,
} from "../shared/protocol";

const TUNNEL_HOST = process.env.TUNNEL_HOST ?? "localhost";
const TUNNEL_PORT = parseInt(process.env.TUNNEL_PORT ?? "4041", 10);
const LOCAL_SERVER_URL = process.env.LOCAL_SERVER_URL ?? "http://localhost:3000";

let recvBuffer: Buffer = Buffer.alloc(0);

function parseHttpRequest(payload: Buffer): {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: Buffer;
} {
  const doubleCrlf = payload.indexOf("\r\n\r\n");
  if (doubleCrlf < 0) {
    return { method: "GET", path: "/", headers: {}, body: Buffer.alloc(0) };
  }
  const head = payload.subarray(0, doubleCrlf).toString("utf8");
  const body = payload.subarray(doubleCrlf + 4);
  const lines = head.split("\r\n");
  const [method, path] = (lines[0]?.split(" ") ?? ["GET", "/"]).slice(0, 2);
  const headers: Record<string, string> = {};
  for (let i = 1; i < lines.length; i++) {
    const idx = lines[i].indexOf(":");
    if (idx > 0) {
      const key = lines[i].slice(0, idx).trim();
      const value = lines[i].slice(idx + 1).trim();
      headers[key] = value;
    }
  }
  return { method, path, headers, body };
}

function forwardToLocalServer(
  method: string,
  path: string,
  headers: Record<string, string>,
  body: Buffer
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const url = new URL(path, LOCAL_SERVER_URL);
    const isHttps = url.protocol === "https:";
    const options: http.RequestOptions = {
      hostname: url.hostname,
      port: url.port || (isHttps ? 443 : 80),
      path: url.pathname + url.search,
      method,
      headers: { ...headers, host: url.host },
    };
    const req = (isHttps ? https.request : http.request)(options, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => {
        const statusLine = `HTTP/1.1 ${res.statusCode} ${res.statusMessage ?? ""}\r\n`;
        const headerLines = Object.entries(res.headers)
          .filter(([, v]) => v !== undefined && v !== "")
          .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : v}\r\n`)
          .join("");
        const responseHead = Buffer.from(statusLine + headerLines + "\r\n\r\n", "utf8");
        resolve(Buffer.concat([responseHead, ...chunks]));
      });
    });
    req.on("error", reject);
    req.end(body.length ? body : undefined);
  });
}

function connect(): net.Socket {
  const socket = net.connect(
    { host: TUNNEL_HOST, port: TUNNEL_PORT },
    () => {
      console.log(`Connected to tunnel at ${TUNNEL_HOST}:${TUNNEL_PORT}`);
    }
  );
  recvBuffer = Buffer.alloc(0);

  socket.on("data", (data: Buffer) => {
    recvBuffer = Buffer.concat([recvBuffer, data]) as Buffer;
    for (;;) {
      const { message, remainder } = decodeTunnelMessage(recvBuffer);
      recvBuffer = remainder as Buffer;
      if (!message) break;
      if (message.type === MSG_TYPE_REQUEST) {
        const { method, path, headers, body } = parseHttpRequest(message.payload);
        forwardToLocalServer(method, path, headers, body)
          .then((responsePayload) => {
            const frame = encodeTunnelMessage(
              MSG_TYPE_RESPONSE,
              message.requestId,
              responsePayload
            );
            socket.write(frame);
          })
          .catch((err) => {
            const body = `Tunnel client error: ${err.message}`;
            const response = `HTTP/1.1 502 Bad Gateway\r\nContent-Type: text/plain\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`;
            socket.write(
              encodeTunnelMessage(MSG_TYPE_RESPONSE, message.requestId, Buffer.from(response, "utf8"))
            );
          });
      }
    }
  });

  socket.on("close", (hadError) => {
    console.log("Tunnel connection closed", hadError ? "(error)" : "");
    setTimeout(connect, 2000);
  });

  socket.on("error", (err) => {
    console.error("Tunnel socket error:", err.message);
  });

  return socket;
}

connect();
