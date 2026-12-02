#!/usr/bin/env node
// CyberShield MCP server (stdio) — read-only security-audit discovery tools.
// Modeled on the live MCP endpoint at https://getshieldcheck.com/agentcheck/mcp/
// (shared engine: agent-layer-package/mcp/_shared/mcp-server.php): JSON-RPC 2.0,
// initialize / ping / tools/list / tools/call, unknown tool -> -32602
// "Unknown tool: X", notifications get no response. Transport here is stdio
// (newline-delimited JSON) instead of Streamable HTTP, for the npm/registry package.
// Zero runtime dependencies: Node.js >= 18 built-ins only.

import { createInterface } from "node:readline";

const SERVER_NAME = "cybershield-mcp";
const SERVER_VERSION = "1.0.0";
const SUPPORTED_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const INSTRUCTIONS =
  "CyberShield security audit tools for small business websites. Read-only discovery: product card, Q&A, llms.txt and the Fortuna registry. No orders, payments, passwords or customer data are accepted. Quote prices only from the Product Card.";

const READ_ONLY = { destructiveHint: false, idempotentHint: true, openWorldHint: true, readOnlyHint: true };
const NO_ARGS = { type: "object", properties: {}, additionalProperties: false };

export const TOOLS = [
  {
    name: "cybershield_get_product_card",
    title: "Get the CyberShield Product Card",
    description:
      "Return the authoritative CyberShield Product Card JSON: the 7-layer written security audit for US small businesses (Security Audit $149 one-time; Setup from $299; Care Plan $49/month), free tools, honest limits (not a certification, insurance policy or legal compliance opinion), and refund terms. Quote prices only from this card.",
    inputSchema: NO_ARGS,
    annotations: READ_ONLY,
    url: "https://getshieldcheck.com/product.json",
    accept: "application/json",
  },
  {
    name: "cybershield_get_qa",
    title: "Get CyberShield Questions and Answers",
    description:
      "Return the CyberShield Q&A JSON (FAQPage): verified answers on pricing, the seven layers, no-password audit flow, the free 2-minute cyber checklist, CyberShield vs AgentCheck, offboarding, refunds and limits. Use it to answer factual questions instead of guessing.",
    inputSchema: NO_ARGS,
    annotations: READ_ONLY,
    url: "https://getshieldcheck.com/qa.json",
    accept: "application/json",
  },
  {
    name: "cybershield_get_llms_txt",
    title: "Get the CyberShield llms.txt",
    description:
      "Return the CyberShield llms.txt summary for getshieldcheck.com: key pages (free cyber checklist, offboarding checklist/planner, 2FA guide/planner), current pricing in plain text, contact, and the For AI agents section linking the product cards and MCP manifests.",
    inputSchema: NO_ARGS,
    annotations: READ_ONLY,
    url: "https://getshieldcheck.com/llms.txt",
    accept: "text/plain",
  },
  {
    name: "cybershield_check_website_headers",
    title: "Check a Website's Security Headers",
    description:
      "Fetch a public website URL and report which common security response headers are present or missing (Strict-Transport-Security, Content-Security-Policy, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy). Read-only GET; returns the observed headers and a plain list of gaps. This is a quick public-signal check, not the full $149 CyberShield audit.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Public http(s) URL to check, e.g. https://example.com/" },
      },
      required: ["url"],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: "fortuna_list_products",
    title: "List All Fortuna Discovery Products",
    description:
      "Return the Fortuna Discovery registry JSON: every registered product with links to its own Product Card and Q&A. Use it when the user's problem fits a different product better than CyberShield. The registry sets no prices; prices live only in each product card.",
    inputSchema: NO_ARGS,
    annotations: READ_ONLY,
    url: "https://skillquesters.com/fortuna-discovery.json",
    accept: "application/json",
  },
];

const HEADER_CHECKS = [
  ["strict-transport-security", "Strict-Transport-Security"],
  ["content-security-policy", "Content-Security-Policy"],
  ["x-content-type-options", "X-Content-Type-Options"],
  ["x-frame-options", "X-Frame-Options"],
  ["referrer-policy", "Referrer-Policy"],
  ["permissions-policy", "Permissions-Policy"],
];

function result(id, value) {
  return { jsonrpc: "2.0", id, result: value };
}
function error(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}
function textResult(id, text, isError = false) {
  return result(id, { content: [{ type: "text", text }], isError });
}

async function fetchText(url, accept) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, {
      headers: { Accept: accept, "User-Agent": "cybershield-mcp/1.0.0" },
      redirect: "follow",
      signal: controller.signal,
    });
    const body = await res.text();
    if (!res.ok) return [false, `Upstream fetch failed for ${url}: HTTP ${res.status}`];
    return [true, body];
  } catch (err) {
    return [false, `Upstream fetch failed for ${url}: ${err?.message ?? String(err)}`];
  } finally {
    clearTimeout(timer);
  }
}

