/**
 * Local HTTP server with GET API serving static data.
 * Used as the backend behind the tunnel client.
 */

import * as http from "http";

const PORT = parseInt(process.env.LOCAL_SERVER_PORT ?? "3000", 10);

const server = http.createServer((req, res) => {
  if (req.method === "GET" && (req.url === "/" || req.url === "/health")) {
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    
    res.end(JSON.stringify({
      message: "Hello from local server",
      timestamp: new Date().toISOString(),
    }));
    return;
  }
  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("Not Found");
});

server.listen(PORT, () => {
  console.log(`Local server listening on http://localhost:${PORT}`);
});
