// Stdio handshake smoke test: spawns the server and checks initialize,
// notifications/initialized (no reply), ping, tools/list, unknown-tool error,
// and one real tools/call. Run: node test/handshake.mjs (or npm test).
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const serverPath = join(root, "src", "index.js");

const child = spawn(process.execPath, [serverPath], { stdio: ["pipe", "pipe", "pipe"] });
let stderr = "";
child.stderr.on("data", (d) => (stderr += d));

const pending = new Map();
let buffer = "";
const notificationsSeen = [];
child.stdout.on("data", (chunk) => {
  buffer += chunk.toString("utf8");
  let idx;
  while ((idx = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.id !== undefined && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    } else {
      notificationsSeen.push(msg);
    }
  }
});

let nextId = 1;
function request(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for ${method}; stderr=${stderr}`)), 30000);
    pending.set(id, (msg) => { clearTimeout(timer); resolve(msg); });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
}
function notify(method, params = {}) {
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
}

function assert(cond, label) {
  if (!cond) throw new Error("FAIL: " + label);
  console.log("ok -", label);
}

try {
  const init = await request("initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "handshake-test", version: "1.0.0" },
  });
  assert(init.result?.serverInfo?.name === "cybershield-mcp", "initialize returns serverInfo cybershield-mcp");
  assert(init.result?.protocolVersion === "2025-03-26", "initialize negotiates protocolVersion 2025-03-26");
  assert(init.result?.capabilities?.tools, "initialize advertises tools capability");

  notify("notifications/initialized", {});
  await new Promise((r) => setTimeout(r, 300));
  assert(notificationsSeen.length === 0, "notifications/initialized gets no response");

  const pong = await request("ping", {});
  assert(pong.result !== undefined && !pong.error, "ping returns a result");

  const list = await request("tools/list", {});
  const names = (list.result?.tools ?? []).map((t) => t.name);
  for (const expected of ["cybershield_get_product_card", "cybershield_get_qa", "cybershield_get_llms_txt", "cybershield_check_website_headers", "fortuna_list_products"]) {
    assert(names.includes(expected), `tools/list includes ${expected}`);
  }
  assert(list.result.tools.every((t) => t.inputSchema?.type === "object"), "every tool has an object inputSchema");

  const unknown = await request("tools/call", { name: "no_such_tool", arguments: {} });
  assert(unknown.error?.code === -32602 && unknown.error?.message === "Unknown tool: no_such_tool", "unknown tool -> -32602 Unknown tool: no_such_tool");

  const call = await request("tools/call", { name: "cybershield_get_product_card", arguments: {} });
  const text = call.result?.content?.[0]?.text ?? "";
  assert(text.includes("CyberShield") || call.result?.isError === true, "tools/call cybershield_get_product_card returns content (or a clean isError when offline)");

  const headers = await request("tools/call", { name: "cybershield_check_website_headers", arguments: { url: "https://getshieldcheck.com/" } });
  const htext = headers.result?.content?.[0]?.text ?? "";
  assert(htext.includes("HTTP status") || headers.result?.isError === true, "tools/call cybershield_check_website_headers returns a header report (or a clean isError when offline)");

  console.log("\nAll handshake checks passed.");
} finally {
  child.stdin.end();
  child.kill();
}
