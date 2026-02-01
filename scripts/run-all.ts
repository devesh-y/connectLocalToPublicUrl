/**
 * Start local server, public server, and client (in that order).
 * Build first: npm run build && npm run run-all
 */

import { spawn } from "child_process";
import * as path from "path";

const distDir = path.join(__dirname, "..");

const localServer = spawn("node", [path.join(distDir, "src", "local-server", "index.js")], {
  stdio: "inherit",
  cwd: path.join(__dirname, ".."),
  env: { ...process.env },
});

const publicServer = spawn("node", [path.join(distDir, "src", "public-server", "index.js")], {
  stdio: "inherit",
  cwd: path.join(__dirname, ".."),
  env: { ...process.env },
});

setTimeout(() => {
  const client = spawn("node", [path.join(distDir, "src", "client", "index.js")], {
    stdio: "inherit",
    cwd: path.join(__dirname, ".."),
    env: { ...process.env },
  });
  client.on("error", (err) => console.error("Client error:", err));
}, 500);

localServer.on("error", (err) => console.error("Local server error:", err));
publicServer.on("error", (err) => console.error("Public server error:", err));

process.on("SIGINT", () => {
  localServer.kill();
  publicServer.kill();
  process.exit(0);
});
