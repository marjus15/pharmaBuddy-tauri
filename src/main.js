import {
  FORGOT_PASSWORD_MESSAGE,
  INACTIVE_PHARMACY_MESSAGE,
  LOGIN_CONFIG_MESSAGE,
  LOGIN_OFFLINE_MESSAGE,
  LOGIN_SERVER_MESSAGE,
  MANUAL_ENTRY_BARCODE,
  MANUAL_NAME_NOT_FOUND_MESSAGE,
  OFFLINE_MESSAGE,
  SIDE_EFFECTS_FALLBACK,
  SIDE_EFFECTS_TRUST_LINE,
  UNASSIGNED_PHARMACY_MESSAGE,
  UPDATE_NOTE,
  barcodeForManualName,
  basketCountLabel,
  basketExpandedId,
  basketSuggestionKind,
  cardFacts,
  cardMetaLine,
  chipFitWindowHeight,
  chipScrollerLock,
  chipViewportHeight,
  chooseExpandedId,
  clampWindowToWorkArea,
  collapsedSideEffectCountLabel,
  dosageFormLabel,
  formatScanClock,
  latestDrugId,
  normalizeScanInput,
  openCardAfterScan,
  panelMaxHeight,
  sharedChipBudget,
  soloChipBudget,
  loginErrorOnStartup,
  loginFailureMessage,
  reduceUpdateUi,
  reportStatusFor,
  excerptNeedsRicherSource,
  sideEffectBullets,
  sideEffectCountLabel,
  traceabilityLine,
  visibleRecommendation,
} from "./widget-logic.mjs";

const tauri = window.__TAURI__;
const invoke = tauri?.core?.invoke
  ? tauri.core.invoke.bind(tauri.core)
  : async () => {
      throw new Error("Tauri API unavailable");
    };
const listen = tauri?.event?.listen
  ? tauri.event.listen.bind(tauri.event)
  : async () => () => {};
const LogicalSize = tauri?.window?.LogicalSize;
const LogicalPosition = tauri?.window?.LogicalPosition;
const WINDOW = tauri?.window?.getCurrentWindow ? tauri.window.getCurrentWindow() : null;

// Sidebar column is 360px (CSS max 400). Width stays fixed so long names wrap
// inside the column instead of pushing the window: padding 24 + sidebar 360 + gap 14 + orb 250.
const SIDEBAR_WINDOW_MAX_WIDTH = 688;
const SIZES = {
  collapsed: { width: 250, height: 288 },
  collapsedNote: { width: 336, height: 324 },
  login: { width: 380, height: 460 },
  sidebar: { width: 648, height: 320 },
  report: { width: 340, height: 460 },
};

const WINDOW_LAYOUT_PADDING_Y = 24;

const ORB_STATES = ["state-idle", "state-thinking", "state-success", "state-error"];

const $ = (id) => document.getElementById(id);

const orb = $("orb");
const drugSidebar = $("drug-sidebar");
const basketBar = $("basket-bar");
const drugList = $("drug-list");
const manualEntryRow = $("manual-entry-row");
const manualNameInput = $("manual-name-input");
const sidebarLookupDetail = $("sidebar-lookup-detail");
const profileBadge = $("profile-badge");
const scanFallback = $("scan-fallback");
const orbScanDisplay = $("orb-scan-display");
const orbHookBuffer = $("orb-hook-buffer");
const activationOverlay = $("activation-overlay");
const activationKeyInput = $("activation-key-input");
const activationSubmitBtn = $("activation-submit-btn");
const activationError = $("activation-error");
const activationDesc = $("activation-desc");
const orbPharmacyName = $("orb-pharmacy-name");
const loginOverlay = $("login-overlay");
const loginForm = $("login-form");
const loginIdentifier = $("login-identifier");
const loginPassword = $("login-password");
const loginPasswordToggle = $("login-password-toggle");
const loginError = $("login-error");
const loginErrorText = $("login-error-text");
const loginForgot = $("login-forgot");
const loginForgotNote = $("login-forgot-note");
const loginForgotText = $("login-forgot-text");
const loginSubmit = $("login-submit");
const settingsButton = $("orb-settings-btn");
const settingsMenu = $("settings-menu");
const settingsPharmacy = $("settings-pharmacy");
const settingsEmail = $("settings-email");
const logoutButton = $("logout-btn");
const settingsLogoutSep = $("settings-logout-sep");
const logoutConfirm = $("logout-confirm");
const logoutCancel = $("logout-cancel");
const logoutConfirmButton = $("logout-confirm-btn");
const reportMenuButton = $("report-menu-btn");
const orbDock = document.querySelector(".orb-dock");
const reportOverlay = $("report-overlay");
const reportForm = $("report-form");
const reportMessage = $("report-message");
const reportStatus = $("report-status");
const reportSend = $("report-send");
const reportClose = $("report-close");
const updateNote = $("update-note");

let lastHookBuffer = "";
let lastAcceptedBarcode = "";
let pendingManualBarcode = "";

let pharmacyActivated = false;
let pharmacyLicenseValid = false;
let activationMode = "activate";
let authMode = "legacy";
let scansEnabled = false;

const BAD_CREDENTIALS_MESSAGE = "Λάθος στοιχεία";
const REPORT_EXAMPLE =
  "Σκάναρα το ίδιο κουτί δύο φορές και έβγαλε ότι το προϊόν δεν υπάρχει. Ο κωδικός στο κουτί φαίνεται σωστός.";

/** @type {Array<{id:string,barcode:string,found:boolean,productName:string,activeIngredient:string,atcCode:string,sideEffects:string|null,sideEffectsStatus:string,lot?:string,expiry?:string,serial?:string,manualEntry?:boolean,recommendation:string|null,errorMessage:string|null,status:string}>} */
let scannedDrugs = [];
let activeDrugId = null;
let expandedDrugId = null;
let userPinnedExpansion = false;
let sidebarOpen = false;
let processing = false;
let lookupInFlight = false;

const RECOMMENDATION_TIMEOUT_MS = 35000;
const sideEffectLoads = new Map();

const GREEK_LAYOUT_DIGIT_MAP_DEFAULT = Object.freeze({
  c: "0", C: "0", o: "0", O: "0", "ο": "0", "Ο": "0",
  g: "6", G: "6", b: "8", B: "8",
  q: "1", Q: "1", l: "1", L: "1", I: "1", i: "1",
  z: "2", Z: "2", e: "3", E: "3",
  a: "4", A: "4", s: "5", S: "5",
  t: "7", T: "7", y: "9", Y: "9",
});

const GREEK_LAYOUT_DIGIT_MAP_OVERRIDE = Object.freeze({});

const GREEK_LAYOUT_DIGIT_MAP = Object.freeze({
  ...GREEK_LAYOUT_DIGIT_MAP_DEFAULT,
  ...GREEK_LAYOUT_DIGIT_MAP_OVERRIDE,
});

const INVALID_SCAN_FORMAT_MESSAGE = "Μη έγκυρη μορφή barcode.";
const NETWORK_ERROR_MESSAGE =
  "Αποτυχία σύνδεσης με Supabase. Ελέγξτε δίκτυο ή firewall και δοκιμάστε ξανά.";
const PRODUCT_NOT_FOUND_MESSAGE =
  "Το προϊόν δεν βρέθηκε στον κατάλογο. Σκανάρετε ξανά ή πληκτρολογήστε τον κωδικό.";
const LOOKUP_NO_RESULTS_MESSAGE = "Δεν βρέθηκαν αποτελέσματα.";
const LICENSE_INACTIVE_MESSAGE =
  "Η άδεια χρήσης δεν είναι ενεργή. Επικοινωνήστε μαζί μας.";
const LICENSE_RECONNECT_MESSAGE =
  "Απαιτείται σύνδεση στο διαδίκτυο για επαλήθευση της άδειας.";

function loginIsOpen() {
  return Boolean(loginOverlay && !loginOverlay.classList.contains("hidden"));
}

function showLoginError(message) {
  if (!loginError) return;
  if (loginErrorText) loginErrorText.textContent = message;
  else loginError.textContent = message;
  loginError.classList.remove("hidden");
}

function clearLoginError() {
  if (!loginError) return;
  if (loginErrorText) loginErrorText.textContent = "";
  loginError.classList.add("hidden");
}

function showForgotPasswordNote() {
  if (!loginForgotNote) return;
  if (loginForgotText) loginForgotText.textContent = FORGOT_PASSWORD_MESSAGE;
  else loginForgotNote.textContent = FORGOT_PASSWORD_MESSAGE;
  loginForgotNote.classList.remove("hidden");
}

function clearForgotPasswordNote() {
  if (!loginForgotNote) return;
  if (loginForgotText) loginForgotText.textContent = "";
  loginForgotNote.classList.add("hidden");
}

function logClient(message) {
  let line = String(message || "").slice(0, 500);
  const password = loginPassword?.value || "";
  if (password.length >= 3) line = line.split(password).join("[redacted]");
  console.warn(line);
  if (!tauri?.core?.invoke) return;
  void invoke("client_log", { message: line }).catch(() => {});
}

function showLoginOverlay() {
  if (!loginOverlay) return;
  loginOverlay.classList.remove("hidden");
  loginOverlay.setAttribute("aria-hidden", "false");
  void resizeWindow("login");
}

function hideLoginOverlay() {
  if (!loginOverlay) return;
  loginOverlay.classList.add("hidden");
  loginOverlay.setAttribute("aria-hidden", "true");
  clearLoginError();
  clearForgotPasswordNote();
  if (loginPassword) loginPassword.value = "";
  if (loginPassword) loginPassword.type = "password";
  loginPasswordToggle?.classList.remove("is-visible");
  loginPasswordToggle?.setAttribute("aria-pressed", "false");
  loginPasswordToggle?.setAttribute("aria-label", "Εμφάνιση κωδικού");
}

function setSettingsVisible(visible, { logout = false } = {}) {
  settingsButton?.classList.toggle("hidden", !visible);
  logoutButton?.classList.toggle("hidden", !logout);
  settingsLogoutSep?.classList.toggle("hidden", !logout);
  if (!visible) closeSettingsMenu();
}

function setSettingsDetails(gate) {
  if (settingsPharmacy) settingsPharmacy.textContent = gate?.pharmacy_name || "";
  if (settingsEmail) settingsEmail.textContent = gate?.email || "";
}

function closeSettingsMenu() {
  settingsMenu?.classList.add("hidden");
  settingsButton?.setAttribute("aria-expanded", "false");
}

function openSettingsMenu() {
  settingsMenu?.classList.remove("hidden");
  settingsButton?.setAttribute("aria-expanded", "true");
}

function applyAuthGate(gate) {
  authMode = gate?.mode || "legacy";
  if (authMode === "test") {
    scansEnabled = true;
    hideLoginOverlay();
    hideActivationOverlay();
    updatePharmacyFooter(null);
    setSettingsDetails({});
    setSettingsVisible(true, { logout: false });
    return;
  }
  if (authMode === "legacy") {
    scansEnabled = false;
    hideLoginOverlay();
    setSettingsVisible(false);
    return;
  }

  hideActivationOverlay();
  if (loginIdentifier && gate?.remembered_username && !loginIdentifier.value) {
    loginIdentifier.value = gate.remembered_username;
  }
  if (gate?.logged_in && gate?.scans_enabled) {
    scansEnabled = true;
    hideLoginOverlay();
    updatePharmacyFooter(gate.pharmacy_name || null);
    setSettingsVisible(true, { logout: true });
    setSettingsDetails(gate);
    if (!sidebarOpen) resizeWindow(idleSizeKey());
    return;
  }

  scansEnabled = false;
  setSettingsVisible(false);
  updatePharmacyFooter(null);
  showLoginOverlay();
  const startupError = loginErrorOnStartup(gate);
  if (startupError) showLoginError(startupError);
  else clearLoginError();
}

let loginPending = false;

async function submitLogin(event) {
  event?.preventDefault();
  if (!loginSubmit || loginPending) return;
  const identifier = loginIdentifier?.value?.trim() || "";
  const password = loginPassword?.value || "";
  if (!identifier || !password) {
    showLoginError("Συμπληρώστε email και κωδικό.");
    return;
  }
  clearLoginError();
  if (navigator.onLine === false) {
    logClient("[Auth] Login blocked: navigator.onLine is false");
    showLoginError(LOGIN_OFFLINE_MESSAGE);
    return;
  }
  loginPending = true;
  loginSubmit.disabled = true;
  loginSubmit.textContent = "Σύνδεση…";
  try {
    const gate = await invoke("login", { identifier, password });
    applyAuthGate(gate);
    if (!gate?.scans_enabled && gate?.error_message) showLoginError(gate.error_message);
  } catch (err) {
    const text = String(err ?? "");
    logClient(`[Auth] Login invoke failed: ${text}`);
    showLoginError(loginFailureMessage({ online: navigator.onLine, errorText: text }));
  } finally {
    loginPending = false;
    loginSubmit.disabled = false;
    loginSubmit.textContent = "Είσοδος";
    if (loginPassword) loginPassword.value = "";
  }
}

function setupLogin() {
  loginForm?.addEventListener("submit", (event) => {
    void submitLogin(event);
  });
  loginPasswordToggle?.addEventListener("click", () => {
    if (!loginPassword) return;
    const show = loginPassword.type === "password";
    loginPassword.type = show ? "text" : "password";
    loginPasswordToggle.classList.toggle("is-visible", show);
    loginPasswordToggle.setAttribute("aria-pressed", show ? "true" : "false");
    loginPasswordToggle.setAttribute("aria-label", show ? "Απόκρυψη κωδικού" : "Εμφάνιση κωδικού");
  });
  loginForgot?.addEventListener("click", () => {
    showForgotPasswordNote();
  });
}

