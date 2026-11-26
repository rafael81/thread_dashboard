#!/usr/bin/env node
// Keep the existing server owner intact. Take over only when port 3131 is free.
const net = require("node:net");
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
// A second account instance sets PORT in its own .env; inherited env still wins.
function envPort() {
  if (process.env.PORT) return Number(process.env.PORT);
  const envPath = path.resolve(__dirname, "..", ".env");
  const line = fs.existsSync(envPath) && fs.readFileSync(envPath, "utf8").split("\n").find(row => /^\s*PORT\s*=/.test(row));
  return Number(line ? line.split("=")[1].trim().replace(/^["']|["']$/g, "") : 3131) || 3131;
}
const SERVER_PORT = envPort();
function portOccupied() {
  return new Promise(resolve => {
    const socket = net.connect({ host: "127.0.0.1", port: SERVER_PORT });
    const finish = value => { socket.destroy(); resolve(value); };
    socket.setTimeout(2000);
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    socket.once("timeout", () => finish(true));
  });
}
(async () => {
  if (await portOccupied()) console.log(`Existing mirror server owns port ${SERVER_PORT}; standing by.`);
  while (await portOccupied()) await sleep(5000);
  const child = spawn(process.execPath, [path.join(__dirname, "start-mirror-server.js")], { stdio: "inherit", cwd: path.resolve(__dirname, "..") });
  for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => child.kill(signal));
  child.once("exit", code => process.exit(code || 0));
  child.once("error", error => { console.error(error); process.exit(1); });
})().catch(error => { console.error(error); process.exit(1); });
