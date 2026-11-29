// 2D spatial navigation (keyboard / D-Pad) + HTML5 Gamepad API + 10-foot / TV mode
// Supports PS5 DualSense, Xbox controller, keyboard and touch / desktop interfaces.

const FOCUSABLE_SELECTOR = [
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "a[href]",
  "[tabindex='0']:not([disabled])",
].join(", ");

const DIRECTION_KEYS = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

const TV_MODE_STORAGE_KEY = "utl_tv_mode";

function isVisibleCandidate(el) {
  if (!el || el.disabled || el.getAttribute("aria-disabled") === "true") return false;
  if (el.closest("[hidden], [inert]")) return false;
  if (typeof el.checkVisibility === "function") {
    return el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true });
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function getFocusableCandidates(root = document) {
  return Array.from(root.querySelectorAll(FOCUSABLE_SELECTOR)).filter(isVisibleCandidate);
}

/**
 * Geometric selection of the next element following the spatial-navigation rules:
 * - filter by edges (not centers) with a 2px tolerance for subpixel rounding,
 * - candidates overlapping on the perpendicular axis take precedence,
 * - fallback scoring `gap + 2.5 * perpOffset`,
 * - if there is no candidate in that direction, returns `null` (the browser then scrolls by itself).
 */
export function findSpatialCandidate(currentEl, direction, root = document) {
  const candidates = getFocusableCandidates(root);
  if (candidates.length === 0) return null;

  if (!currentEl || !candidates.includes(currentEl)) {
    return candidates[0];
  }

  const cur = currentEl.getBoundingClientRect();
  const curCx = cur.left + cur.width / 2;
  const curCy = cur.top + cur.height / 2;
  const tolerance = 2;

  const aligned = [];
  const fallback = [];

  for (const el of candidates) {
    if (el === currentEl) continue;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    let inDirection = false;
    let gap = 0;
    let perpOverlap = false;
    let perpOffset = 0;

    if (direction === "right") {
      inDirection = rect.left >= cur.right - tolerance;
      gap = Math.max(0, rect.left - cur.right);
      perpOverlap = rect.bottom > cur.top && rect.top < cur.bottom;
      perpOffset = Math.abs(cy - curCy);
    } else if (direction === "left") {
      inDirection = rect.right <= cur.left + tolerance;
      gap = Math.max(0, cur.left - rect.right);
      perpOverlap = rect.bottom > cur.top && rect.top < cur.bottom;
      perpOffset = Math.abs(cy - curCy);
    } else if (direction === "down") {
      inDirection = rect.top >= cur.bottom - tolerance;
      gap = Math.max(0, rect.top - cur.bottom);
      perpOverlap = rect.right > cur.left && rect.left < cur.right;
      perpOffset = Math.abs(cx - curCx);
    } else if (direction === "up") {
      inDirection = rect.bottom <= cur.top + tolerance;
      gap = Math.max(0, cur.top - rect.bottom);
      perpOverlap = rect.right > cur.left && rect.left < cur.right;
      perpOffset = Math.abs(cx - curCx);
    }

    if (!inDirection) continue;
    if (perpOverlap) {
      aligned.push({ el, gap, perpOffset });
    } else {
      fallback.push({ el, score: gap + 2.5 * perpOffset });
    }
  }

  if (aligned.length > 0) {
    aligned.sort((a, b) => (a.gap - b.gap) || (a.perpOffset - b.perpOffset));
    return aligned[0].el;
  }
  if (fallback.length > 0) {
    fallback.sort((a, b) => a.score - b.score);
    return fallback[0].el;
  }
  return null;
}