function setupSettingsMenu() {
  settingsButton?.addEventListener("click", (event) => {
    event.stopPropagation();
    event.preventDefault();
    if (settingsMenu?.classList.contains("hidden")) openSettingsMenu();
    else closeSettingsMenu();
  });
  reportMenuButton?.addEventListener("click", (event) => {
    event.stopPropagation();
    event.preventDefault();
    openReportPanel();
  });
  logoutButton?.addEventListener("click", (event) => {
    event.stopPropagation();
    event.preventDefault();
    openLogoutConfirm();
  });
  logoutCancel?.addEventListener("click", (event) => {
    event.preventDefault();
    closeLogoutConfirm();
  });
  logoutConfirmButton?.addEventListener("click", (event) => {
    event.preventDefault();
    void confirmLogout();
  });
  logoutConfirm?.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeLogoutConfirm();
    }
  });
  document.addEventListener("mousedown", (event) => {
    if (!settingsMenu || settingsMenu.classList.contains("hidden")) return;
    const target = event.target;
    if (target.closest?.("#settings-menu") || target.closest?.("#orb-settings-btn")) return;
    closeSettingsMenu();
  });
}

let reportReturnSize = "collapsed";
let reportLocked = false;
let updateUi = { note: false, installNow: false };

function idleSizeKey() {
  return updateUi.note ? "collapsedNote" : "collapsed";
}

function showUpdateNote(message) {
  updateUi = reduceUpdateUi(updateUi, { type: "downloaded" });
  if (!updateNote) return;
  updateNote.textContent = message || UPDATE_NOTE;
  updateNote.classList.remove("hidden");
  orbDock?.classList.add("has-update-note");
  if (
    !loginIsOpen() &&
    !sidebarOpen &&
    reportOverlay?.classList.contains("hidden") &&
    logoutConfirm?.classList.contains("hidden")
  ) {
    resizeWindow("collapsedNote");
  }
}

function openLogoutConfirm() {
  closeSettingsMenu();
  if (!logoutConfirm) return;
  logoutConfirm.classList.remove("hidden");
  logoutConfirm.setAttribute("aria-hidden", "false");
  logoutCancel?.focus();
}

function closeLogoutConfirm() {
  if (!logoutConfirm) return;
  logoutConfirm.classList.add("hidden");
  logoutConfirm.setAttribute("aria-hidden", "true");
}

async function confirmLogout() {
  closeLogoutConfirm();
  try {
    const gate = await invoke("logout");
    applyAuthGate(gate);
  } catch (err) {
    showLoginOverlay();
    showLoginError(String(err));
  }
}

function hideReportStatus() {
  if (!reportStatus) return;
  reportStatus.replaceChildren();
  reportStatus.classList.add("hidden");
  reportStatus.classList.remove("sent");
}

function resetReportComposer() {
  reportLocked = false;
  if (reportMessage) {
    reportMessage.value = "";
    reportMessage.readOnly = false;
  }
  hideReportStatus();
  if (reportSend) {
    reportSend.disabled = false;
    reportSend.textContent = "Αποστολή";
    reportSend.type = "submit";
  }
}

function applyReportResult(result) {
  const status = reportStatusFor(result);
  if (!reportStatus) return status;
  if (status.kind === "sent") {
    reportLocked = true;
    const mark = document.createElement("span");
    mark.className = "report-sent-mark";
    mark.textContent = status.mark;
    const code = document.createElement("span");
    code.className = "report-sent-code";
    code.textContent = status.codeLabel;
    const hint = document.createElement("span");
    hint.className = "report-sent-hint";
    hint.textContent = status.hint;
    reportStatus.replaceChildren(mark, code, hint);
    reportStatus.classList.remove("hidden");
    reportStatus.classList.add("sent");
    if (reportMessage) reportMessage.readOnly = true;
    if (reportSend) {
      reportSend.disabled = false;
      reportSend.textContent = status.buttonLabel;
      reportSend.type = "button";
    }
    return status;
  }
  reportStatus.textContent = status.text;
  reportStatus.classList.remove("hidden", "sent");
  if (reportMessage) reportMessage.readOnly = false;
  if (reportSend) {
    reportSend.disabled = false;
    reportSend.textContent = status.buttonLabel;
    reportSend.type = "submit";
  }
  return status;
}

function openReportPanel() {
  if (!reportOverlay) return;
  if (reportLocked) resetReportComposer();
  reportReturnSize = sidebarOpen ? "sidebar" : idleSizeKey();
  closeSettingsMenu();
  reportOverlay.classList.remove("hidden");
  reportOverlay.setAttribute("aria-hidden", "false");
  resizeWindow("report");
  if (!reportMessage?.readOnly) reportMessage?.focus();
}

function closeReportPanel() {
  if (!reportOverlay) return;
  reportOverlay.classList.add("hidden");
  reportOverlay.setAttribute("aria-hidden", "true");
  resizeWindow(reportReturnSize);
}

let reportPending = false;

async function submitReport(event) {
  event?.preventDefault();
  if (!reportSend || reportPending || reportSend.disabled) return;
  const draft = reportMessage?.value ?? "";
  hideReportStatus();
  reportPending = true;
  reportSend.disabled = true;
  const previousLabel = reportSend.textContent;
  reportSend.textContent = "Αποστολή…";
  try {
    const result = await invoke("submit_problem_report", {
      message: draft.trim() ? draft : null,
    });
    applyReportResult(result);
    if (reportMessage && reportStatusFor(result).keepDraft) reportMessage.value = draft;
  } catch (err) {
    const text = String(err ?? "");
    const offline = text.toLowerCase().includes("network") || text.includes(OFFLINE_MESSAGE);
    applyReportResult({
      ok: false,
      error_code: offline ? "offline" : "server",
      error_message: offline ? OFFLINE_MESSAGE : text || "Η αναφορά δεν στάλθηκε. Δοκιμάστε ξανά.",
    });
    if (reportMessage) reportMessage.value = draft;
  } finally {
    reportPending = false;
    if (reportSend && !reportStatus?.classList.contains("sent")) {
      reportSend.textContent = previousLabel || "Αποστολή";
      reportSend.disabled = false;
      reportSend.type = "submit";
    }
  }
}

function setupReport() {
  reportForm?.addEventListener("submit", (event) => {
    if (reportStatus?.classList.contains("sent")) {
      event.preventDefault();
      closeReportPanel();
      return;
    }
    void submitReport(event);
  });
  reportSend?.addEventListener("click", (event) => {
    if (!reportStatus?.classList.contains("sent")) return;
    event.preventDefault();
    closeReportPanel();
  });
  reportClose?.addEventListener("click", (event) => {
    event.preventDefault();
    closeReportPanel();
  });
}

async function startUpdateWatch() {
  try {
    const notice = await invoke("get_update_notice");
    if (notice) showUpdateNote(notice);
  } catch (err) {
    console.warn("[Update] status unavailable:", err);
  }
  await listen("update-ready", (event) => {
    showUpdateNote(event?.payload?.message || UPDATE_NOTE);
  });
}

function browserPreview() {
  if (window.__TAURI__?.core?.invoke) return null;
  const raw = location.hash.startsWith("#")
    ? location.hash.slice(1)
    : location.search.startsWith("?")
      ? location.search.slice(1)
      : "";
  const params = new URLSearchParams(raw);
  if (!params.get("preview")) return null;
  return params;
}

function showPreviewDrugs(drugs) {
  scannedDrugs = drugs;
  activeDrugId =
    drugs.find((drug) => drug.status === "done" || drug.status === "error")?.id || null;
  expandedDrugId = drugs[0]?.id || null;
  userPinnedExpansion = Boolean(expandedDrugId);
  sidebarOpen = true;
  drugSidebar.classList.remove("hidden");
  drugSidebar.classList.add("visible");
  const pharmacy = document.body.dataset.previewPharmacy || "";
  if (pharmacy) updatePharmacyFooter(pharmacy);
  renderDrugList();
  setOrbState("idle");
}

