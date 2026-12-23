// A small MCP client for the tests: starts the local server the way Claude Code does and
// talks to it over stdin and stdout. Not a test file itself.
import path from "node:path";
import { spawn } from "node:child_process";

import { ROOT } from "./lib.mjs";

export const SERVER = path.join(ROOT, "packages/fairscope-mcp/server.js");

export class McpTestClient {
  #child;
  #buffer = "";
  #waiting = new Map();
  #nextId = 1;
  stderr = "";
  /** Every line the server wrote that no request was waiting for. */
  unexpected = [];

  /**
   * :param nodeArgs: Options for node itself, before the server's path.
   * :param cwd: The folder to start it in. Default: the filesystem root, since a client can
   *   start it from anywhere.
   */
  constructor({ nodeArgs = [], cwd = path.parse(ROOT).root } = {}) {
    this.#child = spawn(process.execPath, [...nodeArgs, SERVER], { cwd });
    this.#child.stdout.setEncoding("utf8");
    this.#child.stdout.on("data", (chunk) => this.#read(chunk));
    this.#child.stderr.on("data", (chunk) => { this.stderr += chunk; });
    this.exited = new Promise((resolve) => {
      this.#child.on("close", (code) => {
        for (const { reject } of this.#waiting.values()) reject(new Error(`The server exited (${code}). ${this.stderr}`));
        resolve(code);
      });
    });
  }

  #read(chunk) {
    this.#buffer += chunk;
    const lines = this.#buffer.split("\n");
    this.#buffer = lines.pop();
    for (const line of lines) {
      const reply = JSON.parse(line);
      const waiting = this.#waiting.get(reply.id);
      if (!waiting) {
        this.unexpected.push(reply);
        continue;
      }
      this.#waiting.delete(reply.id);
      waiting.resolve(reply);
    }
  }

  /** Write bytes or text to the server exactly as given. */
  write(data) {
    this.#child.stdin.write(data);
  }

  /** Wait for the reply with this id. */
  reply(id) {
    return new Promise((resolve, reject) => { this.#waiting.set(id, { resolve, reject }); });
  }

  request(method, params) {
    const id = this.#nextId++;
    const reply = this.reply(id);
    this.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) })}\n`);
    return reply;
  }

  async open() {
    const { result } = await this.request("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "fairscope-tests", version: "1" } });
    this.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
    return result;
  }

  /** Call a tool: {ok, result, isError}, where result is the tool's own answer. */
  async call(name, args = {}) {
    const reply = await this.request("tools/call", { name, arguments: args });
    if (reply.error) throw new Error(`${name}: ${reply.error.message}`);
    return { result: reply.result.structuredContent, isError: reply.result.isError, text: reply.result.content[0].text };
  }

  /** Close the server's input, as a client does to end it, and wait for its exit code. */
  close() {
    this.#child.stdin.end();
    return this.exited;
  }
}
