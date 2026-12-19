// The reads this site shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's assistant
// calls Clause Guard, the bridge loads it in a hidden frame on this origin, which has no
// page. Only the names in the manifest's "actions.agentTools" reach a partner's agents.
import { clauseActions } from "../clause-facts.js";

/**
 * Shares Clause Guard's reads with every agent site.
 *
 * get_clause_catalog returns only what the public page shows. scan_contract runs the
 * public rules on the text the caller sends and returns the result: it stores nothing and
 * returns nothing about any other visitor. Both are shared with every site ("*").
 */
class BridgeActions {
  static EVERY_SITE = ["*"];

  /**
   * Register the shared reads.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    for (const action of clauseActions()) {
      actions.register({ ...action, availability: "bridge", callerOrigins: BridgeActions.EVERY_SITE });
    }
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
