#!/usr/bin/env node
/**
 * Fairscope's MCP server for one person's own machine. An MCP client starts it and talks to
 * it over stdin and stdout, one JSON message per line.
 *
 * It opens no port, makes no network request, writes no file and logs nothing.
 */
import { readFile } from "node:fs/promises";
import readline from "node:readline";

import { createHandler } from "./protocol.js";
import { fairscopeTools } from "./tools.js";

const readJson = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));

const pack = await readJson("../fairscope-rules/rule-packs/default-web-dev.json");
const { version } = await readJson("./package.json");
const handle = createHandler({ tools: fairscopeTools({ loadPack: async () => pack }), version });

const send = (reply) => process.stdout.write(`${JSON.stringify(reply)}\n`);

// The client closed its end: nobody is left to answer.
process.stdout.on("error", () => process.exit(0));

readline.createInterface({ input: process.stdin, crlfDelay: Infinity }).on("line", async (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    return;
  }
  const reply = await handle(message);
  if (reply) send(reply);
});