function scrollPreviewChips(params) {
  if (params.get("scroll") !== "end") return;
  setTimeout(() => {
    const scroller = document.querySelector(".drug-item.is-expanded .side-effect-chips");
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, 50);
}

function renderPreview(params) {
  document.body.classList.add("preview-stage");
  const state = params.get("preview");
  const email = params.get("email") || "pilot@farmakeio.gr";
  const pharmacy = params.get("pharmacy") || "Φαρμακείο Παπαδόπουλος";
  document.body.dataset.previewPharmacy = pharmacy;
  hideActivationOverlay();
  hideLoginOverlay();
  setSettingsVisible(false);
  updatePharmacyFooter(null);
  scansEnabled = false;
  authMode = "test";

  const loginStates = new Set([
    "login",
    "login-error",
    "login-inactive",
    "login-unassigned",
    "login-offline",
    "login-server",
    "login-config",
    "login-forgot",
    "login-loading",
  ]);
  document.documentElement.classList.toggle("preview-login", loginStates.has(state));

  if (loginStates.has(state)) {
    authMode = "login";
    if (loginIdentifier) loginIdentifier.value = email;
    const attempt = state !== "login" && state !== "login-forgot";
    if (loginPassword && attempt) loginPassword.value = "secret-password";
    showLoginOverlay();
    if (state === "login-error") showLoginError(BAD_CREDENTIALS_MESSAGE);
    if (state === "login-inactive") showLoginError(INACTIVE_PHARMACY_MESSAGE);
    if (state === "login-unassigned") showLoginError(UNASSIGNED_PHARMACY_MESSAGE);
    if (state === "login-offline") showLoginError(LOGIN_OFFLINE_MESSAGE);
    if (state === "login-server") showLoginError(LOGIN_SERVER_MESSAGE);
    if (state === "login-config") showLoginError(LOGIN_CONFIG_MESSAGE);
    if (state === "login-forgot") showForgotPasswordNote();
    if (state === "login-loading" && loginSubmit) {
      loginPending = true;
      loginSubmit.disabled = true;
      loginSubmit.textContent = "Σύνδεση…";
    }
    return;
  }

  if (state === "logged-in" || state === "settings" || state === "update-ready" || state === "logout-confirm") {
    authMode = "login";
    scansEnabled = true;
    updatePharmacyFooter(pharmacy);
    setSettingsVisible(true, { logout: true });
    setSettingsDetails({ pharmacy_name: pharmacy, email });
    if (state === "settings") openSettingsMenu();
    else closeSettingsMenu();
    if (state === "update-ready") showUpdateNote(UPDATE_NOTE);
    if (state === "logout-confirm") openLogoutConfirm();
    setOrbState("idle");
    return;
  }

  if (state === "report" || state === "report-filled" || state === "report-sent" || state === "report-offline") {
    authMode = "login";
    scansEnabled = true;
    updatePharmacyFooter(pharmacy);
    setSettingsVisible(true, { logout: true });
    setSettingsDetails({ pharmacy_name: pharmacy, email });
    closeSettingsMenu();
    openReportPanel();
    if (state === "report-filled" || state === "report-offline" || state === "report-sent") {
      if (reportMessage) reportMessage.value = REPORT_EXAMPLE;
    }
    if (state === "report-sent") {
      applyReportResult({ ok: true, reference_code: "A1B2" });
    }
    if (state === "report-offline") {
      applyReportResult({ ok: false, error_code: "offline", error_message: OFFLINE_MESSAGE });
    }
    setOrbState("idle");
    return;
  }

  if (state === "idle") {
    setOrbState("idle");
    return;
  }

  if (state === "orb-thinking") {
    setOrbState("thinking");
    return;
  }

  const stackMatch = /^basket-(\d+)-(loading|loaded)$/.exec(state || "");
  if (stackMatch) {
    const count = Number(stackMatch[1]);
    const mode = stackMatch[2];
    const at = (hours, minutes) => new Date(2026, 9, 30, hours, minutes).toISOString();
    const emptyExcerpt =
      "Περίληψη του προφίλ ασφαλείας Οι καταγραφόμενες ανεπιθύμητες ενέργειες βασίζονται σε αυθόρμητες αναφορές μετά την κυκλοφορία του φαρμάκου.";
    const catalog = [
      ["aspirin", "ASPIRIN TAB", "2800416704022", "Acetylsalicylic acid", "B01AC06"],
      ["xanax", "XANAX TABLET 0,25MG/TAB BT x 30", "2800000000001", "Alprazolam", "N05BA12"],
      ["nurofen", "NUROFEN EXPRESS C.TAB", "2800000000002", "Ibuprofen", "M01AE01"],
      ["panadol", "PANADOL ACTIFAST F.C.TAB", "2801891515011", "N02BE01", "2,65"],
      ["lipitor", "LIPITOR F.C.TAB", "2802342802025", "C10AA05", "4,84"],
      ["depon", "DEPON 500mg", "2800000000006", "Paracetamol", "N02BE01"],
    ];
    showPreviewDrugs(catalog.slice(0, count).map((item, index) => ({
      id: `${mode}-${item[0]}`,
      barcode: item[2],
      found: true,
      productName: item[1],
      activeIngredient: item[3],
      atcCode: item[4],
      sideEffects: emptyExcerpt,
      sideEffectsStatus: "done",
      scannedAt: at(16, Math.max(0, 47 - index)),
      recommendation: mode === "loaded" && index === 0
        ? "Μαζί με το Aspirin, μια αναβράζουσα βιταμίνη C για το κρυολόγημα."
        : null,
      errorMessage: null,
      status: index === 0 ? (mode === "loading" ? "loading" : "done") : "idle",
    })));
    return;
  }

  if (state === "zircos-scan") {
    const at = (hours, minutes) => new Date(2026, 10, 5, hours, minutes).toISOString();
    const drug = {
      id: "zircos-scan",
      barcode: "2803151602011",
      found: true,
      productName: "ZIRCOS F.C.TAB",
      formLabel: "Επικαλ. δισκία",
      activeIngredient: "Rosuvastatin",
      atcCode: "C10AA07",
      sideEffects:
        "Συχνές: Σακχαρώδης διαβήτης, Κεφαλαλγία, Ζάλη, Δυσκοιλιότητα, Ναυτία, Κοιλιακό άλγος, Μυαλγία, Εξασθένιση. Σπάνιες: Θρομβοπενία, Παγκρεατίτιδα, Ραβδομυόλυση.",
      sideEffectsStatus: "done",
      scannedAt: at(16, 3),
      recommendation: null,
      errorMessage: null,
      status: "idle",
    };
    scannedDrugs = [drug];
    activeDrugId = null;
    expandedDrugId = drug.id;
    userPinnedExpansion = true;
    sidebarOpen = false;
    drugSidebar.classList.add("hidden");
    drugSidebar.classList.remove("visible");
    const pharmacy = document.body.dataset.previewPharmacy || "";
    if (pharmacy) updatePharmacyFooter(pharmacy);
    renderDrugList();
    void openSidebar();
    setOrbState("idle");
    return;
  }

  if (state === "spc-zircos" || state === "spc-augmentin" || state === "spc-aspirin" || state === "spc-nurofen" || state === "spc-few") {
    const at = (hours, minutes) => new Date(2026, 10, 5, hours, minutes).toISOString();
    const cards = {
      "spc-zircos": {
        id: "spc-zircos",
        barcode: "2803151602011",
        productName: "ZIRCOS F.C.TAB 10MG",
        formLabel: "Επικαλ. δισκία",
        activeIngredient: "Rosuvastatin",
        atcCode: "C10AA07",
        sideEffects:
          "Συχνές: Σακχαρώδης διαβήτης, Κεφαλαλγία, Ζάλη, Δυσκοιλιότητα, Ναυτία, Κοιλιακό άλγος, Μυαλγία, Εξασθένιση. Σπάνιες: Θρομβοπενία, Παγκρεατίτιδα, Ραβδομυόλυση.",
      },
      "spc-augmentin": {
        id: "spc-augmentin",
        barcode: "2801759904025",
        productName: "AUGMENTIN F.C.TAB (500+125)MG",
        formLabel: "Επικαλ. δισκία",
        activeIngredient: "Amoxicillin / Clavulanic acid",
        atcCode: "J01CR02",
        sideEffects:
          "Οι ποιο συχνά αναφερθείσες ανεπιθύμητες ενέργειες είναι διάρροια, ναυτία και έμετος. Συχνές: Βλεννογονοδερματική καντιντίαση, Διάρροια, Ναυτία, Έμετος. Σπάνιες: Αναστρέψιμη λευκοπενία, Θρομβοπενία.",
      },
      "spc-aspirin": {
        id: "spc-aspirin",
        barcode: "2800416704022",
        productName: "ASPIRIN TAB 100MG",
        formLabel: "Δισκία",
        activeIngredient: "Acetylsalicylic acid",
        atcCode: "B01AC06",
        sideEffects:
          "Συχνές: Ζάλη, Δυσπεψία, Γαστρεντερικό και κοιλιακό άλγος, Γαστρεντερική αιμορραγία, Εξάνθημα, Κνησμός.",
      },
      "spc-nurofen": {
        id: "spc-nurofen",
        barcode: "2802075013033",
        productName: "NUROFEN EXPRESS C.TAB",
        formLabel: "Επικαλ. δισκία",
        activeIngredient: "Ibuprofen",
        atcCode: "M01AE01",
        sideEffects:
          "Συχνές: γαστρεντερική αιμορραγία, ναυτία, έμετος, διάρροια, δυσκοιλιότητα, δυσπεψία, κοιλιακό άλγος, ελκώδης στοματίτιδα, οίδημα, υπέρταση. Όχι συχνές: κνησμός, κνίδωση, ζάλη, αϋπνία, κόπωση, ταχυκαρδία, υπόταση, βρογχόσπασμος, δύσπνοια. Σπάνιες: παγκρεατίτιδα, ηπατίτιδα, εξάνθημα, κεφαλαλγία, θρομβοπενία, ακοκκιοκυτταραιμία, αναφυλαξία, λευκοπενία, κατάθλιψη.",
      },
      "spc-few": {
        id: "spc-few",
        barcode: "2801891515011",
        productName: "PANADOL ACTIFAST F.C.TAB",
        formLabel: "Επικαλ. δισκία",
        activeIngredient: "Paracetamol",
        atcCode: "N02BE01",
        sideEffects: "Συχνές: ναυτία, κεφαλαλγία και ζάλη.",
      },
    };
    const card = cards[state];
    showPreviewDrugs([
      {
        ...card,
        found: true,
        sideEffectsStatus: "done",
        scannedAt: at(12, 40),
        recommendation: null,
        errorMessage: null,
        status: "idle",
      },
    ]);
    scrollPreviewChips(params);
    return;
  }

  if (state === "chips-pair") {
    const at = (hours, minutes) => new Date(2026, 10, 5, hours, minutes).toISOString();
    showPreviewDrugs([
      {
        id: "pair-xanax",
        barcode: "2801864302013",
        found: true,
        productName: "XANAX TABLET 0,25MG/TAB BT x 30",
        formLabel: "Δισκία",
        activeIngredient: "Alprazolam",
        atcCode: "N05BA12",
        sideEffects:
          "Συχνές: κατάθλιψη, καταστολή, υπνηλία, αταξία, ζάλη, κεφαλαλγία, ναυτία, έμετος, δυσκοιλιότητα, διάρροια, ξηροστομία, θολή όραση, κόπωση, αϋπνία, σύγχυση, τρόμος, αμνησία, εξάνθημα, κνησμός, δυσπεψία.",
        sideEffectsStatus: "done",
        scannedAt: at(15, 50),
        recommendation: null,
        errorMessage: null,
        status: "done",
      },
      {
        id: "pair-zircos",
        barcode: "2803151602011",
        found: true,
        productName: "ZIRCOS F.C.TAB",
        formLabel: "Επικαλ. δισκία",
        activeIngredient: "Rosuvastatin",
        atcCode: "C10AA07",
        sideEffects:
          "Συχνές: σακχαρώδης διαβήτης, κεφαλαλγία, ζάλη, δυσκοιλιότητα, ναυτία, κοιλιακό άλγος, μυαλγία, εξασθένιση. Όχι συχνές: κνησμός, εξάνθημα, κνίδωση. Σπάνιες: θρομβοπενία, παγκρεατίτιδα, ραβδομυόλυση.",
        sideEffectsStatus: "done",
        scannedAt: at(15, 49),
        recommendation: "Μαζί με το Zircos, μια σημείωση για τη στατίνη.",
        errorMessage: null,
        status: "done",
      },
    ]);
    scrollPreviewChips(params);
    return;
  }

  if (state === "scan-next") {
    const at = (hours, minutes) => new Date(2026, 10, 5, hours, minutes).toISOString();
    showPreviewDrugs([
      {
        id: "scan-zircos",
        barcode: "2803151602011",
        found: true,
        productName: "ZIRCOS F.C.TAB 10MG",
        formLabel: "Επικαλ. δισκία",
        activeIngredient: "Rosuvastatin",
        atcCode: "C10AA07",
        sideEffects:
          "Συχνές: σακχαρώδης διαβήτης, κεφαλαλγία, ζάλη, δυσκοιλιότητα, ναυτία, κοιλιακό άλγος, μυαλγία, εξασθένιση. Όχι συχνές: κνησμός, εξάνθημα, κνίδωση. Σπάνιες: θρομβοπενία, παγκρεατίτιδα, ραβδομυόλυση. Πολύ σπάνιες: ηπατίτιδα, αρθραλγία. Μη γνωστής συχνότητας: κατάθλιψη, βήχας, δύσπνοια, διάρροια.",
        sideEffectsStatus: "done",
        scannedAt: at(12, 41),
        recommendation: null,
        errorMessage: null,
        status: "done",
      },
      {
        id: "scan-nurofen",
        barcode: "2802075013033",
        found: true,
        productName: "NUROFEN EXPRESS C.TAB",
        formLabel: "Επικαλ. δισκία",
        activeIngredient: "Ibuprofen",
        atcCode: "M01AE01",
        sideEffects:
          "Συχνές: γαστρεντερική αιμορραγία, ναυτία, έμετος, διάρροια, δυσκοιλιότητα, δυσπεψία, κοιλιακό άλγος.",
        sideEffectsStatus: "done",
        scannedAt: at(12, 40),
        recommendation: "Μαζί με το Nurofen, ένα τοπικό τζελ για τον πόνο.",
        errorMessage: null,
        status: "done",
      },
    ]);
    return;
  }

  if (
    state === "card-effects" ||
    state === "card-fallback" ||
    state === "basket" ||
    state === "panadol" ||
    state === "basket-pair" ||
    state === "basket-loading"
  ) {
    const at = (hours, minutes) => new Date(2026, 9, 30, hours, minutes).toISOString();
    const effectsExcerpt =
      "Οι συχνότερα αναφερόμενες ανεπιθύμητες ενέργειες είναι διάρροια, ναυτία, έμετος και καντιντίαση.";
    const emptyExcerpt =
      "Περίληψη του προφίλ ασφαλείας Οι καταγραφόμενες ανεπιθύμητες ενέργειες βασίζονται σε αυθόρμητες αναφορές μετά την κυκλοφορία του φαρμάκου.";
    const augmentinSuggestion =
      "Ένα προβιοτικό μαζί με την αντιβίωση προστατεύει το έντερο και προλαμβάνει τη διάρροια.";
    if (state === "card-effects") {
      showPreviewDrugs([
        {
          id: "card-effects",
          barcode: "5201000000001",
          found: true,
          productName: "Augmentin 500+125mg",
          formLabel: "Επικαλ. δισκία",
          activeIngredient: "Amoxicillin / Clavulanic acid",
          atcCode: "J01CR02",
          sideEffects: effectsExcerpt,
          sideEffectsStatus: "done",
          scannedAt: at(15, 6),
          recommendation: augmentinSuggestion,
          errorMessage: null,
          status: "done",
        },
      ]);
      return;
    }
    if (state === "panadol") {
      showPreviewDrugs([
        {
          id: "card-panadol",
          barcode: "2801891515011",
          found: true,
          productName: "PANADOL ACTIFAST F.C.TAB",
          formLabel: "Επικαλ. δισκία",
          activeIngredient: "Paracetamol",
          atcCode: "N02BE01",
          sideEffects:
            "Οι ανεπιθύμητες ενέργειες από ιστορικά δεδομένα κλινικών μελετών είναι σπάνιες και από μικρό αριθμό ασθενών. Αντίστοιχα, οι ανεπιθύμητες ενέργειες που έχουν αναφερθεί από την εκτενή εμπειρία μετά τ...",
          sideEffectsStatus: "done",
          scannedAt: at(15, 56),
          recommendation: "Μαζί με Panadol, μια αναβράζουσα βιταμίνη C για το κρυολόγημα.",
          errorMessage: null,
          status: "done",
        },
      ]);
      return;
    }
    if (state === "card-fallback") {
      showPreviewDrugs([
        {
          id: "card-fallback",
          barcode: "5201000000002",
          found: true,
          productName: "Depon Maximum 1g",
          formLabel: "Αναβράζοντα δισκία",
          activeIngredient: "Paracetamol",
          atcCode: "N02BE01",
          sideEffects: emptyExcerpt,
          sideEffectsStatus: "done",
          scannedAt: at(15, 8),
          recommendation: "Για πυρετό, προτείνετε θερμόμετρο ή ορό ενυδάτωσης.",
          errorMessage: null,
          status: "done",
        },
      ]);
      return;
    }
    if (state === "basket-pair") {
      showPreviewDrugs([
        {
          id: "pair-panadol",
          barcode: "2801891515011",
          found: true,
          productName: "PANADOL ACTIFAST F.C.TAB",
          formLabel: "Επικαλ. δισκία",
          activeIngredient: "N02BE01",
          atcCode: "2,65",
          sideEffects: emptyExcerpt,
          sideEffectsStatus: "done",
          scannedAt: at(16, 30),
          recommendation: "Μαζί με το Panadol, μια αναβράζουσα βιταμίνη C για το κρυολόγημα.",
          errorMessage: null,
          status: "done",
        },
        {
          id: "pair-lipitor",
          barcode: "2802342802025",
          found: true,
          productName: "LIPITOR F.C.TAB",
          activeIngredient: "C10AA05",
          atcCode: "4,84",
          sideEffects: "μυαλγία και κεφαλαλγία.",
          sideEffectsStatus: "done",
          scannedAt: at(16, 31),
          recommendation: null,
          errorMessage: null,
          status: "idle",
        },
      ]);
      expandedDrugId = "pair-panadol";
      userPinnedExpansion = true;
      renderDrugList();
      return;
    }
    if (state === "basket-loading") {
      showPreviewDrugs([
        {
          id: "load-panadol",
          barcode: "2801891515011",
          found: true,
          productName: "PANADOL ACTIFAST F.C.TAB",
          formLabel: "Επικαλ. δισκία",
          activeIngredient: "Paracetamol",
          atcCode: "N02BE01",
          sideEffects: null,
          sideEffectsStatus: "loading",
          scannedAt: at(16, 30),
          recommendation: null,
          errorMessage: null,
          status: "loading",
        },
        {
          id: "load-aspirin",
          barcode: "2800416704022",
          found: true,
          productName: "Aspirin 100mg",
          activeIngredient: "Acetylsalicylic acid",
          atcCode: "B01AC06",
          sideEffects: null,
          sideEffectsStatus: "idle",
          scannedAt: at(16, 31),
          recommendation: null,
          errorMessage: null,
          status: "idle",
        },
      ]);
      expandedDrugId = "load-panadol";
      userPinnedExpansion = true;
      renderDrugList();
      return;
    }
    showPreviewDrugs([
      {
        id: "basket-augmentin",
        barcode: "5201000000001",
        found: true,
        productName: "Augmentin 500+125mg",
        activeIngredient: "Amoxicillin / Clavulanic acid",
        atcCode: "J01CR02",
        sideEffects: "διάρροια, ναυτία και έμετος.",
        sideEffectsStatus: "done",
        scannedAt: at(15, 6),
        recommendation: "Ένα προβιοτικό μαζί με την αντιβίωση προστατεύει το έντερο.",
        errorMessage: null,
        status: "done",
      },
      {
        id: "basket-statin",
        barcode: "5201000000003",
        found: true,
        productName: "Atorvastatin 20mg",
        activeIngredient: "Atorvastatin",
        atcCode: "C10AA05",
        sideEffects: "μυαλγία και κεφαλαλγία.",
        sideEffectsStatus: "done",
        scannedAt: at(15, 7),
        recommendation: null,
        errorMessage: null,
        status: "idle",
      },
      {
        id: "basket-aspirin",
        barcode: "2800416704022",
        found: true,
        productName: "Aspirin 100mg",
        activeIngredient: "Acetylsalicylic acid",
        atcCode: "B01AC06",
        sideEffects: emptyExcerpt,
        sideEffectsStatus: "done",
        scannedAt: at(14, 58),
        recommendation: null,
        errorMessage: null,
        status: "idle",
      },
    ]);
    return;
  }

  if (state === "scan-chip") {
    const drug = {
      id: "preview-chip",
      barcode: "0000000000000",
      found: false,
      productName: "0000000000000",
      activeIngredient: "",
      atcCode: "",
      sideEffects: null,
      sideEffectsStatus: "idle",
      recommendation: null,
      errorMessage: null,
      status: "idle",
    };
    scannedDrugs = [drug];
    activeDrugId = null;
    sidebarOpen = true;
    drugSidebar.classList.remove("hidden");
    drugSidebar.classList.add("visible");
    renderDrugList();
    setOrbState("idle");
    return;
  }

  if (state === "side-effects-many" || state === "side-effects-few") {
    const many = state === "side-effects-many";
    const drug = {
      id: many ? "preview-augmentin" : "preview-few",
      barcode: many ? "5201234567890" : "5200000000002",
      found: true,
      productName: many ? "Augmentin" : "Algofren",
      activeIngredient: many ? "Amoxicillin / Clavulanic acid" : "Ibuprofen",
      atcCode: many ? "J01CR02" : "M01AE01",
      sideEffects: many
        ? "Περίληψη του προφίλ ασφάλειας. Οι συχνότερα αναφερόμενες ανεπιθύμητες ενέργειες είναι διάρροια, ναυτία, έμετος και δερματικό εξάνθημα. Οι ανεπιθύμητες ενέργειες ταξινομούνται κατά συχνότητα ως εξής: πολύ συχνές (≥1/10), συχνές (≥1/100 έως <1/10), όχι συχνές (≥1/1.000 έως <1/100), σπάνιες (≥1/10.000 έως <1/1.000), πολύ σπάνιες (<1/10.000). Λοιμώξεις και παρασιτώσεις Συχνές: καντιντίαση του δέρματος και των βλεννογόνων. Διαταραχές του ανοσοποιητικού συστήματος Σπάνιες: αναφυλαξία, αγγειοοίδημα. Διαταραχές του νευρικού συστήματος Όχι συχνές: κεφαλαλγία, ζάλη. Διαταραχές του γαστρεντερικού συστήματος Πολύ συχνές: διάρροια. Συχνές: ναυτία, έμετος, δυσπεψία, κοιλιακό άλγος. Διαταραχές του ήπατος Όχι συχνές: αύξηση ηπατικών ενζύμων. Σπάνιες: ηπατίτιδα. Διαταραχές του δέρματος Συχνές: κνησμός, κνίδωση."
        : "Ήπια ναυτία, κεφαλαλγία και ζάλη.",
      sideEffectsStatus: "done",
      sideEffectsExpanded: false,
      recommendation: many
        ? "Επειδή ξεκινάτε το Augmentin, καλό είναι να συνδυάσουμε ένα προβιοτικό για την εντερική χλωρίδα. Η διάρροια είναι συχνή με αυτή την αγωγή. Το προβιοτικό την περιορίζει στην πράξη. Πάρτε το με ένα ποτήρι νερό, μακριά από το αντιβιοτικό."
        : null,
      errorMessage: null,
      status: many ? "done" : "idle",
    };
    scannedDrugs = [drug];
    activeDrugId = many ? drug.id : null;
    sidebarOpen = true;
    drugSidebar.classList.remove("hidden");
    drugSidebar.classList.add("visible");
    renderDrugList();
    setOrbState("idle");
    return;
  }

  if (state === "manual-found" || state === "manual-not-found") {
    const found = state === "manual-found";
    const augmentin = {
      id: "preview-augmentin",
      barcode: "5201234567890",
      found: true,
      productName: "AUGMENTIN F.C.TAB",
      activeIngredient: "Amoxicillin / Clavulanic acid",
      atcCode: "J01CR02",
      sideEffects: "διάρροια, ναυτία και έμετος.",
      sideEffectsStatus: "done",
      sideEffectsExpanded: false,
      manualEntry: false,
      recommendation: null,
      errorMessage: null,
      status: "idle",
    };
    const typed = {
      id: found ? "preview-manual-found" : "preview-manual-missing",
      barcode: MANUAL_ENTRY_BARCODE,
      found: false,
      productName: "zircos",
      activeIngredient: "",
      atcCode: "",
      sideEffects: found ? "Συχνές: ζάλη, κεφαλαλγία και κόπωση." : null,
      sideEffectsStatus: found ? "done" : "empty",
      sideEffectsExpanded: false,
      manualEntry: true,
      recommendation: null,
      errorMessage: null,
      status: "idle",
    };
    scannedDrugs = [augmentin, typed];
    activeDrugId = null;
    sidebarOpen = true;
    drugSidebar.classList.remove("hidden");
    drugSidebar.classList.add("visible");
    renderDrugList();
    setOrbState("idle");
    return;
  }

  if (state === "scan-success" || state === "scan-error" || state === "scan-not-found") {
    const success = state === "scan-success";
    const prodMiss = state === "scan-not-found";
    const drug = {
      id: success ? "preview-success" : "preview-error",
      barcode: success ? "1111111111111" : "0000000000000",
      found: success,
      productName: success ? "Panadol Extra 500mg (TEST)" : "0000000000000",
      activeIngredient: success ? "Paracetamol / Caffeine" : "",
      atcCode: success ? "N02BE51" : "",
      sideEffects: success
        ? "Σπάνια δερματικό εξάνθημα. Σε υπερβολική δόση, κίνδυνος ηπατικής βλάβης."
        : null,
      sideEffectsStatus: success ? "done" : "idle",
      recommendation: success
        ? "Μαζί με το Panadol Extra, προτείνετε ένα ήπιο προβιοτικό για την εντερική άνεση κατά την αγωγή. Είναι μια πρακτική και ασφαλής συνοδευτική πρόταση."
        : null,
      errorMessage: success
        ? null
        : prodMiss
          ? PRODUCT_NOT_FOUND_MESSAGE
          : "Δοκιμαστικό σφάλμα — το προϊόν δεν βρέθηκε στον κατάλογο.",
      status: success ? "done" : "error",
    };
    scannedDrugs = [drug];
    activeDrugId = drug.id;
    sidebarOpen = true;
    drugSidebar.classList.remove("hidden");
    drugSidebar.classList.add("visible");
    renderDrugList();
    setOrbState(success ? "idle" : "error");
  }
}

async function noteApiAuthFailure(message, raw) {
  const blob = `${message || ""}\n${raw || ""}`;
  const authFailure =
    blob.includes("pharmacy_inactive") ||
    blob.includes("ανενεργός") ||
    blob.includes("pharmacy_unassigned") ||
    blob.includes("unauthorized") ||
    blob.includes("σύνδεση έληξε") ||
    blob.includes("Απαιτείται σύνδεση") ||
    isLicenseInactiveMessage(blob);
  if (!authFailure) return false;
  if (authMode === "login") {
    try {
      const gate = await invoke("get_auth_gate");
      applyAuthGate(gate);
    } catch (err) {
      showLoginOverlay();
    }
    if (message) showLoginError(message);
    return true;
  }
  return false;
}

function showActivationError(message) {
  if (!activationError) return;
  activationError.textContent = message;
  activationError.classList.remove("hidden");
}

function clearActivationError() {
  if (!activationError) return;
  activationError.textContent = "";
  activationError.classList.add("hidden");
}

function updatePharmacyFooter(businessName) {
  if (!orbPharmacyName) return;
  if (businessName) {
    orbPharmacyName.textContent = businessName;
    orbPharmacyName.classList.remove("hidden");
  } else {
    orbPharmacyName.textContent = "";
    orbPharmacyName.classList.add("hidden");
  }
}

function showActivationOverlay(mode = "activate") {
  if (!activationOverlay) return;
  activationMode = mode;
  pharmacyActivated = false;
  pharmacyLicenseValid = false;
  activationOverlay.classList.remove("hidden");
  activationOverlay.setAttribute("aria-hidden", "false");
  if (activationDesc) {
    activationDesc.textContent =
      mode === "reconnect"
        ? LICENSE_RECONNECT_MESSAGE
        : mode === "inactive"
          ? LICENSE_INACTIVE_MESSAGE
          : "Εισάγετε τον κωδικό ενεργοποίησης από τη σελίδα εγγραφής.";
  }
  if (activationKeyInput) {
    activationKeyInput.value = "";
    activationKeyInput.disabled = mode === "reconnect";
  }
  if (activationSubmitBtn) {
    activationSubmitBtn.disabled = mode === "reconnect";
    activationSubmitBtn.textContent =
      mode === "reconnect" ? "Επανάληψη" : "Ενεργοποίηση";
  }
  clearActivationError();
}

function hideActivationOverlay() {
  if (!activationOverlay) return;
  activationOverlay.classList.add("hidden");
  activationOverlay.setAttribute("aria-hidden", "true");
  clearActivationError();
}

function applyPharmacyStatus(status) {
  pharmacyActivated = Boolean(status?.activated);
  pharmacyLicenseValid =
    pharmacyActivated && status?.license_valid !== false && !status?.needs_reconnect;

  if (!pharmacyActivated) {
    showActivationOverlay("activate");
    updatePharmacyFooter(null);
    return;
  }

  if (!pharmacyLicenseValid) {
    const mode = status?.needs_reconnect ? "reconnect" : "inactive";
    showActivationOverlay(mode);
    if (status?.lock_reason) showActivationError(status.lock_reason);
    updatePharmacyFooter(status?.business_name || null);
    return;
  }

  hideActivationOverlay();
  updatePharmacyFooter(status?.business_name || null);
}

async function submitActivation() {
  if (!activationSubmitBtn) return;

  if (activationMode === "reconnect") {
    clearActivationError();
    activationSubmitBtn.disabled = true;
    try {
      const status = await invoke("get_pharmacy_status");
      applyPharmacyStatus(status);
      if (!pharmacyLicenseValid && status?.lock_reason) {
        showActivationError(status.lock_reason);
      }
    } catch (err) {
      showActivationError(String(err));
    } finally {
      activationSubmitBtn.disabled = false;
    }
    return;
  }

  if (!activationKeyInput) return;
  const licenseKey = activationKeyInput.value.trim();
  if (!licenseKey) {
    showActivationError("Εισάγετε τον κωδικό ενεργοποίησης.");
    return;
  }

  clearActivationError();
  activationSubmitBtn.disabled = true;
  try {
    const status = await invoke("activate_pharmacy", { licenseKey });
    applyPharmacyStatus(status);
    if (!pharmacyLicenseValid && status?.lock_reason) {
      showActivationError(status.lock_reason);
    }
  } catch (err) {
    showActivationError(String(err));
  } finally {
    activationSubmitBtn.disabled = false;
  }
}

function setupActivationOverlay() {
  if (!activationSubmitBtn) return;
  activationSubmitBtn.addEventListener("click", () => {
    void submitActivation();
  });
  if (activationKeyInput) {
    activationKeyInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        void submitActivation();
      }
    });
  }
}

