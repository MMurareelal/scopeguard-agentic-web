/**
 * Site actions exposed to the official cognizant-ai-labs/agentic-web browser runtime.
 * Every action declares its effect: "read", "write", or "irreversible".
 */

export function registerSiteActions(register) {
  register({
    name: "get_workspace_state",
    description: "Reads the current project title, brief, budget, contract text, peer links, and last deterministic audit.",
    effect: "read",
    inputSchema: { type: "object", properties: {} },
    handler: () => window.ScopeGuardApp.getWorkspaceState()
  });

  register({
    name: "set_project_brief",
    description: "Populates the project title, brief, experience tier, offered budget (USD), and/or contract text on the page.",
    effect: "write",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        brief: { type: "string" },
        level: { type: "string", enum: ["junior", "mid", "senior"] },
        budgetUsd: { type: "number" },
        contractText: { type: "string" }
      }
    },
    handler: (args) => window.ScopeGuardApp.setProjectBrief(args || {})
  });

  register({
    name: "run_scope_audit",
    description: "Runs the deterministic scope estimation, fair fee band (USD/INR), and contract clause scanner.",
    effect: "read",
    inputSchema: { type: "object", properties: {} },
    handler: () => window.ScopeGuardApp.analyzeScopeAndClauses()
  });

  register({
    name: "lock_approved_scope",
    description: "Locks the approved scope summary and downloads a signed-ready Markdown Statement of Work (requires visitor confirmation).",
    effect: "irreversible",
    inputSchema: { type: "object", properties: {} },
    handler: () => window.ScopeGuardApp.lockAndExportSow()
  });
}
