/* Shared UI for explaining a subtitle or a selection. The API key stays on the server. */
(() => {
  const instances = new WeakMap();
  function attach(container, { getCue, getVideo, request }) {
    instances.get(container)?.dispose();
    const controls = container.querySelector("[data-subtitle-controls]");
    const textPair = container.querySelector("[data-subtitle-text-pair]");
    const makeButton = (text, attribute) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = text;
      button.setAttribute(attribute, "true");
      return button;
    };
    const explain = makeButton("Explain", "data-subtitle-explain");
    explain.title = "Explain this subtitle with AI";
    explain.disabled = true;
    // "On" (shown in yellow) while its explanation panel is open.
    explain.setAttribute("aria-expanded", "false");
    controls.appendChild(explain);
    const selectionButton = makeButton("Explain selection", "data-explain-selection");
    selectionButton.hidden = true;
    container.appendChild(selectionButton);
    const panel = document.createElement("section");
    panel.dataset.subtitleExplanation = "true";
    panel.setAttribute("role", "region");
    panel.setAttribute("aria-label", "AI subtitle explanation");
    panel.hidden = true;
    const header = document.createElement("div");
    header.className = "explanation-header";
    const title = document.createElement("strong");
    title.textContent = "AI explanation";
    const close = makeButton("×", "data-explanation-close");
    close.setAttribute("aria-label", "Close explanation");
    header.append(title, close);
    const quote = document.createElement("blockquote");
    const body = document.createElement("div");
    body.className = "explanation-body";
    body.setAttribute("role", "status");
    body.setAttribute("aria-live", "polite");
    const retry = makeButton("Try again", "data-explanation-retry");
    retry.hidden = true;
    const note = document.createElement("small");
    note.textContent = "AI can make mistakes. Subtitle text is sent to OpenAI when you explain it.";
    panel.append(header, quote, body, retry, note);
    container.appendChild(panel);
    let selected = null;
    let lastInput = null;
    let version = 0;
    let cueId = null;

    // Preserve the browser's selection and keep player/drag shortcuts out of the panel.
    for (const element of [explain, selectionButton, panel]) {
      for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "keydown", "keyup", "wheel"]) {
        element.addEventListener(type, (event) => event.stopPropagation());
      }
    }
    selectionButton.addEventListener("mousedown", (event) => event.preventDefault());

    function closePanel(focus = false) {
      version++;
      panel.hidden = true;
      explain.setAttribute("aria-expanded", "false");
      body.textContent = "";
      lastInput = null;
      if (focus && !explain.disabled) explain.focus();
    }

    function captureSelection() {
      const selection = window.getSelection();
      const cue = getCue();
      if (!cue || !selection || selection.isCollapsed || !selection.rangeCount ||
          !textPair.contains(selection.anchorNode) || !textPair.contains(selection.focusNode)) {
        selected = null;
        selectionButton.hidden = true;
        return;
      }
      const text = selection.toString().trim();
      // A selection must belong to one language, not cross both subtitle lines.
      const line = [...textPair.children].find((node) => node.contains(selection.anchorNode) && node.contains(selection.focusNode));
      if (!text || !line || text.length > 2000) {
        selected = null;
        selectionButton.hidden = true;
        return;
      }
      selected = { ...cue, selectedText: text };
      getVideo()?.pause();
      const rect = selection.getRangeAt(0).getBoundingClientRect();
      const bounds = container.getBoundingClientRect();
      selectionButton.hidden = false;
      selectionButton.style.left = `${Math.max(0, Math.min(rect.left - bounds.left, bounds.width - selectionButton.offsetWidth))}px`;
      selectionButton.style.top = `${Math.max(0, rect.top - bounds.top - selectionButton.offsetHeight - 4)}px`;
    }

    async function show(input) {
      if (!input) return;
      const currentVersion = ++version;
      lastInput = input;
      getVideo()?.pause();
      selectionButton.hidden = true;
      panel.hidden = false;
      explain.setAttribute("aria-expanded", "true");
      quote.textContent = input.selectedText || input.originalText;
      body.textContent = "Explaining…";
      body.setAttribute("aria-busy", "true");
      retry.hidden = true;
      panel.dataset.below = String(container.getBoundingClientRect().top < 300);
      close.focus({ preventScroll: true });
      try {
        const result = await request({
          action: "explainSubtitle", videoId: input.videoId, cueId: input.cueId,
          time: input.startTime, selectedText: input.selectedText || "",
        });
        if (currentVersion !== version || !container.isConnected) return;
        if (result?.error || !result?.explanation) throw new Error(result?.error || "Couldn’t explain this subtitle. Please try again.");
        body.textContent = result.explanation;
      } catch (error) {
        if (currentVersion !== version || !container.isConnected) return;
        body.textContent = error.message || "Couldn’t explain this subtitle. Please try again.";
        retry.hidden = false;
      } finally {
        if (currentVersion === version) body.setAttribute("aria-busy", "false");
      }
    }
    explain.addEventListener("click", () => show(getCue()));
    selectionButton.addEventListener("click", () => show(selected));
    retry.addEventListener("click", () => show(lastInput));
    close.addEventListener("click", () => closePanel(true));
    panel.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { event.preventDefault(); closePanel(true); }
    });
    document.addEventListener("selectionchange", captureSelection);
    const instance = {
      update(cue) {
        explain.disabled = !cue;
        if (cueId !== cue?.cueId) {
          cueId = cue?.cueId;
          selected = null;
          selectionButton.hidden = true;
          closePanel();
        }
      },
      dispose() {
        version++;
        document.removeEventListener("selectionchange", captureSelection);
        explain.remove(); selectionButton.remove(); panel.remove();
        instances.delete(container);
      },
    };
    instances.set(container, instance);
  }
  globalThis.LingonExplanations = {
    attach,
    update: (container, cue) => instances.get(container)?.update(cue),
    dispose: (container) => instances.get(container)?.dispose(),
  };
})();