async function checkPharmacyOnStartup() {
  try {
    const status = await invoke("get_pharmacy_status");
    applyPharmacyStatus(status);
  } catch (err) {
    console.error("[Pharmacy] status check failed:", err);
    showActivationOverlay("activate");
  }
}

function isLicenseInactiveMessage(message) {
  return String(message || "").includes("άδεια χρήσης δεν είναι ενεργή");
}

function buildUiError(errorMessage, rawResponse = "") {
  return {
    success: false,
    error_message: errorMessage || "Σφάλμα",
    raw_response: rawResponse || "",
  };
}

// Strip dosage + packaging tail so only the drug name remains, e.g.
//   "VARESTA F.C.TAB 5MG/TAB BT X 28 TABS ΣΕ BLISTER PVC/PVDC//ALU" -> "VARESTA F.C.TAB"
//   "LENVATINIB/ELPEN CAPS 4MG/CAP BT X 30 CAPS ΣΕ BLISTER OPA/A"   -> "LENVATINIB/ELPEN CAPS"
//   "AUGMENTIN F.C.TAB (875+125)MG/TAB BTx12"                        -> "AUGMENTIN F.C.TAB"
function shortDisplayName(fullName) {
  const raw = String(fullName ?? "").trim();
  if (!raw) return "—";

  // Markers where the packaging/dosage part begins.
  const cutMarkers = [
    /\(?\d[\d.,+\s]*\)?\s*(MG|MCG|ML|G|IU|%)\b/i, // dosage: 5MG, 4MG/CAP, (875+125)MG
    /\bBT\s*X?\b/i,                                // packaging: BT X 30, BTx12
    /\bΣΕ\b/,                                      // Greek "in" (ΣΕ BLISTER ...)
    /\bBLISTER\b/i,
    /\(/,                                          // any parenthesis group
  ];

  let cutIdx = raw.length;
  for (const marker of cutMarkers) {
    const m = raw.match(marker);
    if (m && m.index !== undefined && m.index > 0 && m.index < cutIdx) {
      cutIdx = m.index;
    }
  }

  let name = raw.slice(0, cutIdx).trim();
  name = name.replace(/[\s,\-–/]+$/, "").trim();
  if (!name) name = raw.trim();

  if (name.length <= 60) return name;
  return `${name.slice(0, 59)}…`;
}

function createDrugId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `drug-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function findDrugByBarcode(barcode) {
  return scannedDrugs.find((d) => d.barcode === barcode) ?? null;
}

function findDrugById(id) {
  return scannedDrugs.find((d) => d.id === id) ?? null;
}

function sanitizeBarcodeInput(rawValue) {
  return String(rawValue ?? "")
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s/g, "")
    .trim();
}

const ASCII_TRIPLET_MIN_LEN = 101;
const ASCII_TRIPLET_PRIMARY_RATIO = 0.5;
const GS1_FNC1_ASCII_CODE = 29;

function isValidAsciiTripletCode(code) {
  return Number.isInteger(code) && (code === GS1_FNC1_ASCII_CODE || (code >= 32 && code <= 126));
}

function looksLikeAsciiTripletEncoded(value) {
  const digitsOnly = String(value).replace(/\D/g, "");
  if (digitsOnly.length < ASCII_TRIPLET_MIN_LEN || digitsOnly.length % 3 !== 0) {
    return false;
  }
  if (!/^\d+$/.test(digitsOnly)) {
    return false;
  }

  const triplets = digitsOnly.match(/.{3}/g);
  if (!triplets) {
    return false;
  }

  let primaryPrefixCount = 0;
  for (const triplet of triplets) {
    const code = Number(triplet);
    if (!isValidAsciiTripletCode(code)) {
      return false;
    }
    if (triplet.startsWith("04") || triplet.startsWith("05")) {
      primaryPrefixCount++;
    }
  }

  return primaryPrefixCount / triplets.length >= ASCII_TRIPLET_PRIMARY_RATIO;
}

function decodeAsciiTripletScan(value) {
  const digitsOnly = String(value).replace(/\D/g, "");
  const triplets = digitsOnly.match(/.{3}/g) || [];
  return triplets.map((triplet) => String.fromCharCode(Number(triplet))).join("");
}

function normalizeBarcodeInput(rawValue) {
  const sanitized = sanitizeBarcodeInput(rawValue);
  if (!sanitized) {
    return { ok: false, barcode: "", submit: "", errorMessage: "Δεν λήφθηκαν δεδομένα barcode από το scanner.", debugInfo: "" };
  }

  let working = sanitized;
  if (looksLikeAsciiTripletEncoded(working)) {
    const decoded = decodeAsciiTripletScan(working);
    console.log(`[Scan] ASCII triplet decode: ${working.length} -> ${decoded.length} chars`);
    working = decoded;
  }

  const parsed = normalizeScanInput(working, GREEK_LAYOUT_DIGIT_MAP);
  if (!parsed.ok) {
    return {
      ok: false,
      barcode: parsed.barcode || "",
      submit: "",
      errorMessage: INVALID_SCAN_FORMAT_MESSAGE,
      debugInfo: "unrecognized scan",
    };
  }
  if (parsed.gtin14) {
    console.log(
      `[Scan] GS1 GTIN ${parsed.gtin14} → ${parsed.barcode}` +
        (parsed.lot ? ` LOT ${parsed.lot}` : "") +
        (parsed.expiry ? ` EXP ${parsed.expiry}` : "") +
        (parsed.serial ? ` SN ${parsed.serial}` : ""),
    );
  }
  return parsed;
}

function isNetworkErrorMessage(text) {
  const value = String(text ?? "").toLowerCase();
  return value.includes("network") || value.includes("timeout") || value.includes("fetch") ||
    value.includes("σφάλμα δικτύου") || value.includes("καθυστέρησε");
}

function setOrbState(state) {
  ORB_STATES.forEach((s) => orb.classList.remove(s));
  orb.classList.add(`state-${state}`);
}

function truncateForOrbDisplay(value, maxLen = 42) {
  const text = String(value ?? "").trim();
  if (!text) return "—";
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

function updateOrbScanDisplay(rawValue, status = "idle", normalizedValue = "") {
  if (!orbScanDisplay) return;

  orbScanDisplay.classList.remove("scan-ok", "scan-error", "scan-pending");

  const raw = String(rawValue ?? "").trim();
  const normalized = String(normalizedValue ?? "").trim();

  if (status === "pending") {
    orbScanDisplay.classList.add("scan-pending");
    orbScanDisplay.textContent = raw ? `SCAN: ${truncateForOrbDisplay(raw)}` : "Αναμονή scan…";
    orbScanDisplay.title = raw || "Αναμονή barcode από scanner";
    return;
  }

  if (status === "ok") {
    orbScanDisplay.classList.add("scan-ok");
    const shown = normalized || raw;
    orbScanDisplay.textContent = shown ? `✓ ${truncateForOrbDisplay(shown)}` : "—";
    orbScanDisplay.title = normalized && raw && normalized !== raw
      ? `Raw: ${raw}\nNormalized: ${normalized}`
      : shown;
    return;
  }

  if (status === "error") {
    orbScanDisplay.classList.add("scan-error");
    orbScanDisplay.textContent = raw
      ? `✗ ${truncateForOrbDisplay(raw)}`
      : "✗ Κενό scan";
    orbScanDisplay.title = normalized
      ? `Raw: ${raw || "(κενό)"}\nParsed: ${normalized}`
      : raw || "Δεν λήφθηκαν δεδομένα από scanner";
    return;
  }

  orbScanDisplay.textContent = raw ? truncateForOrbDisplay(raw) : "—";
  orbScanDisplay.title = raw || "Τελευταίο scan";
}

function updateOrbHookBuffer(payload = {}) {
  if (!orbHookBuffer) return;

  const buffer = String(payload.buffer ?? "");
  const length = Number.isFinite(payload.length) ? payload.length : buffer.length;
  const event = String(payload.event ?? "");

  if (event === "flush" || event === "timeout_clear") {
    lastHookBuffer = buffer;
  }

  orbHookBuffer.classList.remove("hook-live", "hook-flush", "hook-timeout");

  if (buffer) {
    orbHookBuffer.classList.add("hook-live");
    orbHookBuffer.textContent = `HOOK[${length}]: ${truncateForOrbDisplay(buffer, 36)}`;
    orbHookBuffer.title = buffer;
    return;
  }

  if (lastHookBuffer) {
    const lastLen = lastHookBuffer.length;
    if (event === "timeout_clear") {
      orbHookBuffer.classList.add("hook-timeout");
      orbHookBuffer.textContent = `TIMEOUT[${lastLen}]: ${truncateForOrbDisplay(lastHookBuffer, 32)}`;
      orbHookBuffer.title = `Buffer cleared by timeout (> threshold)\n${lastHookBuffer}`;
    } else {
      orbHookBuffer.classList.add("hook-flush");
      orbHookBuffer.textContent = `LAST[${lastLen}]: ${truncateForOrbDisplay(lastHookBuffer, 32)}`;
      orbHookBuffer.title = `Last hook buffer before Enter/Tab\n${lastHookBuffer}`;
    }
    return;
  }

  orbHookBuffer.textContent = "HOOK[0]: —";
  orbHookBuffer.title = "Live keyboard hook buffer (empty)";
}

function triggerFlash() {
  orb.classList.remove("flash-active");
  void orb.offsetWidth;
  orb.classList.add("flash-active");
  orb.addEventListener("animationend", () => orb.classList.remove("flash-active"), { once: true });
}

async function waitForLayout() {
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

async function setWindowMinSize(size) {
  if (!WINDOW?.setMinSize || !LogicalSize) return;
  try {
    if (!size) await WINDOW.setMinSize(null);
    else await WINDOW.setMinSize(new LogicalSize(size.width, size.height));
  } catch (err) {
    console.warn("[Window] min size:", err);
  }
}

function layoutContentHeight() {
  const layout = $("main-layout");
  const collapsed = drugList?.querySelector(".drug-collapsed");
  const overflow = collapsed
    ? Math.max(0, collapsed.scrollHeight - collapsed.clientHeight)
    : 0;
  return (layout?.scrollHeight ?? 0) + overflow + WINDOW_LAYOUT_PADDING_Y;
}

function visibleFloorHeight() {
  const orbHeight = (orbDock?.offsetHeight ?? 0) + WINDOW_LAYOUT_PADDING_Y;
  const bar = basketBar && !basketBar.classList.contains("hidden") ? basketBar.offsetHeight + 8 : 0;
  const card = drugList?.querySelector(".drug-item.is-expanded")?.offsetHeight ?? 0;
  const cardHeight = card > 0 ? bar + card + WINDOW_LAYOUT_PADDING_Y : 0;
  return Math.max(orbHeight, cardHeight);
}

async function readWorkArea() {
  if (!WINDOW?.currentMonitor) return null;
  try {
    const monitor = await WINDOW.currentMonitor();
    const area = monitor?.workArea;
    const scale = monitor?.scaleFactor || (await WINDOW.scaleFactor?.()) || 1;
    const rect = area?.size
      ? {
          x: area.position?.x || 0,
          y: area.position?.y || 0,
          width: area.size.width,
          height: area.size.height,
        }
      : area && Number.isFinite(area.width)
        ? area
        : null;
    if (!rect?.width || !rect?.height) return null;
    return {
      x: rect.x / scale,
      y: rect.y / scale,
      width: rect.width / scale,
      height: rect.height / scale,
    };
  } catch (err) {
    console.warn("[Window] work area:", err);
    return null;
  }
}

async function readWindowFrame() {
  if (!WINDOW?.outerPosition || !WINDOW?.outerSize) return null;
  try {
    const [pos, size, scale] = await Promise.all([
      WINDOW.outerPosition(),
      WINDOW.outerSize(),
      WINDOW.scaleFactor?.() ?? 1,
    ]);
    const factor = scale || 1;
    return {
      x: pos.x / factor,
      y: pos.y / factor,
      width: size.width / factor,
      height: size.height / factor,
    };
  } catch (err) {
    console.warn("[Window] frame:", err);
    return null;
  }
}

let applyingWindow = false;

async function applyWindowBox(width, height, minHeight) {
  const frame = await readWindowFrame();
  const workArea = await readWorkArea();
  let box = {
    x: frame ? frame.x + frame.width - width : 0,
    y: frame ? frame.y : 0,
    width,
    height,
  };
  if (workArea) {
    box = clampWindowToWorkArea({ ...box, workArea, minHeight });
  }
  if (frame && LogicalPosition && WINDOW.setPosition) {
    const moved = Math.abs(box.x - frame.x) > 1 || Math.abs(box.y - frame.y) > 1;
    if (moved) await WINDOW.setPosition(new LogicalPosition(Math.round(box.x), Math.round(box.y)));
  }
  const sizeChanged = !frame
    || Math.abs(box.width - frame.width) > 1
    || Math.abs(box.height - frame.height) > 1;
  if (sizeChanged) await WINDOW.setSize(new LogicalSize(Math.round(box.width), Math.round(box.height)));
}

async function resizeWindow(sizeKey) {
  if (loginIsOpen()) sizeKey = "login";
  if (!WINDOW || !LogicalSize || applyingWindow) return;
  const size = SIZES[sizeKey];
  applyingWindow = true;
  try {
    if (sizeKey === "login") {
      await setWindowMinSize(size);
      if (!loginIsOpen()) return;
      await WINDOW.setSize(new LogicalSize(size.width, size.height));
      return;
    }

    await setWindowMinSize(null);

    if (sizeKey === "collapsed" || sizeKey === "collapsedNote" || sizeKey === "report") {
      await applyWindowBox(size.width, size.height, size.height);
      return;
    }

    await waitForLayout();
    const contentHeight = layoutContentHeight();
    const height = Math.max(size.height, contentHeight);
    let width = size.width;
    if (sizeKey === "sidebar") {
      const contentWidth = ($("main-layout")?.scrollWidth ?? 0) + 24;
      width = Math.min(SIDEBAR_WINDOW_MAX_WIDTH, Math.max(size.width, contentWidth));
    }
    await applyWindowBox(width, height, visibleFloorHeight());
  } finally {
    applyingWindow = false;
    if (sidebarFitDeferred && sidebarOpen) {
      sidebarFitDeferred = false;
      const openChips = drugList?.querySelector(".drug-item.is-expanded .side-effect-chips");
      if (openChips && !chipLockIsPositive(openChips)) fitOpenChipList();
    }
  }
}

let sidebarResizeQueued = false;
let sidebarFitDeferred = false;

function scheduleSidebarResize() {
  if (!WINDOW || !sidebarOpen) return;
  if (applyingWindow || sidebarResizeQueued) {
    sidebarFitDeferred = true;
    return;
  }
  sidebarResizeQueued = true;
  requestAnimationFrame(() => {
    sidebarResizeQueued = false;
    if (!sidebarOpen || applyingWindow) {
      sidebarFitDeferred = true;
      return;
    }
    sidebarFitDeferred = false;
    fitOpenChipList();
    void resizeWindow("sidebar");
  });
}

function setupLayoutObserver() {
  if (typeof ResizeObserver !== "function") return;
  const observer = new ResizeObserver(() => scheduleSidebarResize());
  if (drugSidebar) observer.observe(drugSidebar);
  if (drugList) observer.observe(drugList);
  if (basketBar) observer.observe(basketBar);
  if (orbDock) observer.observe(orbDock);
}

async function writeClipboard(text) {
  try {
    const plugin = window.__TAURI__["clipboard-manager"];
    if (plugin && plugin.writeText) {
      await plugin.writeText(text);
    } else {
      await navigator.clipboard.writeText(text);
    }
  } catch (err) {
    console.warn("Clipboard write failed:", err);
  }
}

function hideManualEntryRow() {
  manualEntryRow.classList.add("hidden");
  manualNameInput.value = "";
  sidebarLookupDetail.classList.add("hidden");
  sidebarLookupDetail.textContent = "";
  pendingManualBarcode = "";
}

function showManualEntryRow(barcode, missReason = "") {
  pendingManualBarcode = barcode;
  manualEntryRow.classList.remove("hidden");
  manualNameInput.value = "";
  if (missReason) {
    sidebarLookupDetail.textContent = LOOKUP_NO_RESULTS_MESSAGE;
    sidebarLookupDetail.classList.remove("hidden");
    sidebarLookupDetail.title = "";
  } else {
    sidebarLookupDetail.classList.add("hidden");
    sidebarLookupDetail.textContent = "";
  }
  setTimeout(() => manualNameInput.focus(), 100);
}

async function openSidebar() {
  drugSidebar.classList.remove("hidden");
  void drugSidebar.offsetWidth;
  drugSidebar.classList.add("visible");
  sidebarOpen = true;
  // The scan renders while this panel is still display:none. Fit again now
  // that rows have a real width. The orb window is still the collapsed size,
  // so budget against the screen the sidebar is about to grow into.
  const room = chipFitWindowHeight(
    window.innerHeight,
    window.screen?.availHeight,
    SIZES.collapsed.height,
  );
  fitOpenChipList({ windowHeight: room });
  await resizeWindow("sidebar");
  const openChips = drugList?.querySelector(".drug-item.is-expanded .side-effect-chips");
  if (openChips && !chipLockIsPositive(openChips)) fitOpenChipList({ windowHeight: room });
}

async function collapseSidebar() {
  drugSidebar.classList.remove("visible", "has-cards");
  drugSidebar.classList.add("hidden");
  sidebarOpen = false;
  scannedDrugs = [];
  activeDrugId = null;
  expandedDrugId = null;
  userPinnedExpansion = false;
  drugList.innerHTML = "";
  if (basketBar) {
    basketBar.classList.add("hidden");
    basketBar.replaceChildren();
  }
  hideManualEntryRow();
  await resizeWindow(idleSizeKey());
}

async function startNewCustomer() {
  await collapseSidebar();
}

function createDrugEntry(lookupResult, barcode, trace = {}) {
  const excerpt = lookupResult.side_effects || null;
  const useful = Boolean(excerpt) && !excerptNeedsRicherSource(excerpt);
  return {
    id: createDrugId(),
    barcode,
    found: lookupResult.found,
    productName: lookupResult.product_name || "",
    activeIngredient: lookupResult.active_ingredient || "",
    atcCode: lookupResult.atc_code || "",
    lot: trace.lot || "",
    expiry: trace.expiry || "",
    serial: trace.serial || "",
    sideEffects: useful ? excerpt : null,
    sideEffectsStatus: useful ? "done" : excerpt ? "loading" : "idle",
    sideEffectsFallback: useful ? null : excerpt,
    scannedAt: new Date().toISOString(),
    recommendation: null,
    errorMessage: null,
    status: "idle",
  };
}

function traceFrom(lookupResult, normalized) {
  return {
    lot: lookupResult?.lot || normalized?.lot || "",
    expiry: lookupResult?.expiry || normalized?.expiry || "",
    serial: lookupResult?.serial || normalized?.serial || "",
  };
}

function applyTrace(drug, trace) {
  if (!drug || !trace) return;
  if (trace.lot) drug.lot = trace.lot;
  if (trace.expiry) drug.expiry = trace.expiry;
  if (trace.serial) drug.serial = trace.serial;
}

function highlightDrugRow(drugId) {
  const el = drugList.querySelector(`[data-drug-id="${drugId}"]`);
  if (!el) return;
  el.classList.remove("highlight");
  void el.offsetWidth;
  el.classList.add("highlight");
  el.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

function cardTitle(fullName) {
  const raw = String(fullName ?? "").trim();
  if (!raw) return "—";
  if (raw.length <= 42 && !/\b(?:BT|BLISTER|ΣΕ)\b/i.test(raw)) return raw;
  return shortDisplayName(raw);
}

function chipCountFor(drug) {
  if (!drug?.sideEffects) return 0;
  return sideEffectBullets(drug.sideEffects).length;
}

function drugMetaText(drug) {
  const count = scannedDrugs.length;
  const index = scannedDrugs.findIndex((item) => item.id === drug.id) + 1;
  return cardMetaLine({
    formLabel: count > 1 ? "" : drug.formLabel || dosageFormLabel(drug.productName),
    clock: formatScanClock(drug.scannedAt),
    index: count > 1 ? index : 0,
    count,
  });
}

function drugTraceText(drug) {
  return traceabilityLine({
    expiry: drug?.expiry,
    lot: drug?.lot,
    serial: drug?.serial,
  });
}

const RECOMMENDATION_LINE_PX = 21;
const RECOMMENDATION_TEXT_WIDTH = 304;

function recommendationFitsTwoLines(text) {
  const probe = document.createElement("p");
  probe.className = "recommendation-text";
  probe.textContent = text;
  probe.style.position = "absolute";
  probe.style.left = "-9999px";
  probe.style.top = "0";
  probe.style.visibility = "hidden";
  probe.style.display = "block";
  probe.style.width = `${RECOMMENDATION_TEXT_WIDTH}px`;
  probe.style.margin = "0";
  probe.style.padding = "0";
  probe.style.fontSize = "15px";
  probe.style.lineHeight = `${RECOMMENDATION_LINE_PX}px`;
  probe.style.whiteSpace = "normal";
  document.body.appendChild(probe);
  const height = probe.getBoundingClientRect().height;
  probe.remove();
  if (height < 1) {
    const charsPerLine = Math.floor(RECOMMENDATION_TEXT_WIDTH / 8);
    return text.length <= charsPerLine * 2;
  }
  return Math.round(height / RECOMMENDATION_LINE_PX) <= 2;
}

function makeTag(text, suggestion, options = {}) {
  const tag = document.createElement("span");
  const classes = ["drug-tag"];
  if (suggestion) classes.push("is-suggestion");
  if (options.pending) classes.push("is-pending");
  tag.className = classes.join(" ");
  tag.textContent = text;
  if (options.title) tag.title = options.title;
  if (options.label) tag.setAttribute("aria-label", options.label);
  if (options.role) tag.setAttribute("role", options.role);
  return tag;
}

function createCollapsedDrug(drug) {
  const item = document.createElement("div");
  item.className = "drug-item is-collapsed";
  item.dataset.drugId = drug.id;

  const row = document.createElement("button");
  row.type = "button";
  row.className = "drug-row";

  const name = document.createElement("span");
  name.className = "drug-row-name";
  name.textContent = cardTitle(drug.productName || drug.barcode);
  name.title = drug.productName || drug.barcode;

  const tags = document.createElement("span");
  tags.className = "drug-row-tags";
  const kind = basketSuggestionKind(drug);
  if (kind === "ready") {
    tags.appendChild(
      makeTag("💡", true, { title: "Πρόταση", label: "Πρόταση", role: "img" }),
    );
  } else if (kind === "pending") {
    tags.appendChild(makeTag("💡 Δες πρόταση", false, { pending: true }));
  } else {
    tags.appendChild(makeTag("Χωρίς πρόταση", false));
  }
  const chipCount = chipCountFor(drug);
  const countLabel = collapsedSideEffectCountLabel(chipCount);
  if (countLabel) {
    tags.appendChild(makeTag(countLabel, false, { title: sideEffectCountLabel(chipCount) }));
  }

  const chevron = document.createElement("span");
  chevron.className = "drug-row-chev";
  chevron.textContent = "▾";
  chevron.setAttribute("aria-hidden", "true");

  row.append(name, tags, chevron);
  row.addEventListener("click", (event) => {
    event.stopPropagation();
    void requestRecommendation(drug.id);
  });

  item.appendChild(row);
  return item;
}

function fillSideEffects(effectsBlock, drug) {
  const label = document.createElement("p");
  label.className = "side-effects-label";
  label.textContent = "Συχνές παρενέργειες";

  const effectsText = document.createElement("p");
  effectsText.className = "side-effects-text is-hidden";

  const chips = document.createElement("div");
  chips.className = "side-effect-chips is-hidden";

  const missing = drug.manualEntry && drug.sideEffectsStatus === "empty" && !drug.sideEffects;
  if (missing) {
    effectsBlock.classList.add("is-missing");
    effectsText.textContent = MANUAL_NAME_NOT_FOUND_MESSAGE;
    effectsText.classList.remove("is-hidden");
    effectsBlock.append(effectsText);
    return;
  }

  effectsBlock.append(label);

  if (drug.sideEffectsStatus === "loading" && !drug.sideEffects) {
    effectsBlock.classList.add("loading");
    effectsText.textContent = "Αναζήτηση παρενεργειών…";
    effectsText.classList.add("is-note");
    effectsText.classList.remove("is-hidden");
    effectsBlock.append(effectsText);
    return;
  }

  const bullets = cardFacts(drug).chips;
  if (bullets.length) {
    chips.classList.remove("is-hidden");
    chips.replaceChildren(
      ...bullets.map((text) => {
        const chip = document.createElement("span");
        chip.className = "side-effect-chip";
        chip.textContent = text;
        return chip;
      }),
    );
    effectsBlock.append(chips);
    return;
  }

  if (drug.sideEffects || drug.sideEffectsStatus === "empty") {
    effectsText.textContent = SIDE_EFFECTS_FALLBACK;
    effectsText.classList.add("is-fallback");
    effectsText.classList.remove("is-hidden");
    effectsBlock.append(effectsText);
    return;
  }

  effectsBlock.classList.add("is-hidden");
}

function fillSuggestion(recBlock, drug) {
  const show =
    drug.status === "loading" ||
    (drug.status === "done" && drug.recommendation) ||
    (drug.status === "error" && drug.errorMessage);
  if (!show) {
    recBlock.classList.add("is-hidden");
    return;
  }

  const label = document.createElement("p");
  label.className = "drug-suggestion-label";
  label.textContent = "💡 Πρόταση στον πελάτη";

  const recText = document.createElement("p");
  recText.className = "recommendation-text";

  const recMore = document.createElement("button");
  recMore.type = "button";
  recMore.className = "recommendation-more is-hidden";
  recMore.addEventListener("click", (event) => {
    event.stopPropagation();
    const current = findDrugById(drug.id);
    if (!current) return;
    current.recommendationExpanded = true;
    renderDrugList();
    void resizeWindow("sidebar");
  });

  if (drug.status === "loading") {
    recText.textContent = "Αναμονή πρότασης…";
  } else if (drug.status === "error") {
    recBlock.classList.add("is-error");
    recText.textContent = drug.errorMessage;
  } else {
    const recommendation = visibleRecommendation(cardFacts(drug).recommendation, {
      expanded: Boolean(drug.recommendationExpanded),
      fits: recommendationFitsTwoLines,
    });
    recBlock.classList.toggle("is-expanded", Boolean(drug.recommendationExpanded));
    recText.textContent = recommendation.text;
    if (recommendation.moreLabel) {
      recMore.textContent = recommendation.moreLabel;
      recMore.classList.remove("is-hidden");
    }
  }

  recBlock.append(label, recText, recMore);
}

function createExpandedDrug(drug) {
  const item = document.createElement("div");
  item.className = "drug-item is-expanded";
  item.dataset.drugId = drug.id;

  const card = document.createElement("article");
  card.className = "drug-card";
  const missing = drug.manualEntry && drug.sideEffectsStatus === "empty" && !drug.sideEffects;
  if (missing) card.classList.add("is-missing");

  const header = document.createElement("div");
  header.className = "drug-card-hd";

  const titles = document.createElement("div");
  titles.className = "drug-card-titles";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "drug-name-btn";
  const facts = cardFacts(drug);
  btn.textContent = cardTitle(facts.productName || facts.barcode);
  btn.title = facts.productName || facts.barcode;
  btn.disabled = processing && drug.status === "loading";
  btn.classList.toggle("active", drug.id === activeDrugId);
  btn.classList.toggle("loading", drug.status === "loading");
  btn.addEventListener("click", (event) => {
    event.stopPropagation();
    void requestRecommendation(drug.id);
  });

  const meta = document.createElement("p");
  meta.className = "drug-meta";
  meta.textContent = drugMetaText(drug);
  if (!meta.textContent) meta.classList.add("is-hidden");

  const trace = document.createElement("p");
  trace.className = "drug-meta";
  trace.textContent = drugTraceText(drug);
  if (!trace.textContent) trace.classList.add("is-hidden");

  titles.append(btn, meta, trace);

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "drug-card-toggle";
  const single = scannedDrugs.length < 2;
  toggle.textContent = single ? "×" : "▴";
  toggle.setAttribute("aria-label", single ? "Κλείσιμο" : "Σύμπτυξη");
  toggle.addEventListener("click", (event) => {
    event.stopPropagation();
    if (single) {
      void startNewCustomer();
      return;
    }
    userPinnedExpansion = true;
    const index = scannedDrugs.findIndex((item) => item.id === drug.id);
    const next = scannedDrugs[index + 1] || scannedDrugs.find((item) => item.id !== drug.id);
    expandedDrugId = next?.id || drug.id;
    renderDrugList();
    void resizeWindow("sidebar");
  });

  header.append(titles, toggle);

  const recBlock = document.createElement("div");
  recBlock.className = "drug-suggestion";
  fillSuggestion(recBlock, drug);

  const effectsBlock = document.createElement("div");
  effectsBlock.className = "drug-side-effects";
  fillSideEffects(effectsBlock, drug);

  const footer = document.createElement("p");
  footer.className = "drug-card-ft";
  footer.textContent = SIDE_EFFECTS_TRUST_LINE;

  card.append(header);
  if (!recBlock.classList.contains("is-hidden")) card.append(recBlock);
  if (!effectsBlock.classList.contains("is-hidden")) card.append(effectsBlock);
  if (!missing) card.append(footer);
  item.appendChild(card);
  return item;
}

const CHIP_ROW_GAP = 6;

function unwrapChipRows(scroller) {
  const rows = [...scroller.querySelectorAll(".side-effect-row")];
  if (rows.length === 0) return;
  scroller.replaceChildren(...rows.flatMap((row) => [...row.children]));
}

function layoutChipRows(scroller) {
  const chips = [...scroller.querySelectorAll(":scope > .side-effect-chip")];
  if (chips.length === 0) return;
  const groups = [];
  for (const chip of chips) {
    const top = chip.offsetTop;
    const last = groups[groups.length - 1];
    if (!last || Math.abs(last.top - top) > 2) groups.push({ top, items: [chip] });
    else last.items.push(chip);
  }
  scroller.replaceChildren(
    ...groups.map((group) => {
      const row = document.createElement("div");
      row.className = "side-effect-row";
      row.append(...group.items);
      return row;
    }),
  );
}

function verticalBox(el, props) {
  if (!el) return 0;
  const style = getComputedStyle(el);
  return props.reduce((sum, prop) => sum + (parseFloat(style[prop]) || 0), 0);
}

function chipListCanMeasure(el) {
  if (!el || typeof el.getClientRects !== "function") return false;
  if (el.getClientRects().length === 0) return false;
  return el.getBoundingClientRect().width >= 1;
}

function releaseChipLock(chips) {
  unwrapChipRows(chips);
  chips.style.height = "";
  chips.style.maxHeight = "";
  chips.style.flexDirection = "";
  chips.style.flexWrap = "";
}

function chipLockIsPositive(chips) {
  const max = parseFloat(chips?.style?.maxHeight);
  return Number.isFinite(max) && max > 0;
}

/** Size the open chip list to whole rows, leaving the collapsed products on screen. */
function fitOpenChipList(options = {}) {
  const chips = drugList?.querySelector(".drug-item.is-expanded .side-effect-chips");
  const collapsed = drugList?.querySelector(".drug-collapsed");
  const card = chips?.closest(".drug-card");
  if (collapsed) {
    collapsed.style.maxHeight = "";
    collapsed.style.flexShrink = "";
  }
  if (!chips || chips.classList.contains("is-hidden") || !card) return;

  // display:none (the closed sidebar) reports every row as 0px tall. Writing
  // that as max-height hides the chips after the panel opens.
  if (!chipListCanMeasure(chips)) {
    releaseChipLock(chips);
    return;
  }

  const sidebarMax = drugSidebar?.style.maxHeight ?? "";
  const cardMax = card.style.maxHeight;
  if (drugSidebar) drugSidebar.style.maxHeight = "none";
  card.style.maxHeight = "none";
  unwrapChipRows(chips);
  chips.style.maxHeight = "none";
  chips.style.height = "auto";
  chips.style.flexDirection = "row";
  chips.style.flexWrap = "wrap";

  const looseChips = chips.querySelectorAll(":scope > .side-effect-chip").length;
  if (looseChips === 0) {
    chips.style.flexDirection = "";
    chips.style.flexWrap = "";
    if (drugSidebar) drugSidebar.style.maxHeight = sidebarMax;
    card.style.maxHeight = cardMax;
    return;
  }
  layoutChipRows(chips);
  chips.style.flexDirection = "";
  chips.style.flexWrap = "";

  const rows = [...chips.querySelectorAll(".side-effect-row")];
  const rowHeights = rows.map((row) => row.offsetHeight);
  let chrome = verticalBox(card, ["borderTopWidth", "borderBottomWidth"]);
  for (const child of card.children) {
    chrome += child.contains(chips) ? child.offsetHeight - chips.offsetHeight : child.offsetHeight;
  }

  const requested = Number(options.windowHeight);
  const windowHeight = Number.isFinite(requested) && requested > 0 ? requested : window.innerHeight;
  const rootPad = verticalBox(document.querySelector(".app-root"), ["paddingTop", "paddingBottom"]);
  const sidebarRoom = Math.min(panelMaxHeight(windowHeight), Math.max(0, windowHeight - rootPad));
  const basketHeight = basketBar && !basketBar.classList.contains("hidden") ? basketBar.offsetHeight : 0;
  const sidebarGap = basketHeight > 0 ? verticalBox(drugSidebar, ["rowGap"]) || 8 : 0;
  const listGap = collapsed ? verticalBox(drugList, ["rowGap"]) || 8 : 0;
  const listPad = verticalBox(drugList, ["paddingTop", "paddingBottom"]);
  const collapsedHeight = collapsed ? collapsed.scrollHeight : 0;
  const productCount = scannedDrugs.length;
  const expanded = chips.closest(".drug-item");
  if (expanded) expanded.style.flexShrink = "";

  let budget = soloChipBudget(windowHeight);
  if (productCount >= 2 && collapsed) {
    const occupied = sidebarGap + basketHeight + listPad + listGap + chrome + collapsedHeight;
    const outside = Math.max(0, panelMaxHeight(windowHeight) - sidebarRoom);
    const room = sharedChipBudget(windowHeight, occupied + outside);
    const minChips = chipViewportHeight(rowHeights.slice(0, 1), CHIP_ROW_GAP, Number.POSITIVE_INFINITY);
    budget = room;
    if (room < minChips) {
      budget = minChips;
      const collapsedRoom = Math.max(0, sidebarRoom - (occupied - collapsedHeight) - minChips);
      if (collapsedHeight > collapsedRoom) collapsed.style.maxHeight = `${Math.floor(collapsedRoom)}px`;
    }
    collapsed.style.flexShrink = "0";
    if (expanded) expanded.style.flexShrink = "0";
  }

  const lock = chipScrollerLock(rowHeights, CHIP_ROW_GAP, budget);
  if (!lock) {
    releaseChipLock(chips);
    if (drugSidebar) drugSidebar.style.maxHeight = sidebarMax;
    card.style.maxHeight = cardMax;
    return;
  }
  chips.style.height = lock.height == null ? "" : `${lock.height}px`;
  chips.style.maxHeight = `${lock.maxHeight}px`;

  if (drugSidebar) drugSidebar.style.maxHeight = sidebarMax;
  card.style.maxHeight = cardMax;
}

function renderBasketBar() {
  if (!basketBar) return;
  basketBar.replaceChildren();
  if (scannedDrugs.length < 2) {
    basketBar.classList.add("hidden");
    return;
  }
  basketBar.classList.remove("hidden");

  const label = document.createElement("p");
  label.className = "basket-label";
  const title = document.createElement("span");
  title.textContent = "Πελάτης · ";
  const count = document.createElement("span");
  count.className = "basket-count";
  count.textContent = basketCountLabel(scannedDrugs.length);
  label.append(title, count);

  const button = document.createElement("button");
  button.type = "button";
  button.className = "basket-new";
  button.textContent = "+ Νέος πελάτης";
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    void startNewCustomer();
  });
  basketBar.append(label, button);
}

function renderDrugList() {
  if (!expandedDrugId || !scannedDrugs.some((drug) => drug.id === expandedDrugId)) {
    if (!userPinnedExpansion) {
      expandedDrugId = chooseExpandedId(scannedDrugs, {
        previousExpandedId: expandedDrugId,
      });
    }
  }
  if (scannedDrugs.length >= 2) {
    expandedDrugId = basketExpandedId(scannedDrugs, expandedDrugId);
  }
  renderBasketBar();
  drugSidebar?.classList.toggle("has-cards", scannedDrugs.length > 0);
  drugList.innerHTML = "";
  if (scannedDrugs.length === 0) return;
  const newestId = latestDrugId(scannedDrugs);
  const open = scannedDrugs.find((drug) => drug.id === expandedDrugId) || scannedDrugs[0];
  const openEl = createExpandedDrug(open);
  openEl.classList.toggle("is-latest", open.id === newestId);
  drugList.appendChild(openEl);
  const collapsed = scannedDrugs.filter((drug) => drug.id !== open.id);
  if (collapsed.length === 0) {
    fitOpenChipList();
    return;
  }
  const scroller = document.createElement("div");
  scroller.className = "drug-collapsed";
  for (const drug of collapsed) {
    const el = createCollapsedDrug(drug);
    el.classList.toggle("is-latest", drug.id === newestId);
    scroller.appendChild(el);
  }
  drugList.appendChild(scroller);
  fitOpenChipList();
}

function appendDrug(drug) {
  if (!drug.scannedAt) drug.scannedAt = new Date().toISOString();
  const previousExpandedId = expandedDrugId;
  scannedDrugs.unshift(drug);
  userPinnedExpansion = false;
  expandedDrugId = openCardAfterScan(scannedDrugs, drug.id, previousExpandedId)?.id || drug.id;
  renderDrugList();
  const el = drugList.querySelector(`[data-drug-id="${drug.id}"]`);
  el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

function applyCachedDrugClick(drug) {
  activeDrugId = drug.id;
  renderDrugList();
  if (drug.recommendation) {
    writeClipboard(drug.recommendation);
  }
}

async function handleLookupResult(lookupResult, barcode, trace = {}) {
  hideManualEntryRow();

  if (await noteApiAuthFailure(lookupResult.miss_reason, "")) {
    setOrbState("error");
    return;
  }

  if (isLicenseInactiveMessage(lookupResult.miss_reason)) {
    const status = await invoke("get_pharmacy_status");
    applyPharmacyStatus(status);
    setOrbState("error");
    return;
  }

  const existing = findDrugByBarcode(barcode);
  if (existing) {
    applyTrace(existing, trace);
    userPinnedExpansion = true;
    expandedDrugId = existing.id;
    renderDrugList();
    void loadSideEffects(existing);
    highlightDrugRow(existing.id);
    setOrbState("success");
    triggerFlash();
    setTimeout(() => setOrbState("idle"), 400);
    if (!sidebarOpen) await openSidebar();
    else await resizeWindow("sidebar");
    return;
  }

  if (lookupResult.found) {
    const drug = createDrugEntry(lookupResult, barcode, trace);
    appendDrug(drug);
    if (!sidebarOpen) await openSidebar();
    else await resizeWindow("sidebar");
    void loadSideEffects(drug);
    setOrbState("success");
    triggerFlash();
    setTimeout(() => setOrbState("idle"), 400);
    return;
  }

  if (!sidebarOpen) await openSidebar();
  showManualEntryRow(barcode, lookupResult.miss_reason || "");
  await resizeWindow("sidebar");
  setOrbState("idle");
}

function addManualDrugFromInput() {
  const name = manualNameInput.value.trim();
  if (!name) {
    manualNameInput.focus();
    return null;
  }

  const barcode = barcodeForManualName({
    pendingBarcode: pendingManualBarcode,
    name,
    drugs: scannedDrugs,
  });
  const existing = scannedDrugs.find(
    (d) => d.barcode === barcode && d.productName.toLowerCase() === name.toLowerCase(),
  );
  if (existing) {
    hideManualEntryRow();
    highlightDrugRow(existing.id);
    return existing;
  }

  const drug = {
    id: createDrugId(),
    barcode,
    found: false,
    productName: name,
    activeIngredient: "",
    atcCode: "",
    sideEffects: null,
    sideEffectsStatus: "idle",
    manualEntry: true,
    scannedAt: new Date().toISOString(),
    recommendation: null,
    errorMessage: null,
    status: "idle",
  };
  appendDrug(drug);
  hideManualEntryRow();
  return drug;
}

async function openManualEntry() {
  if (processing) return;

  if (sidebarOpen && !manualEntryRow.classList.contains("hidden")) {
    manualNameInput.focus();
    return;
  }

  if (!sidebarOpen) {
    await openSidebar();
  }

  showManualEntryRow(MANUAL_ENTRY_BARCODE, "");
  await resizeWindow("sidebar");
}

async function showScanError(errorMessage) {
  setOrbState("error");
  triggerFlash();
  setTimeout(() => setOrbState("idle"), 650);
  console.error("[Scan] Error:", errorMessage);
}

function applySideEffectFallback(drug) {
  const fallback = String(drug.sideEffectsFallback || "").trim();
  if (fallback && sideEffectBullets(fallback).length) {
    drug.sideEffects = fallback;
    drug.sideEffectsStatus = "done";
    return;
  }
  drug.sideEffects = null;
  drug.sideEffectsStatus = "empty";
}

function loadSideEffects(drug) {
  if (!drug) return Promise.resolve();
  if (drug.sideEffects && !excerptNeedsRicherSource(drug.sideEffects)) {
    return Promise.resolve();
  }
  if (drug.sideEffectsRicherTried) return Promise.resolve();
  if (sideEffectLoads.has(drug.id)) {
    return sideEffectLoads.get(drug.id);
  }

  drug.sideEffectsRicherTried = true;
  drug.sideEffects = null;
  drug.sideEffectsStatus = "loading";
  renderDrugList();

  const job = invoke("fetch_side_effects", {
    barcode: drug.barcode,
    productName: drug.productName || null,
    nameOnly: drug.manualEntry === true,
  })
    .then(async (result) => {
      const text = String(result?.side_effects || "").trim();
      if (text && sideEffectBullets(text).length) {
        drug.sideEffects = text;
        drug.sideEffectsStatus = "done";
        if (result.active_ingredient && !drug.activeIngredient) {
          drug.activeIngredient = result.active_ingredient;
        }
        if (result.atc_code && !drug.atcCode) {
          drug.atcCode = result.atc_code;
        }
        if (result.product_name && !drug.productName) {
          drug.productName = result.product_name;
        }
      } else {
        applySideEffectFallback(drug);
      }
    })
    .catch((err) => {
      console.warn("[SideEffects] fetch failed:", err);
      applySideEffectFallback(drug);
    })
    .finally(async () => {
      sideEffectLoads.delete(drug.id);
      renderDrugList();
      if (sidebarOpen) await resizeWindow("sidebar");
    });

  sideEffectLoads.set(drug.id, job);
  return job;
}

async function requestRecommendation(drugId) {
  if (processing) return;

  const drug = findDrugById(drugId);
  if (!drug) return;

  expandedDrugId = drugId;
  userPinnedExpansion = true;
  activeDrugId = drugId;

  if (drug.status === "done" && drug.recommendation) {
    applyCachedDrugClick(drug);
    return;
  }

  if (drug.status === "error" && drug.errorMessage) {
    renderDrugList();
    return;
  }

  processing = true;
  drug.status = "loading";
  renderDrugList();
  setOrbState("thinking");

  await loadSideEffects(drug);
  if (drug.manualEntry && drug.sideEffectsStatus === "empty") {
    activeDrugId = null;
    drug.status = "idle";
    drug.recommendation = null;
    drug.errorMessage = null;
    processing = false;
    setOrbState("idle");
    renderDrugList();
    await resizeWindow("sidebar");
    return;
  }
  console.log(`[Recommend] barcode=${drug.barcode} product_name="${drug.productName}"`);

  try {
    let timeoutId;
    const result = await Promise.race([
      invoke("get_recommendation", {
        barcode: drug.barcode,
        productName: drug.productName || null,
        activeIngredient: drug.activeIngredient || null,
        atcCode: drug.atcCode || null,
        sideEffects: drug.sideEffects || null,
      }),
      new Promise((_, reject) => {
        timeoutId = setTimeout(() => {
          reject(new Error("Η αναζήτηση καθυστέρησε ή μπλοκαρίστηκε από το δίκτυο."));
        }, RECOMMENDATION_TIMEOUT_MS);
      }),
    ]);
    if (timeoutId) clearTimeout(timeoutId);

    if (result?.success) {
      drug.recommendation = result.recommendation || "";
      drug.errorMessage = null;
      drug.status = "done";
      if (result.product_name && !drug.productName) {
        drug.productName = result.product_name;
      }
      await writeClipboard(drug.recommendation);
      setOrbState("success");
      triggerFlash();
      setTimeout(() => setOrbState("idle"), 400);
    } else {
      const msg = result?.error_message || result?.message || PRODUCT_NOT_FOUND_MESSAGE;
      if (await noteApiAuthFailure(msg, result?.raw_response)) {
        drug.errorMessage = msg;
        drug.recommendation = null;
        drug.status = "error";
        setOrbState("error");
        triggerFlash();
        setTimeout(() => setOrbState("idle"), 650);
        return;
      }
      if (isLicenseInactiveMessage(msg) || isLicenseInactiveMessage(result?.raw_response)) {
        const status = await invoke("get_pharmacy_status");
        applyPharmacyStatus(status);
        drug.errorMessage = LICENSE_INACTIVE_MESSAGE;
        drug.recommendation = null;
        drug.status = "error";
        setOrbState("error");
        triggerFlash();
        setTimeout(() => setOrbState("idle"), 650);
        return;
      }
      drug.errorMessage = msg;
      drug.recommendation = null;
      drug.status = "error";
      setOrbState("error");
      triggerFlash();
      setTimeout(() => setOrbState("idle"), 650);
    }
  } catch (err) {
    console.error("[Recommend] Exception:", err);
    const errText = String(err ?? "");
    const message = isNetworkErrorMessage(errText) ? NETWORK_ERROR_MESSAGE : errText || NETWORK_ERROR_MESSAGE;
    drug.errorMessage = message;
    drug.recommendation = null;
    drug.status = "error";
    setOrbState("error");
    triggerFlash();
    setTimeout(() => setOrbState("idle"), 650);
  } finally {
    processing = false;
    if (!findDrugById(drugId) || !sidebarOpen) return;
    renderDrugList();
    await resizeWindow("sidebar");
  }
}

async function processBarcode(rawBarcode) {
  const legacyReady = authMode === "legacy" && pharmacyActivated && pharmacyLicenseValid;
  if (!scansEnabled && !legacyReady) return;
  if (lookupInFlight) return;

  updateOrbScanDisplay(rawBarcode, "pending");

  const normalized = normalizeBarcodeInput(rawBarcode);
  if (!normalized.ok) {
    console.log("[Scan] Rejected:", normalized);
    updateOrbScanDisplay(rawBarcode, "error", normalized.barcode || normalized.debugInfo);
    await showScanError(normalized.errorMessage);
    return;
  }

  const barcodeHint = normalized.barcode;
  lastAcceptedBarcode = barcodeHint;
  updateOrbScanDisplay(rawBarcode, "ok", barcodeHint);
  console.log(`[Scan] Accepted: ${barcodeHint}`);

  lookupInFlight = true;
  try {
    setOrbState("thinking");

    const lookupResult = await invoke("lookup_barcode", {
      barcode: normalized.submit || rawBarcode,
    });
    console.log("[Lookup] Result:", lookupResult);
    if (!lookupResult.found) {
      console.log("[Lookup] Miss reason:", lookupResult.miss_reason || "(none)");
    }
    const barcode = lookupResult.normalized_barcode || barcodeHint;
    lastAcceptedBarcode = barcode;
    await handleLookupResult(lookupResult, barcode, traceFrom(lookupResult, normalized));
  } catch (err) {
    console.error("[Lookup] Exception:", err);
    await showScanError(String(err));
  } finally {
    lookupInFlight = false;
  }
}

function setupDrag() {
  document.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    const target = e.target;
    if (target.closest("#sidebar-close-btn")) return;
    if (target.closest("#profile-badge")) return;
    if (target.closest(".orb-chrome-btn")) return;
    if (target.closest("#scan-fallback")) return;
    if (target.closest("#manual-name-input")) return;
    if (target.closest("#activation-key-input")) return;
    if (target.closest("#activation-submit-btn")) return;
    if (target.closest("#login-overlay")) return;
    if (target.closest("#report-overlay")) return;
    if (target.closest("#settings-menu")) return;
    if (target.closest("#report-menu-btn")) return;
    if (target.closest("#logout-btn")) return;
    if (target.closest(".basket-bar")) return;
    if (target.closest(".drug-name-btn")) return;
    if (target.closest(".drug-card-toggle")) return;
    if (target.closest(".drug-row")) return;
    if (target.closest(".drug-suggestion")) return;
    if (target.closest(".drug-side-effects")) return;
    if (target.closest(".drug-list")) return;

    if (target.closest("[data-drag-region]")) {
      e.preventDefault();
      WINDOW?.startDragging();
    }
  });
}

function setupPanelControls() {
  $("sidebar-close-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    collapseSidebar();
  });

  manualNameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const value = manualNameInput.value;
      const parsed = normalizeBarcodeInput(value);
      if (parsed.ok) {
        manualNameInput.value = "";
        processBarcode(parsed.submit || value);
        return;
      }
      const drug = addManualDrugFromInput();
      if (drug) {
        resizeWindow("sidebar").then(() => requestRecommendation(drug.id));
      }
    }
  });
}

function setupWindowChrome() {
  $("orb-manual-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    e.preventDefault();
    openManualEntry();
  });

  $("orb-minimize-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    e.preventDefault();
    WINDOW?.minimize();
  });

  $("orb-close-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    e.preventDefault();
    WINDOW?.close();
  });
}

function setupProfileBadge() {
  // UI hidden — re-enable with #profile-badge in index.html
  // profileBadge.addEventListener("click", async (e) => {
  //   e.stopPropagation();
  //   const name = await invoke("toggle_profile");
  //   updateProfileBadge(name);
  // });
}

function updateProfileBadge(name) {
  if (!profileBadge) return;
  profileBadge.textContent = name;
  profileBadge.classList.toggle("prod", name === "PROD");
}

function setupScanFallback() {
  scanFallback.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const value = scanFallback.value;
      scanFallback.value = "";
      processBarcode(value);
    }
  });
}

async function init() {
  console.log("[pharmaBuddy] Initializing...");

  setupDrag();
  setupWindowChrome();
  setupPanelControls();
  setupProfileBadge();
  setupScanFallback();
  setupActivationOverlay();
  setupLogin();
  setupSettingsMenu();
  setupReport();
  setupLayoutObserver();

  const preview = browserPreview();
  if (preview) {
    renderPreview(preview);
    return;
  }

  const gate = await invoke("get_auth_gate");
  applyAuthGate(gate);
  if (gate?.mode === "legacy") {
    await checkPharmacyOnStartup();
  }

  // Profile badge hidden — default profile is PROD (env_config.rs)
  // const profile = await invoke("get_profile");
  // updateProfileBadge(profile);

  await listen("barcode-scanned", (event) => {
    console.log("[Hook] barcode-scanned event:", event.payload);
    processBarcode(event.payload);
  });

  await listen("scan-attempt", (event) => {
    const payload = event.payload || {};
    console.log("[Hook] scan-attempt:", payload);
    if (payload.accepted === false) {
      // updateOrbScanDisplay(payload.raw || "", "error", payload.reason || "");
    }
  });

  // Debug: hook-buffer UI hidden — re-enable with #orb-hook-buffer in index.html
  // await listen("hook-buffer", (event) => {
  //   console.log("[Hook] hook-buffer:", event.payload);
  //   updateOrbHookBuffer(event.payload || {});
  // });

  setOrbState("idle");
  await resizeWindow(loginIsOpen() ? "login" : "collapsed");
  void startUpdateWatch();

  console.log("[pharmaBuddy] Widget ready");
}

init();

// LINUX_KEYSTROKE_SCAN
(function setupLinuxKeystrokeScan() {
  if (/Windows/i.test(navigator.userAgent)) return;

  const thresholdMs = 400;
  let buffer = "";
  let lastAt = 0;

  window.addEventListener("keydown", (e) => {
    const tag = e.target?.tagName || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || e.target?.isContentEditable) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const now = Date.now();
    if (lastAt && now - lastAt > thresholdMs) buffer = "";
    lastAt = now;

    if (e.key === "Enter" || e.key === "Tab") {
      const raw = buffer;
      buffer = "";
      if (raw.length > 3) {
        e.preventDefault();
        processBarcode(raw);
      }
      return;
    }

    if (e.key.length === 1 && /[0-9a-zA-Z]/.test(e.key)) {
      buffer += e.key.toUpperCase();
      e.preventDefault();
    }
  });
})();
