/* Edusentia password visibility: visual-only, no password value storage or transmission. */
(() => {
  "use strict";
  const eye = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M2.1 12s3.6-7 9.9-7 9.9 7 9.9 7-3.6 7-9.9 7S2.1 12 2.1 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  const eyeOff = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m3 3 18 18"/><path d="M10.6 5.1C11.1 5 11.5 5 12 5c6.3 0 9.9 7 9.9 7a17.8 17.8 0 0 1-3.4 4.3M6.1 6.1A18 18 0 0 0 2.1 12s3.6 7 9.9 7c1.6 0 3-.4 4.3-1"/><path d="M10.1 10.1a3 3 0 0 0 3.8 3.8"/></svg>';
  let generatedIds = 0;
  function paint(button, input) {
    const shown = input.type === "text";
    const description = button.dataset.edsPasswordDescription ||
      (/confirm/i.test(String(input.id || "") + " " + String(input.name || "")) ? "confirmation password" : "password");
    button.innerHTML = shown ? eyeOff : eye;
    button.setAttribute("aria-label", (shown ? "Hide " : "Show ") + description);
    button.setAttribute("aria-pressed", shown ? "true" : "false");
    button.setAttribute("title", shown ? "Hide password" : "Show password");
  }
  function enhance(input) {
    if (input.type !== "password" || input.dataset.edsPasswordVisibility === "1" ||
        input.closest(".password-wrap, .eds-password-reveal-wrap") || !input.parentNode) return;
    const wrap = document.createElement("span");
    wrap.className = "eds-password-reveal-wrap";
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    input.dataset.edsPasswordVisibility = "1";
    if (!input.id) input.id = "eds-password-reveal-input-" + (++generatedIds);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "eds-password-reveal-button";
    button.setAttribute("aria-controls", input.id);
    paint(button, input);
    button.addEventListener("click", () => {
      input.type = input.type === "password" ? "text" : "password";
      paint(button, input);
    });
    wrap.appendChild(button);
  }
  function decorateExisting(button) {
    if (button.dataset.edsPasswordIcon === "1") return;
    const wrap = button.closest(".password-wrap");
    const input = wrap && wrap.querySelector("input");
    if (!input) return;
    button.dataset.edsPasswordDescription =
      (button.getAttribute("aria-label") || "Show password").replace(/^(show|hide)\s+/i, "");
    button.dataset.edsPasswordIcon = "1";
    button.setAttribute("aria-controls", input.id);
    paint(button, input);
  }
  function scan(node) {
    if (!node || node.nodeType !== 1) return;
    if (node.matches('input[type="password"]')) enhance(node);
    if (node.matches(".password-wrap .password-toggle")) decorateExisting(node);
    node.querySelectorAll('input[type="password"]').forEach(enhance);
    node.querySelectorAll(".password-wrap .password-toggle").forEach(decorateExisting);
  }
  function start() {
    scan(document.documentElement);
    // Existing school-login buttons retain their own handlers; refresh only their icon after a click.
    document.addEventListener("click", (event) => {
      const button = event.target.closest && event.target.closest(".password-wrap .password-toggle");
      if (!button) return;
      const wrap = button.closest(".password-wrap");
      const input = wrap && wrap.querySelector("input");
      if (input) paint(button, input);
    });
    new MutationObserver((records) => {
      for (const record of records) for (const node of record.addedNodes) scan(node);
    }).observe(document.documentElement, {childList: true, subtree: true});
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, {once: true});
  else start();
})();