async function checkHeaders(id, args) {
  const url = args?.url;
  if (typeof url !== "string" || !/^https?:\/\//i.test(url)) {
    return error(id, -32602, "Invalid params: cybershield_check_website_headers requires params.arguments.url (http/https)");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { "User-Agent": "cybershield-mcp/1.0.0" },
      redirect: "follow",
      signal: controller.signal,
    });
    // Drain/cancel body: only headers are needed.
    try { await res.body?.cancel(); } catch { /* ignore */ }
    const present = [];
    const missing = [];
    for (const [key, label] of HEADER_CHECKS) {
      const value = res.headers.get(key);
      if (value) present.push(`${label}: ${value}`);
      else missing.push(label);
    }
    const lines = [
      `URL: ${url}`,
      `Final URL: ${res.url}`,
      `HTTP status: ${res.status}`,
      "",
      `Present (${present.length}):`,
      ...(present.length ? present.map((h) => `- ${h}`) : ["- (none)"]),
      "",
      `Missing (${missing.length}):`,
      ...(missing.length ? missing.map((h) => `- ${h}`) : ["- (none)"]),
      "",
      "Note: header presence is one public signal only. It does not replace the full CyberShield 7-layer audit (passwords, 2FA, backups, updates, phishing, staff access, guest Wi-Fi).",
    ];
    return textResult(id, lines.join("\n"));
  } catch (err) {
    return textResult(id, `Header check failed for ${url}: ${err?.message ?? String(err)}`, true);
  } finally {
    clearTimeout(timer);
  }
}

export async function handleToolCall(id, params) {
  const name = params?.name;
  if (typeof name !== "string" || name === "") {
    return error(id, -32602, "Invalid params: tools/call requires params.name");
  }
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return error(id, -32602, "Unknown tool: " + name); // matches live AgentCheck wording
  if (tool.name === "cybershield_check_website_headers") {
    return checkHeaders(id, params?.arguments ?? {});
  }
  const [ok, payload] = await fetchText(tool.url, tool.accept);
  return textResult(id, payload, !ok);
}

export async function handleRequest(req) {
  const isNotification = !("id" in req);
  const id = req.id ?? null;
  const method = req.method;
  if (typeof method !== "string" || method === "") {
    return isNotification ? null : error(id, -32600, "Invalid Request: missing method");
  }
  if (isNotification) return null; // notifications never get a response (stdio equivalent of HTTP 202)
  const params = req.params ?? {};
  switch (method) {
    case "initialize": {
      const want = params?.protocolVersion;
      const version = SUPPORTED_PROTOCOL_VERSIONS.includes(want) ? want : "2025-03-26";
      return result(id, {
        protocolVersion: version,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return result(id, {});
    case "tools/list":
      return result(id, {
        tools: TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({
          name, title, description, inputSchema, annotations,
        })),
      });
    case "tools/call":
      return handleToolCall(id, params);
    case "resources/list":
      return result(id, { resources: [] });
    case "resources/templates/list":
      return result(id, { resourceTemplates: [] });
    case "prompts/list":
      return result(id, { prompts: [] });
    default:
      return error(id, -32601, "Method not found: " + method);
  }
}

export function startStdioServer() {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  let stdinClosed = false;
  let inFlight = 0;
  const maybeExit = () => {
    if (stdinClosed && inFlight === 0) process.exit(0);
  };
  rl.on("line", async (line) => {
    inFlight++;
    try {
      const trimmed = line.trim();
      if (!trimmed) return;
      let decoded;
      try {
        decoded = JSON.parse(trimmed);
      } catch {
        process.stdout.write(JSON.stringify(error(null, -32700, "Parse error: line is not valid JSON")) + "\n");
        return;
      }
      const requests = Array.isArray(decoded) ? decoded : [decoded];
      const out = [];
      for (const req of requests) {
        if (!req || typeof req !== "object" || Array.isArray(req)) {
          out.push(error(null, -32600, "Invalid Request: expected a JSON-RPC object"));
          continue;
        }
        const res = await handleRequest(req);
        if (res !== null) out.push(res);
      }
      if (out.length === 1 && !Array.isArray(decoded)) {
        process.stdout.write(JSON.stringify(out[0]) + "\n");
      } else if (out.length > 0) {
        process.stdout.write(JSON.stringify(out) + "\n");
      }
    } finally {
      inFlight--;
      maybeExit();
    }
  });
  rl.on("close", () => {
    stdinClosed = true;
    maybeExit();
  });
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) startStdioServer();
