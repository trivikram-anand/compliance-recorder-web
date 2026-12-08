(() => {
  "use strict";

  // =========================================================================
  // CONFIGURATION: Replace with your Zoom App Marketplace OAuth Client ID.
  // Register this exact page URL (e.g., https://<your-app>.azurestaticapps.net/try.html
  // or http://localhost:8000/try.html) as the OAuth Redirect URL in Zoom.
  // =========================================================================
  const ZOOM_CONFIG = {
    clientId: "YOUR_ZOOM_CLIENT_ID",
    authorizeUrl: "https://zoom.us/oauth/authorize",
    redirectUri: window.location.origin + window.location.pathname
  };

  const STORAGE_KEYS = {
    codeVerifier: "zoom_pkce_code_verifier",
    oauthState: "zoom_oauth_state",
    userEmail: "zoom_connect_email"
  };

  // --- PKCE & Crypto Helpers ---

  function base64UrlEncode(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary)
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  }

  function generateRandomString(byteLength = 48) {
    const buffer = new Uint8Array(byteLength);
    window.crypto.getRandomValues(buffer);
    return base64UrlEncode(buffer);
  }

  async function generateCodeChallenge(verifier) {
    const encoder = new TextEncoder();
    const data = encoder.encode(verifier);
    const digest = await window.crypto.subtle.digest("SHA-256", data);
    return base64UrlEncode(digest);
  }

  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  // --- UI Helpers ---

  function showConnectError(message) {
    const el = document.getElementById("connectMessage");
    if (!el) return;
    el.textContent = message;
    el.classList.remove("hidden");
  }

  function clearConnectError() {
    const el = document.getElementById("connectMessage");
    if (!el) return;
    el.textContent = "";
    el.classList.add("hidden");
  }

  function renderBanner(type, htmlContent) {
    const banner = document.getElementById("oauthBanner");
    if (!banner) return;
    banner.className = `banner banner-${type}`;
    banner.innerHTML = htmlContent;
  }

  function bindCopyButtons() {
    document.querySelectorAll(".btn-copy").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const value = btn.getAttribute("data-copy") || "";
        try {
          await navigator.clipboard.writeText(value);
          const original = btn.textContent;
          btn.textContent = "Copied";
          setTimeout(() => {
            btn.textContent = original;
          }, 1500);
        } catch {
          btn.textContent = "Select & Copy";
        }
      });
    });
  }

  // --- OAuth Callback Handler (?code=... or ?error=...) ---

  function handleOAuthCallback() {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const returnedState = params.get("state");
    const error = params.get("error");
    const errorDescription = params.get("error_description");

    if (error) {
      renderBanner(
        "error",
        `<strong>Zoom connection failed:</strong> ${escapeHtml(error)}` +
          (errorDescription ? ` (${escapeHtml(errorDescription)})` : "")
      );
      window.history.replaceState({}, document.title, window.location.pathname);
      return;
    }

    if (code) {
      const savedState = sessionStorage.getItem(STORAGE_KEYS.oauthState);
      const savedVerifier = sessionStorage.getItem(STORAGE_KEYS.codeVerifier);
      const savedEmail = sessionStorage.getItem(STORAGE_KEYS.userEmail);

      // Restore email field for convenience
      const emailInput = document.getElementById("connectEmail");
      if (emailInput && savedEmail) {
        emailInput.value = savedEmail;
      }

      if (savedState && returnedState && savedState !== returnedState) {
        renderBanner(
          "error",
          "<strong>Security check failed:</strong> OAuth state mismatch. Please click Connect Zoom again."
        );
        window.history.replaceState({}, document.title, window.location.pathname);
        return;
      }

      let bannerHtml = `
        <div><strong>Zoom connected</strong>${savedEmail ? ` (${escapeHtml(savedEmail)})` : ""}. Your authorization code has been captured for bot testing:</div>
        <div class="code-box">
          <span><strong>code:</strong> ${escapeHtml(code)}</span>
          <button type="button" class="btn-copy" data-copy="${escapeHtml(code)}">Copy</button>
        </div>
      `;

      if (savedVerifier) {
        bannerHtml += `
          <div class="code-box">
            <span><strong>code_verifier (PKCE):</strong> ${escapeHtml(savedVerifier)}</span>
            <button type="button" class="btn-copy" data-copy="${escapeHtml(savedVerifier)}">Copy</button>
          </div>
        `;
      }

      renderBanner("success", bannerHtml);
      bindCopyButtons();

      // Remove sensitive query params from browser address bar
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }

  // --- Step 1: Connect Zoom Handler ---

  function initConnectForm() {
    const form = document.getElementById("connectZoomForm");
    if (!form) return;

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearConnectError();

      const email = document.getElementById("connectEmail").value.trim();
      const accessCode = document.getElementById("connectAccessCode").value.trim();

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showConnectError("Please enter a valid email address.");
        return;
      }

      if (!accessCode) {
        showConnectError("Please enter the access code from the test plan.");
        return;
      }

      if (!window.crypto || !window.crypto.subtle) {
        showConnectError(
          "Web Crypto API is unavailable. Serve this page over HTTPS (Azure) or http://localhost instead of file://."
        );
        return;
      }

      if (!ZOOM_CONFIG.clientId || ZOOM_CONFIG.clientId === "YOUR_ZOOM_CLIENT_ID") {
        renderBanner(
          "warning",
          "<strong>Configuration required:</strong> Replace <code>YOUR_ZOOM_CLIENT_ID</code> in <code>app.js</code> with your Zoom App Marketplace Client ID before connecting."
        );
        return;
      }

      try {
        const codeVerifier = generateRandomString(48);
        const codeChallenge = await generateCodeChallenge(codeVerifier);
        const state = generateRandomString(24);

        sessionStorage.setItem(STORAGE_KEYS.codeVerifier, codeVerifier);
        sessionStorage.setItem(STORAGE_KEYS.oauthState, state);
        sessionStorage.setItem(STORAGE_KEYS.userEmail, email);

        const authParams = new URLSearchParams({
          response_type: "code",
          client_id: ZOOM_CONFIG.clientId,
          redirect_uri: ZOOM_CONFIG.redirectUri,
          code_challenge: codeChallenge,
          code_challenge_method: "S256",
          state: state
        });

        window.location.href = `${ZOOM_CONFIG.authorizeUrl}?${authParams.toString()}`;
      } catch (err) {
        showConnectError("Unable to initialize Zoom OAuth PKCE flow: " + err.message);
      }
    });
  }

  // --- Step 2: Dummy Send Compliance Recorder Handler ---

  function initDummySendBotForm() {
    const sendBtn = document.getElementById("sendBotBtn");
    const sendForm = document.getElementById("sendBotForm");
    const notice = document.getElementById("sendBotNotice");

    const showDummyNotice = (event) => {
      event.preventDefault();
      if (notice) {
        notice.textContent = "Bot dispatch disabled in static preview mode.";
        notice.classList.remove("hidden");
      }
    };

    if (sendBtn) {
      sendBtn.addEventListener("click", showDummyNotice);
    }
    if (sendForm) {
      sendForm.addEventListener("submit", showDummyNotice);
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    handleOAuthCallback();
    initConnectForm();
    initDummySendBotForm();
  });
})();