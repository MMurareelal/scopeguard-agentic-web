// The no-key demo on the page: plays demo-script.js in #no-key-demo for a visitor with no
// AI model key, and does its real calls.
//
// No AI model runs here, and the official runtime in ./runtime/ is not changed. The page's
// own reads go through this site's action module (site-actions.js), the same code the
// assistant's website_* tools run. A partner's read goes to the partner's own action bridge,
// in a hidden frame on the partner's origin, through the runtime's own ActionBridgeClient:
// the demo reads the partner's catalog, checks the action is a read the partner shares with
// this site, checks the arguments against the partner's schema, then runs it. Each partner
// call waits for the visitor's Allow on a consent card that shows exactly what is sent.

import { ActionBridgeClient } from "./runtime/action-transport.js";
import { validateData } from "./runtime/actions.js";
import { registerActions } from "./site-actions.js";
import { DEMO_ACTIONS, DEMO_LABEL, DemoScript } from "./demo-script.js";

/** The page's read actions, by name, from this site's own action module. */
function pageActions() {
  const actions = new Map();
  registerActions({ register: (definition) => actions.set(definition.name, definition) });
  return actions;
}

export class NoKeyDemo {
  constructor(root) {
    this.root = root;
    this.log = root.querySelector("#demo-log");
    this.button = root.querySelector("#demo-play");
    this.client = root.querySelector("#demo-client");
    this.actions = pageActions();
    this.running = false;
  }

  start() {
    this.button.addEventListener("click", () => this.play());
    // A company Counterparty Check keeps as a saved example, so it costs no free check.
    this.root.querySelector("#demo-client-example")?.addEventListener("click", () => {
      this.client.value = "Intel";
      this.client.dispatchEvent(new Event("input", { bubbles: true }));
      this.button.focus();
    });
  }

  async play() {
    if (this.running) return;
    this.running = true;
    this.button.disabled = true;
    this.log.replaceChildren();
    this.log.hidden = false;
    try {
      await new DemoScript(this).run({ clientName: this.client.value });
    } catch (error) {
      this.emit({ kind: "say", text: `The demo stopped: ${String(error?.message || error).slice(0, 300)}` });
    } finally {
      this.running = false;
      this.button.disabled = false;
      this.button.textContent = "Play the demo again";
    }
  }

  // ---- io for DemoScript ----

  consentDecided(info) {
    if (typeof window !== "undefined") window.FairscopeApp?.recordConsentDecision?.(info);
  }

  async callLocal(name, args) {
    if (!DEMO_ACTIONS.page.includes(name)) throw new Error(`The demo doesn't call ${name}.`);
    const action = this.actions.get(name);
    if (!action || action.effect !== "read") throw new Error(`${name} is not one of this page's reads.`);
    validateData(action.inputSchema, args);
    return action.execute(args);
  }

  async callPartner(partner, name, args) {
    if (!(DEMO_ACTIONS[partner.key] || []).includes(name)) throw new Error(`The demo doesn't call ${name} on ${partner.label}.`);
    const client = new ActionBridgeClient(partner.bridge, partner.label);
    try {
      await client.connect(false);
      const catalog = await client.request("catalog");
      const entry = Array.isArray(catalog) ? catalog.find((d) => d && d.name === name) : null;
      if (!entry) throw new Error(`${partner.label} does not share ${name} with this site.`);
      if (entry.effect !== "read") throw new Error(`${name} on ${partner.label} is not a read, so the demo won't call it.`);
      validateData(entry.inputSchema, args);
      return await client.request("execute", { name, args, requestId: `demo:${name}:${Date.now()}`, slyData: {} });
    } finally {
      client.dispose();
    }
  }

  emit(event) {
    const item = document.createElement("li");
    item.className = `demo-step demo-step--${event.kind}${event.status ? ` is-${event.status}` : ""}`;
    if (event.kind === "visitor") {
      item.append(this.who("Visitor (scripted)"), this.text(event.text));
    } else if (event.kind === "say") {
      item.append(this.who("Assistant (scripted, no model)"), this.text(event.text));
    } else if (event.kind === "tool") {
      const head = document.createElement("p");
      head.className = "demo-tool";
      const code = document.createElement("code");
      code.textContent = event.action;
      head.append(`${event.where === "page" ? "Tool on this page" : `Partner call to ${event.label} (${event.origin})`}: `, code);
      item.append(head, this.text(event.summary));
    } else if (event.kind === "summary") {
      item.append(this.who("Summary (written by this page's code from the results above, not by a model)"));
      const list = document.createElement("ul");
      for (const line of event.lines) {
        const li = document.createElement("li");
        li.textContent = line;
        list.append(li);
      }
      item.append(list);
      if (event.links.length) {
        const links = document.createElement("p");
        links.className = "demo-links";
        links.append("Sources: ");
        event.links.forEach((link, index) => {
          if (index) links.append(" · ");
          const a = document.createElement("a");
          a.href = link.url;
          a.rel = "noopener";
          a.target = "_blank";
          a.textContent = link.label;
          links.append(a);
        });
        item.append(links);
      }
      const next = document.createElement("p");
      next.className = "demo-next";
      next.textContent = "With your own model key, the assistant below does this live: it chooses the steps itself and asks each partner's own agent, after the same consent cards.";
      item.append(next);
    }
    this.log.append(item);
    item.scrollIntoView({ block: "nearest" });
  }

