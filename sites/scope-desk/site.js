// Mounts the official cognizant-ai-labs/agentic-web browser runtime inside Scope Desk.
// Modeled directly on skills/agentify-website/templates/site.js.

/**
 * Boots the browser runtime in #assistant-section, preserving deterministic page tools,
 * confirmation dialogs for irreversible SOW exports, and cross-origin consent cards.
 */
export class AssistantMount {
  static GREETING =
    "I can read your project brief, run deterministic scope & clause audits, draft a counter-proposal, get a second opinion on clauses from ContractLens, look up your client's public records on Counterparty Check, or ask Rate Desk and Clause Guard (each with your permission), and lock a sealed Statement of Work.";

  static DIALOGS = {
    lock_approved_scope: {
      title: "Lock approved scope and export SOW?",
      sentence:
        "ScopeGuard will lock the current audit summary, seal it with a SHA-256 integrity receipt, and download scopeguard-sow.md to your device.",
      confirm: "Lock & download SOW",
      decline: "Keep editing",
    },
  };

  /**
   * Boot the runtime and report connection status in #assistant-status.
   *
   * :return: The runtime engine, or null if boot failed.
   */
  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;

      const needsKey = AssistantMount.needsKey(booted.engine);
      if (status) {
        status.textContent = needsKey
          ? "Assistant ready — add your BYOK or Mozilla Otari key in AI model settings below to chat, or play the scripted no-key demo above."
          : "Assistant connected to this page.";
      }
      if (!needsKey) {
        AssistantMount.greet();
      }
      return booted.engine;
    } catch (error) {
      if (status) {
        status.textContent =
          "The assistant could not load. You can still use the deterministic ScopeGuard audit directly above.";
      }
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  static needsKey(engine) {
    return (
      !engine.mockLLM &&
      !engine.publisherFundedLLM &&
      (!engine.byokKey || engine.byokKey === "demo")
    );
  }

  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  static async review(items) {
    let confirmed = false;
    const pageOrigin = new URL(document.URL).origin;
    if (items.length > 1) {
      for (const item of items) {
        if (
          item.origin === pageOrigin &&
          Object.hasOwn(AssistantMount.DIALOGS, item.action)
        ) {
          throw new Error(
            `Nothing ran. "${AssistantMount.DIALOGS[item.action].confirm}" needs its own confirmation, so ask the assistant to do that on its own.`
          );
        }
      }
    }
    const own = items.length === 1 && items[0].origin === pageOrigin;
    if (own && Object.hasOwn(AssistantMount.DIALOGS, items[0].action)) {
      const content = AssistantMount.dialogContent(items[0]);
      if (content.refusal) {
        throw new Error(content.refusal);
      }
      confirmed = await new Promise(
        AssistantMount.openDialog.bind(null, content)
      );
    } else {
      confirmed = await AssistantMount.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  static async consent(info) {
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    // The runtime answers "allow", "always" or "decline", and its card shows
    // info.requestText. A call to a partner the visitor chose "Always allow" for gets no
    // card, so it isn't logged again.
    try {
      window.ScopeGuardApp?.recordConsentDecision?.({
        source: "assistant",
        peerOrigin: info?.peerOrigin,
        peerLabel: info?.peerLabel,
        decision,
        requestText: info?.requestText,
      });
    } catch (error) {
      console.error("Could not log the consent decision", error);
    }
    AssistantMount.keepFocusInChat();
    return decision;
  }

  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (!title) {
      return;
    }
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) {
      return;
    }
    title.tabIndex = -1;
    title.focus();
  }

  static dialogContent(item) {
    let details = {};
    try {
      details = AssistantMount.reviewDetails(item.action, item.arguments) || {};
    } catch (error) {
      console.error("Could not add details to the confirmation dialog", error);
    }
    return {
      ...AssistantMount.DIALOGS[item.action],
      details,
      refusal: details.refusal,
      exact: `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`,
    };
  }

  static reviewDetails(action) {
    if (action === "lock_approved_scope" && window.ScopeGuardApp) {
      const state = window.ScopeGuardApp.getWorkspaceState();
      // Audit the fields as they are now, as the lock itself does: the last audit may be
      // from before the assistant changed the brief.
      const audit = window.ScopeGuardApp.analyzeScopeAndClauses() || state.lastAudit;
      if (!audit) {
        return {
          Project: state.title || "Untitled Project",
          File: "scopeguard-sow.md (sealed with a SHA-256 receipt)",
          Note: "Audit will run automatically before export.",
        };
      }
      if (audit.scope.briefFit && audit.scope.briefFit.priced === false) {
        return { refusal: `Nothing to lock: ${audit.scope.briefFit.reason}` };
      }
      return {
        Project: audit.title || "Untitled Project",
        "Estimated Effort": `${audit.scope.estimatedHours.min}–${audit.scope.estimatedHours.max} hrs`,
        "Fair Fee (USD)": `$${Number(audit.scope.fairFeeUsd.likely).toLocaleString("en-US")} likely ($${Number(audit.scope.fairFeeUsd.min).toLocaleString("en-US")}–$${Number(audit.scope.fairFeeUsd.max).toLocaleString("en-US")})`,
        "Combined Risk": `${audit.combinedRisk}/100 (${audit.combinedLevel})`,
        File: "scopeguard-sow.md (sealed with a SHA-256 receipt)",
      };
    }
    return {};
  }

  static openDialog(content, resolve) {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "assistant-review-title");

    const heading = document.createElement("h2");
    heading.id = "assistant-review-title";
    heading.textContent = content.title;
    heading.tabIndex = -1;
    heading.autofocus = true;

    const sentence = document.createElement("p");
    sentence.textContent = content.sentence;
    dialog.append(heading, sentence);

    const exact = document.createElement("details");
    const exactLabel = document.createElement("summary");
    exactLabel.textContent = "Technical details";
    const exactText = document.createElement("pre");
    exactText.textContent = content.exact;
    exact.append(exactLabel, exactText);

    const entries = Object.entries(content.details);
    if (entries.length) {
      const list = document.createElement("dl");
      for (const [label, value] of entries) {
        const term = document.createElement("dt");
        term.textContent = label;
        const description = document.createElement("dd");
        description.textContent = String(value);
        list.append(term, description);
      }
      dialog.append(list);
    } else {
      exact.open = true;
    }

    const confirmButton = document.createElement("button");
    confirmButton.textContent = content.confirm;
    confirmButton.addEventListener(
      "click",
      dialog.close.bind(dialog, "confirm")
    );

    const declineButton = document.createElement("button");
    declineButton.className = "assistant-decline";
    declineButton.textContent = content.decline;
    declineButton.addEventListener(
      "click",
      dialog.close.bind(dialog, "decline")
    );

    dialog.addEventListener(
      "close",
      AssistantMount.finishDialog.bind(null, dialog, resolve)
    );
    dialog.append(exact, confirmButton, declineButton);
    document.body.append(dialog);
    dialog.showModal();
  }

  static finishDialog(dialog, resolve) {
    dialog.remove();
    resolve(dialog.returnValue === "confirm");
  }

  static keepFocusInChat() {
    if (
      document.activeElement === document.body ||
      document.activeElement === null
    ) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

// Boot only in a browser. Node tests can import this file safely.
if (typeof window !== "undefined") {
  await AssistantMount.start();
}