export function initGamepadAndTvNavigation() {
  const tvBtn = document.getElementById("btn-tv-mode");
  const gpBadge = document.getElementById("gamepad-status");

  let userExplicitTvPref = null;
  try {
    const saved = localStorage.getItem(TV_MODE_STORAGE_KEY);
    if (saved === "1") userExplicitTvPref = true;
    else if (saved === "0") userExplicitTvPref = false;
  } catch {
    // ignore storage errors
  }

  function applyTvMode(enabled, persist = true) {
    document.body.classList.toggle("tv-mode", Boolean(enabled));
    if (tvBtn) {
      tvBtn.setAttribute("aria-pressed", enabled ? "true" : "false");
      tvBtn.textContent = enabled ? "10-Foot / TV Mode: ON" : "10-Foot / TV Mode";
    }
    if (persist) {
      userExplicitTvPref = Boolean(enabled);
      try {
        localStorage.setItem(TV_MODE_STORAGE_KEY, enabled ? "1" : "0");
      } catch {
        // ignore storage errors
      }
    }
  }

  if (userExplicitTvPref === true) {
    applyTvMode(true, false);
  } else {
    applyTvMode(false, false);
  }

  tvBtn?.addEventListener("click", () => {
    const next = !document.body.classList.contains("tv-mode");
    applyTvMode(next, true);
  });

  function moveFocus(direction) {
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const next = findSpatialCandidate(active, direction, document);
    if (!next) return false;
    next.focus({ preventScroll: false });
    next.scrollIntoView({ block: "nearest", inline: "nearest" });
    return true;
  }

  // Optional non-blocking WS telemetry bridge when running locally with bridge server
  let telemetryWs = null;
  function tryConnectTelemetryWs() {
    if (typeof WebSocket === "undefined") return;
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const host = location.hostname || "127.0.0.1";
    if (!["localhost", "127.0.0.1", ""].includes(location.hostname)) return;
    const wsPort = location.port === "8787" ? location.port : "8787";
    try {
      const ws = new WebSocket(`${proto}//${host || "127.0.0.1"}:${wsPort}/ws`);
      ws.addEventListener("open", () => {
        telemetryWs = ws;
      });
      ws.addEventListener("close", () => {
        if (telemetryWs === ws) telemetryWs = null;
      });
      ws.addEventListener("error", () => {
        if (telemetryWs === ws) telemetryWs = null;
      });
    } catch {
      // fail silently when bridge is not started
    }
  }
  tryConnectTelemetryWs();

  function emitGamepadTelemetry(button, direction) {
    if (!telemetryWs || telemetryWs.readyState !== WebSocket.OPEN) return;
    try {
      telemetryWs.send(
        JSON.stringify({
          type: "gamepad_event",
          platform: "web",
          button,
          direction,
        })
      );
    } catch {
      // ignore
    }
  }

  // Keyboard spatial navigation in TV mode (preserves native scrolling & editable inputs)
  document.addEventListener("keydown", (e) => {
    if (!document.body.classList.contains("tv-mode")) return;
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;

    const direction = DIRECTION_KEYS[e.key];
    if (!direction) return;

    const path = typeof e.composedPath === "function" ? e.composedPath() : [e.target];
    const innermost = path[0];
    if (
      innermost instanceof Element &&
      innermost.matches(":read-write, select, input[type='range'], [role='slider']")
    ) {
      return;
    }

    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (active && !active.matches(FOCUSABLE_SELECTOR)) {
      const first = getFocusableCandidates(document)[0];
      if (first) {
        e.preventDefault();
        first.focus();
        first.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
      return;
    }

    if (moveFocus(direction)) {
      e.preventDefault();
    }
  });

  function activateFocusedControl() {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || active === document.body) {
      const first = getFocusableCandidates(document)[0];
      first?.focus();
      first?.scrollIntoView({ block: "nearest", inline: "nearest" });
      return;
    }
    if (active instanceof HTMLSelectElement) {
      if (active.options.length > 0) {
        active.selectedIndex = (active.selectedIndex + 1) % active.options.length;
        active.dispatchEvent(new Event("change", { bubbles: true }));
      }
      return;
    }
    if (active instanceof HTMLInputElement && active.type !== "checkbox" && active.type !== "radio" && active.type !== "submit" && active.type !== "button") {
      active.focus();
      return;
    }
    if (active instanceof HTMLTextAreaElement) {
      active.focus();
      return;
    }
    active.click();
  }

  function handleBackButton() {
    const openDialog = document.querySelector("dialog[open]");
    if (openDialog && typeof openDialog.close === "function") {
      openDialog.close();
      return;
    }
    const active = document.activeElement;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || active instanceof HTMLSelectElement) {
      active.blur();
    }
    const topTarget = document.getElementById("btn-tv-mode") || document.getElementById("btn-auth");
    if (topTarget) {
      topTarget.focus();
      topTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  function updateGamepadBadge() {
    if (!gpBadge) return;
    const pads = typeof navigator.getGamepads === "function"
      ? Array.from(navigator.getGamepads()).filter(Boolean)
      : [];
    if (pads.length === 0) {
      gpBadge.textContent = "Gamepad: Not Connected";
      gpBadge.className = "badge";
    } else {
      const primary = pads[0].id || "Controller";
      const shortName = primary.length > 28 ? `${primary.slice(0, 28)}…` : primary;
      gpBadge.textContent = `Gamepad: ${shortName}`;
      gpBadge.className = "badge ok";
    }
  }

  let rafId = null;
  let lastDirTime = 0;
  let lastDir = null;
  const prevButtons = new Map();

  function pollGamepads(now) {
    const pads = typeof navigator.getGamepads === "function"
      ? Array.from(navigator.getGamepads()).filter(Boolean)
      : [];

    if (pads.length === 0) {
      rafId = null;
      return;
    }

    const pad = pads[0];
    const buttons = pad.buttons || [];
    const axes = pad.axes || [];

    // 1. Direction (D-pad 12..15 or Left Stick axes[0], axes[1])
    let dir = null;
    if (buttons[12]?.pressed || (axes[1] !== undefined && axes[1] < -0.55)) dir = "up";
    else if (buttons[13]?.pressed || (axes[1] !== undefined && axes[1] > 0.55)) dir = "down";
    else if (buttons[14]?.pressed || (axes[0] !== undefined && axes[0] < -0.55)) dir = "left";
    else if (buttons[15]?.pressed || (axes[0] !== undefined && axes[0] > 0.55)) dir = "right";

    if (dir) {
      if (dir !== lastDir || now - lastDirTime >= 210) {
        moveFocus(dir);
        emitGamepadTelemetry(null, dir);
        lastDir = dir;
        lastDirTime = now;
      }
    } else {
      lastDir = null;
    }

    // 2. Right Stick vertical scroll (axes[3])
    if (axes[3] !== undefined && Math.abs(axes[3]) > 0.25) {
      window.scrollBy({ top: axes[3] * 14, behavior: "auto" });
    }

    // 3. Rising-edge action buttons
    const prev = prevButtons.get(pad.index) || [];
    const pressedNow = (idx) => Boolean(buttons[idx]?.pressed) && !prev[idx];

    if (pressedNow(0)) {
      activateFocusedControl();
      emitGamepadTelemetry("A/Cross", null);
    }
    if (pressedNow(1)) {
      handleBackButton();
      emitGamepadTelemetry("B/Circle", null);
    }
    if (pressedNow(2)) {
      document.getElementById("btn-auth")?.click();
      emitGamepadTelemetry("X/Square", null);
    }
    if (pressedNow(3)) {
      document.getElementById("btn-translate-submit")?.click();
      emitGamepadTelemetry("Y/Triangle", null);
    }
    if (pressedNow(9)) {
      tvBtn?.click();
      emitGamepadTelemetry("Start/Options", null);
    }

    prevButtons.set(
      pad.index,
      buttons.map((b) => Boolean(b?.pressed))
    );

    rafId = requestAnimationFrame(pollGamepads);
  }

  function ensurePolling() {
    updateGamepadBadge();
    const pads = typeof navigator.getGamepads === "function"
      ? Array.from(navigator.getGamepads()).filter(Boolean)
      : [];
    if (pads.length > 0 && rafId === null) {
      rafId = requestAnimationFrame(pollGamepads);
    }
  }

  window.addEventListener("gamepadconnected", () => {
    if (userExplicitTvPref === null) {
      applyTvMode(true, false);
    }
    ensurePolling();
  });

  window.addEventListener("gamepaddisconnected", () => {
    updateGamepadBadge();
  });

  updateGamepadBadge();
  ensurePolling();
}
