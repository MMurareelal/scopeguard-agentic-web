/**
 * Site actions for the official cognizant-ai-labs/agentic-web browser runtime.
 * Only the names listed in agent-manifest.json "actions.agentTools" become model tools,
 * called as `website_<name>`.
 */
import { rateTiersAction } from "./rate-facts.js";

/**
 * Register this page's actions with the runtime registry facade.
 *
 * :param actions: The runtime registry facade with a register(definition) method.
 */
export function registerActions(actions) {
  actions.register(rateTiersAction());
}
