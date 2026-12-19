// The reads this site shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's assistant
// calls the Rate Desk, the bridge loads it in a hidden frame on this origin, which has no
// page. Only the names in the manifest's "actions.agentTools" reach a partner's agents.
import { rateTiersAction } from "../rate-facts.js";

/**
 * Shares the Rate Desk's benchmarks with every agent site.
 *
 * get_rate_tiers returns only what the public page already shows (the published rule
 * pack), takes no input and holds no visitor data, so it is shared with every site ("*").
 */
class BridgeActions {
  static EVERY_SITE = ["*"];

  /**
   * Register the shared reads.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register({
      ...rateTiersAction(),
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
    });
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
