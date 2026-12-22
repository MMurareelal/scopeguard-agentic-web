/**
 * Site actions exposed to the official cognizant-ai-labs/agentic-web browser runtime.
 * Matches templates/site-actions.js export contract (`registerActions` + `execute`).
 * Only the names listed in agent-manifest.json "actions.agentTools" become model tools,
 * called as `website_<name>`.
 */

import { ANSWERS_SCHEMA, serviceActions } from "./scope-service.js";

function requireApp() {
  if (!window.FairscopeApp) {
    throw new Error("Fairscope page API is not initialized yet.");
  }
  return window.FairscopeApp;
}

class SiteActions {
  /**
   * Register every site action with the runtime registry facade.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.getWorkspaceStateAction());
    actions.register(SiteActions.setProjectBriefAction());
    actions.register(SiteActions.runScopeAuditAction());
    actions.register(SiteActions.lockApprovedScopeAction());
    // The scope check as a service: same names and input as the reads the bridge shares.
    const fromPage = () => requireApp().draftCounterProposal();
    const pageBaseline = () => requireApp().getAgreedBaseline();
    for (const action of serviceActions({ fromPage, pageBaseline })) {
      actions.register(action);
    }
  }

  static getWorkspaceStateAction() {
    return {
      name: "get_workspace_state",
      description:
        "Reads the current project title, brief, rate tier, offered budget (USD), contract text, peer site URLs, last deterministic audit, and the short code of any sealed SOW in the page's SOW box.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: () => requireApp().getWorkspaceState(),
    };
  }

  static setProjectBriefAction() {
    return {
      name: "set_project_brief",
      description:
        "Updates the visible project title, brief, experience tier, offered budget (USD), USD to INR rate, contract text and/or answers to the audit's questions on this page. answers replaces the page's answers; an empty list clears them. Reversible write.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          title: { type: "string" },
          brief: { type: "string" },
          level: { type: "string", enum: ["junior", "mid", "senior"] },
          budgetUsd: { type: "number", minimum: 0 },
          usdToInr: {
            type: "number",
            minimum: 0,
            maximum: 1000,
            description: "The visitor's USD to INR rate for INR quotes. 0 clears it and uses the rule pack default.",
          },
          contractText: { type: "string" },
          answers: ANSWERS_SCHEMA,
        },
      },
      execute: (args) => requireApp().setProjectBrief(args || {}),
    };
  }

  static runScopeAuditAction() {
    return {
      name: "run_scope_audit",
      description:
        "Runs the deterministic scope estimation, fair fee band (USD/INR), milestone schedule, and contract clause risk scanner against the current page inputs.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: () => requireApp().analyzeScopeAndClauses(),
    };
  }

  static lockApprovedScopeAction() {
    return {
      name: "lock_approved_scope",
      description:
        "Locks the scope in the page's fields as they are now, seals it with a SHA-256 integrity receipt, and downloads the Markdown Statement of Work (fairscope-sow.md). The SOW covers the offer the counter-proposal makes: Phase 1 at its quote when the budget only fits a phased v1, with Phase 2 listed as not included. Returns the receipt's short code, the title and the agreed price. The browser asks the visitor to confirm before running.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: () => requireApp().lockAndExportSow(),
    };
  }
}

// The official runtime imports the module's `registerActions` export.
export const registerActions = SiteActions.registerActions;
