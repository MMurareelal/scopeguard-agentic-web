// The reads Scope Desk shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's assistant
// calls Scope Desk, the bridge loads it in a hidden frame on this origin, which has no
// page. Only the names in the manifest's "actions.agentTools" reach a partner's agents.
import { serviceActions } from "../scope-service.js";

/**
 * Shares ScopeGuard's scope check with every agent site, so a marketplace or agency
 * site's assistant can check a brief or a contract.
 *
 * estimate_scope, scan_contract, draft_counter_proposal and verify_sow run the public rule
 * pack or the SOW check on the text the caller sends and return the result. They read nothing from this page, store nothing, and return
 * nothing about any other visitor, so they are shared with every site ("*").
 * The page's own reads and writes (workspace state, brief edits, SOW lock) stay local.
 */
class BridgeActions {
  static EVERY_SITE = ["*"];

  /**
   * Register the shared reads.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    for (const action of serviceActions()) {
      actions.register({ ...action, availability: "bridge", callerOrigins: BridgeActions.EVERY_SITE });
    }
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
