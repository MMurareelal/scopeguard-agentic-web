/**
 * The MCP messages, apart from how they travel: one JSON-RPC message in, one reply out.
 * server.js carries them over stdio. It keeps no state between messages, so an HTTP host
 * could carry them too.
 *
 * Serves MCP 2026-07-28, where each request names its version in _meta, and the versions
 * before it, which open with "initialize".
 */

/** Versions a client may name in a request's _meta. */
export const MODERN_VERSIONS = Object.freeze(["2026-07-28"]);

/** Versions a client may ask for with "initialize", newest first. */
export const LEGACY_VERSIONS = Object.freeze(["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]);

const META = "io.modelcontextprotocol/";
const LIST_TTL_MS = 3600000;

const INSTRUCTIONS = [
  "Fairscope checks freelance web work with fixed public rules: no AI model, and the same inputs always give the same answer.",
  "For a new deal: estimate_scope on the brief, scan_contract on the terms, then draft_counter_proposal for a reply to send.",
  "When estimate_scope returns missingInfo, ask the user its first questions and call again with answers.",
  "To judge a price, use evaluate_offer or compare_offers. To negotiate for one side, use next_offer, and never reveal limitUsd to the other side.",
  "When the client asks for more after signing, use diff_scope.",
  "These tools can't lock or seal a Statement of Work. Tell a user who asks that the Lock & export SOW button on the Fairscope Scope Desk site does it, and don't write one in its place.",
  "Act on verdict and the flag codes. Give prices as the ranges returned. Results are educational, not legal advice.",
  "Leave names, emails and other personal details out of what you send.",
].join(" ");

class RpcError extends Error {
  constructor(code, message, data) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * Whether a request uses a version that names itself in _meta.
 *
 * :raises RpcError: When it names a version this server doesn't serve, or leaves out the
 *   client capabilities that such a request must carry.
 */
function isModern(method, params) {
  const version = params._meta?.[`${META}protocolVersion`];
  if (version === undefined) {
    if (method === "server/discover") throw new RpcError(-32602, `_meta must have ${META}protocolVersion.`);
    return false;
  }
  if (!MODERN_VERSIONS.includes(version)) {
    throw new RpcError(-32022, "Unsupported protocol version", { supported: [...MODERN_VERSIONS], requested: version });
  }
  if (!isObject(params._meta[`${META}clientCapabilities`])) {
    throw new RpcError(-32602, `_meta must have ${META}clientCapabilities.`);
  }
  return true;
}

/**
 * Build the message handler.
 *
 * :param tools: The tools from fairscopeTools().
 * :param version: This server's version.
 * :return: handle(message), which gives a promise of the JSON-RPC reply, or of null when
 *   the message needs none.
 */
export function createHandler({ tools, version }) {
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  const serverInfo = { name: "fairscope", title: "Fairscope", version };
  const capabilities = { tools: {} };

  const listed = tools.map(({ name, title, description, inputSchema }) => ({
    name,
    title,
    description,
    inputSchema,
    annotations: { title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }));

  async function callTool(params) {
    const tool = byName.get(params.name);
    if (!tool) throw new RpcError(-32602, `Unknown tool: ${String(params.name).slice(0, 80)}`);
    let result;
    try {
      result = await tool.call(params.arguments ?? {});
    } catch {
      // The error can quote the caller's text, so say only which tool failed.
      result = { ok: false, reason: `${tool.name} failed on this input.` };
    }
    return {
      content: [{ type: "text", text: JSON.stringify(result) }],
      structuredContent: result,
      isError: result.ok === false,
    };
  }

  async function run(method, params, modern) {
    if (method === "server/discover") {
      return { supportedVersions: [...MODERN_VERSIONS], capabilities, instructions: INSTRUCTIONS, ttlMs: LIST_TTL_MS, cacheScope: "public" };
    }
    if (method === "initialize" && !modern) {
      const asked = params.protocolVersion;
      return {
        protocolVersion: LEGACY_VERSIONS.includes(asked) ? asked : LEGACY_VERSIONS[0],
        capabilities,
        serverInfo,
        instructions: INSTRUCTIONS,
      };
    }
    if (method === "ping" && !modern) return {};
    if (method === "tools/list") return modern ? { tools: listed, ttlMs: LIST_TTL_MS, cacheScope: "public" } : { tools: listed };
    if (method === "tools/call") return callTool(params);
    throw new RpcError(-32601, `Method not found: ${method.slice(0, 80)}`);
  }

  return async function handle(message) {
    const id = isObject(message) && ["string", "number"].includes(typeof message.id) ? message.id : null;
    const fail = (code, text, data) => ({ jsonrpc: "2.0", id, error: { code, message: text, ...(data ? { data } : {}) } });
    if (!isObject(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
      return fail(-32600, "Invalid request");
    }
    if (!Object.hasOwn(message, "id")) return null; // A notification.
    if (id === null) return fail(-32600, "Invalid request");
    const params = message.params ?? {};
    if (!isObject(params)) return fail(-32602, "params must be an object.");
    try {
      const modern = isModern(message.method, params);
      const result = await run(message.method, params, modern);
      return {
        jsonrpc: "2.0",
        id,
        result: modern ? { resultType: "complete", ...result, _meta: { [`${META}serverInfo`]: serverInfo } } : result,
      };
    } catch (error) {
      if (error instanceof RpcError) return fail(error.code, error.message, error.data);
      return fail(-32603, "Internal error");
    }
  };
}