  consent(card) {
    return new Promise((resolve) => {
      const item = document.createElement("li");
      item.className = "demo-step demo-consent";
      item.setAttribute("role", "group");
      const title = document.createElement("p");
      title.className = "demo-consent__title";
      title.id = `demo-consent-${this.log.children.length}`;
      title.textContent = `Ask ${card.partner.label} (${new URL(card.partner.bridge).origin})?`;
      title.tabIndex = -1;
      item.setAttribute("aria-labelledby", title.id);
      const who = this.text(`Run by ${card.partner.owner}. It will run its shared read "${card.action}". ${card.note}`);
      const details = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = "Exactly what will be sent";
      const pre = document.createElement("pre");
      pre.textContent = card.requestText;
      details.append(summary, pre);
      const allow = this.buttonEl("Allow", "btn btn-primary");
      const decline = this.buttonEl("Decline", "btn btn-ghost");
      const done = (answer) => {
        allow.disabled = true;
        decline.disabled = true;
        item.classList.add(answer ? "is-allowed" : "is-declined");
        const said = this.text(answer ? "You allowed this call." : "You declined this call.");
        item.append(said);
        resolve(answer);
      };
      allow.addEventListener("click", () => done(true));
      decline.addEventListener("click", () => done(false));
      const actions = document.createElement("div");
      actions.className = "demo-actions";
      actions.append(allow, decline);
      item.append(title, who, details, actions);
      this.log.append(item);
      item.scrollIntoView({ block: "nearest" });
      title.focus();
    });
  }

  pick({ question, choices }) {
    return new Promise((resolve) => {
      const item = document.createElement("li");
      item.className = "demo-step demo-pick";
      item.setAttribute("role", "group");
      const title = document.createElement("p");
      title.className = "demo-consent__title";
      title.id = `demo-pick-${this.log.children.length}`;
      title.textContent = question;
      title.tabIndex = -1;
      item.setAttribute("aria-labelledby", title.id);
      item.append(title, this.text("Picking one sends its id and name to Counterparty Check."));
      const buttons = [];
      const done = (choice) => {
        for (const b of buttons) b.disabled = true;
        item.append(this.text(choice ? `You picked ${choice.name}.` : "You picked none."));
        resolve(choice);
      };
      const list = document.createElement("div");
      list.className = "demo-choices";
      for (const choice of choices) {
        const b = this.buttonEl(String(choice.title || choice.name).slice(0, 80), "btn btn-secondary demo-choice");
        if (choice.descriptor) b.title = String(choice.descriptor).slice(0, 200);
        const small = document.createElement("small");
        const about = String(choice.descriptor || "");
        small.textContent = about.length > 140 ? `${about.slice(0, 140).replace(/\s+\S*$/, "")}…` : about;
        b.append(small);
        b.addEventListener("click", () => done(choice));
        buttons.push(b);
        list.append(b);
      }
      const skip = this.buttonEl("Don't look it up", "btn btn-ghost");
      skip.addEventListener("click", () => done(null));
      buttons.push(skip);
      list.append(skip);
      item.append(list);
      this.log.append(item);
      item.scrollIntoView({ block: "nearest" });
      title.focus();
    });
  }

  // ---- small DOM helpers ----

  who(label) {
    const p = document.createElement("p");
    p.className = "demo-who";
    p.textContent = label;
    return p;
  }

  text(value) {
    const p = document.createElement("p");
    p.textContent = value;
    return p;
  }

  buttonEl(label, className) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = className;
    b.textContent = label;
    return b;
  }
}

// Boot only in a browser. Node tests can import this file safely.
if (typeof window !== "undefined" && typeof document !== "undefined") {
  const root = document.querySelector("#no-key-demo");
  if (root) {
    const label = root.querySelector("#demo-label");
    if (label) label.textContent = DEMO_LABEL;
    new NoKeyDemo(root).start();
  }
}
