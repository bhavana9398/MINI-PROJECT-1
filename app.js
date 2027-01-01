import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  writeBatch,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { auth, db, isFirebaseConfigured } from "./firebase-config.js";

const MAX_IMAGE_WIDTH = 800;
const JPEG_QUALITY = 0.78;
const MAX_FIRESTORE_PHOTO_CHARS = 750000;
const SOON_THRESHOLD_DAYS = 7;

/** @type {import("https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js").User | null} */
let currentUser = null;
/** @type {(() => void) | null} */
let unsubscribeWarranties = null;

/** @type {Array<{id: string, userId?: string, productName: string, purchaseDate: string, warrantyMonths: number, notes: string, photoDataUrl: string, createdAt: string}>} */
let items = [];
let currentFilter = "all";
let searchQuery = "";
let pendingPhotoDataUrl = "";
let bannerDismissed = false;
let lastDeletedItem = null;
let toastTimer = null;
let hasNotifiedOnLoad = false;

// Auth & Shell DOM References
const firebaseConfigWarning = document.getElementById("firebase-config-warning");
const authLoading = document.getElementById("auth-loading");
const authGate = document.getElementById("auth-gate");
const dashboardContent = document.getElementById("dashboard-content");

const authGuestActions = document.getElementById("auth-guest-actions");
const authUserActions = document.getElementById("auth-user-actions");
const userAvatar = document.getElementById("user-avatar");
const userDisplayNameEl = document.getElementById("user-display-name");
const dashboardUserNameEl = document.getElementById("dashboard-user-name");
const logoutBtn = document.getElementById("logout-btn");

// Dashboard DOM References
const alertBanner = document.getElementById("alert-banner");
const alertTitle = document.getElementById("alert-title");
const alertMessage = document.getElementById("alert-message");
const enableNotifBtn = document.getElementById("enable-notif-btn");
const viewUrgentBtn = document.getElementById("view-urgent-btn");
const dismissAlertBtn = document.getElementById("dismiss-alert-btn");

const notifStatusBtn = document.getElementById("notif-status-btn");
const notifStatusLabel = document.getElementById("notif-status-label");
const exportBtn = document.getElementById("export-btn");
const importBtn = document.getElementById("import-btn");
const importFileInput = document.getElementById("import-file-input");

const statTotal = document.getElementById("stat-total");
const statActive = document.getElementById("stat-active");
const statSoon = document.getElementById("stat-soon");
const statExpired = document.getElementById("stat-expired");

const warrantyForm = document.getElementById("warranty-form");
const productNameInput = document.getElementById("product-name");
const purchaseDateInput = document.getElementById("purchase-date");
const warrantyMonthsInput = document.getElementById("warranty-months");
const productNotesInput = document.getElementById("product-notes");
const liveExpiryPreview = document.getElementById("live-expiry-preview");
const presetChips = document.querySelectorAll(".preset-chip");
const saveWarrantyBtn = document.getElementById("save-warranty-btn");

const photoDropzone = document.getElementById("photo-dropzone");
const photoInput = document.getElementById("warranty-photo");
const photoPlaceholder = document.getElementById("photo-placeholder");
const photoPreviewWrap = document.getElementById("photo-preview-wrap");
const photoPreviewImg = document.getElementById("photo-preview-img");
const photoSizeInfo = document.getElementById("photo-size-info");
const clearPhotoBtn = document.getElementById("clear-photo-btn");
const formError = document.getElementById("form-error");

const searchInput = document.getElementById("search-input");
const filterBtns = document.querySelectorAll(".filter-btn");
const countAll = document.getElementById("count-all");
const countActive = document.getElementById("count-active");
const countSoon = document.getElementById("count-soon");
const countExpired = document.getElementById("count-expired");

const vaultList = document.getElementById("vault-list");
const emptyState = document.getElementById("empty-state");
const emptyTitle = document.getElementById("empty-title");
const emptySubtitle = document.getElementById("empty-subtitle");
const resetFiltersBtn = document.getElementById("reset-filters-btn");
const seedSamplesBtn = document.getElementById("seed-samples-btn");

const previewModal = document.getElementById("preview-modal");
const modalBackdrop = document.getElementById("modal-backdrop");
const modalCloseBtn = document.getElementById("modal-close-btn");
const modalTitle = document.getElementById("modal-title");
const modalMeta = document.getElementById("modal-meta");
const modalImage = document.getElementById("modal-image");

const toastEl = document.getElementById("toast");

// Date & Calculation Helpers
function getTodayLocal() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function formatYmd(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseYmd(ymd) {
  if (typeof ymd !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(year, month, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

function addMonths(date, months) {
  const totalMonths = date.getMonth() + months;
  const targetYear = date.getFullYear() + Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12;
  const maxDay = new Date(targetYear, targetMonth + 1, 0).getDate();
  const clampedDay = Math.min(date.getDate(), maxDay);
  return new Date(targetYear, targetMonth, clampedDay);
}

function calculateExpiryInfo(purchaseDateStr, warrantyMonths) {
  const purchaseDate = parseYmd(purchaseDateStr);
  if (!purchaseDate || !Number.isFinite(warrantyMonths)) {
    return null;
  }
  const expiryDate = addMonths(purchaseDate, warrantyMonths);
  const today = getTodayLocal();
  const expiryUtc = Date.UTC(
    expiryDate.getFullYear(),
    expiryDate.getMonth(),
    expiryDate.getDate()
  );
  const todayUtc = Date.UTC(
    today.getFullYear(),
    today.getMonth(),
    today.getDate()
  );
  const daysLeft = Math.round((expiryUtc - todayUtc) / 86400000);

  let status = "active";
  let statusLabel = "Active";
  if (daysLeft < 0) {
    status = "expired";
    statusLabel = "Expired";
  } else if (daysLeft <= SOON_THRESHOLD_DAYS) {
    status = "soon";
    statusLabel = "Expiring Soon";
  }

  return {
    purchaseDate,
    expiryDate,
    expiryYmd: formatYmd(expiryDate),
    daysLeft,
    status,
    statusLabel,
  };
}

function formatDisplayDate(date) {
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatDaysLeftText(daysLeft) {
  if (daysLeft < 0) {
    const overdue = Math.abs(daysLeft);
    return overdue === 1 ? "Expired 1 day ago" : `Expired ${overdue} days ago`;
  }
  if (daysLeft === 0) {
    return "Expires today";
  }
  if (daysLeft === 1) {
    return "1 day left";
  }
  return `${daysLeft} days left`;
}

// Sample Receipt SVG Data URI Generator (for optional sample items)
function createSampleReceiptSvg({ store, product, date, total, serial, accent }) {
  const safeStore = escapeXml(store);
  const safeProduct = escapeXml(product);
  const safeDate = escapeXml(date);
  const safeTotal = escapeXml(total);
  const safeSerial = escapeXml(serial);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="420" viewBox="0 0 600 420">
    <rect width="600" height="420" fill="#f8fafc"/>
    <rect x="28" y="24" width="544" height="372" rx="14" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/>
    <rect x="28" y="24" width="544" height="72" rx="14" fill="${accent}"/>
    <rect x="28" y="80" width="544" height="16" fill="${accent}"/>
    <text x="56" y="64" font-family="system-ui, sans-serif" font-size="22" font-weight="700" fill="#ffffff">${safeStore} — Official Warranty Receipt</text>
    <text x="56" y="138" font-family="system-ui, sans-serif" font-size="14" fill="#64748b">PRODUCT</text>
    <text x="56" y="164" font-family="system-ui, sans-serif" font-size="21" font-weight="700" fill="#0f172a">${safeProduct}</text>
    <line x1="56" y1="188" x2="544" y2="188" stroke="#e2e8f0" stroke-width="1.5"/>
    <text x="56" y="222" font-family="system-ui, sans-serif" font-size="14" fill="#64748b">PURCHASE DATE</text>
    <text x="56" y="246" font-family="system-ui, sans-serif" font-size="17" font-weight="600" fill="#0f172a">${safeDate}</text>
    <text x="330" y="222" font-family="system-ui, sans-serif" font-size="14" fill="#64748b">AMOUNT PAID</text>
    <text x="330" y="246" font-family="system-ui, sans-serif" font-size="17" font-weight="600" fill="#0f172a">${safeTotal}</text>
    <text x="56" y="294" font-family="system-ui, sans-serif" font-size="14" fill="#64748b">SERIAL / REGISTRATION ID</text>
    <text x="56" y="318" font-family="monospace" font-size="16" font-weight="600" fill="#0f172a">${safeSerial}</text>
    <rect x="406" y="286" width="138" height="44" rx="8" fill="#ecfdf5" stroke="#10b981" stroke-width="1.5"/>
    <text x="475" y="313" text-anchor="middle" font-family="system-ui, sans-serif" font-size="14" font-weight="700" fill="#047857">VERIFIED</text>
    <text x="56" y="366" font-family="system-ui, sans-serif" font-size="12" fill="#94a3b8">Stored safely in WarrantyGuard Vault</text>
  </svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function createSampleItemsForUser(userId) {
  const today = getTodayLocal();

  // Sample 1: Expiring in 5 days (12-month warranty) -> triggers Expiring Soon alert & badge
  const soonTargetExpiry = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() + 5
  );
  const soonPurchaseDate = addMonths(soonTargetExpiry, -12);
  const soonPurchaseYmd = formatYmd(soonPurchaseDate);

  // Sample 2: Active warranty (~7 months left on 12-month warranty) -> shows Active badge
  const activeTargetExpiry = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() + 215
  );
  const activePurchaseDate = addMonths(activeTargetExpiry, -12);
  const activePurchaseYmd = formatYmd(activePurchaseDate);

  return [
    {
      id: generateId(),
      userId,
      productName: "Sony WH-1000XM5 Wireless Headphones",
      purchaseDate: soonPurchaseYmd,
      warrantyMonths: 12,
      notes: "Best Buy · Order #BB-849201 · Serial: SN-XM5-44109",
      photoDataUrl: createSampleReceiptSvg({
        store: "Best Buy Electronics",
        product: "Sony WH-1000XM5 Headphones",
        date: soonPurchaseYmd,
        total: "$349.99",
        serial: "SN-XM5-44109",
        accent: "#0f172a",
      }),
      createdAt: new Date().toISOString(),
    },
    {
      id: generateId(),
      userId,
      productName: 'Apple MacBook Air 15" M3',
      purchaseDate: activePurchaseYmd,
      warrantyMonths: 12,
      notes: "Apple Store · AppleCare Limited Warranty · Serial: C02Z99Q8MD6R",
      photoDataUrl: createSampleReceiptSvg({
        store: "Apple Retail Store",
        product: "MacBook Air 15-inch M3",
        date: activePurchaseYmd,
        total: "$1,299.00",
        serial: "C02Z99Q8MD6R",
        accent: "#1e3a8a",
      }),
      createdAt: new Date().toISOString(),
    },
  ];
}

function isValidItem(candidate) {
  if (!candidate || typeof candidate !== "object") return false;
  if (typeof candidate.productName !== "string" || !candidate.productName.trim()) {
    return false;
  }
  if (!parseYmd(candidate.purchaseDate)) return false;
  const months = Number(candidate.warrantyMonths);
  if (!Number.isFinite(months) || months < 1 || months > 240) return false;
  return true;
}

function generateId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `wg_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

// Firestore Operations (Strictly Scoped to Signed-In User)
function userWarrantiesCollection(uid) {
  return collection(db, "users", uid, "warranties");
}

function userWarrantyDoc(uid, warrantyId) {
  return doc(db, "users", uid, "warranties", warrantyId);
}

async function saveWarrantyToFirestore(item) {
  if (!currentUser || !db) {
    throw new Error("You must be signed in to save warranties.");
  }
  const payload = {
    id: item.id,
    userId: currentUser.uid,
    productName: item.productName,
    purchaseDate: item.purchaseDate,
    warrantyMonths: Math.round(Number(item.warrantyMonths)),
    notes: item.notes || "",
    photoDataUrl: item.photoDataUrl || "",
    createdAt: item.createdAt || new Date().toISOString(),
  };
  await setDoc(userWarrantyDoc(currentUser.uid, item.id), payload);
}

async function deleteWarrantyFromFirestore(warrantyId) {
  if (!currentUser || !db) {
    throw new Error("You must be signed in to delete warranties.");
  }
  await deleteDoc(userWarrantyDoc(currentUser.uid, warrantyId));
}

function stopWarrantiesListener() {
  if (unsubscribeWarranties) {
    unsubscribeWarranties();
    unsubscribeWarranties = null;
  }
}

function startWarrantiesListener(uid) {
  stopWarrantiesListener();
  const q = query(userWarrantiesCollection(uid), orderBy("createdAt", "desc"));

  unsubscribeWarranties = onSnapshot(
    q,
    (snapshot) => {
      const nextItems = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        if (isValidItem(data)) {
          nextItems.push({
            id: docSnap.id,
            userId: data.userId || uid,
            productName: data.productName,
            purchaseDate: data.purchaseDate,
            warrantyMonths: Number(data.warrantyMonths),
            notes: typeof data.notes === "string" ? data.notes : "",
            photoDataUrl:
              typeof data.photoDataUrl === "string" && data.photoDataUrl.startsWith("data:image/")
                ? data.photoDataUrl
                : "",
            createdAt: typeof data.createdAt === "string" ? data.createdAt : new Date().toISOString(),
          });
        }
      });
      items = nextItems;
      render();
    },
    (error) => {
      console.error("Firestore warranties listener error:", error);
      showToast("Unable to sync warranties. Check Firestore rules and connection.");
    }
  );
}

async function resolveUserDisplayName(user) {
  if (user.displayName && user.displayName.trim()) {
    return user.displayName.trim();
  }
  if (db) {
    try {
      const profileSnap = await getDoc(doc(db, "users", user.uid));
      if (profileSnap.exists()) {
        const data = profileSnap.data();
        if (data && typeof data.displayName === "string" && data.displayName.trim()) {
          return data.displayName.trim();
        }
      }
    } catch (_err) {
      // Fallback to email prefix below
    }
  }
  if (user.email) {
    return user.email.split("@")[0];
  }
  return "User";
}

function updateUserHeaderDisplay(displayName) {
  const safeName = displayName || "User";
  userDisplayNameEl.textContent = safeName;
  dashboardUserNameEl.textContent = safeName;
  userAvatar.textContent = safeName.charAt(0).toUpperCase();
}

function setSignedInView(isSignedIn) {
  authLoading.classList.add("hidden");
  authGuestActions.classList.toggle("hidden", isSignedIn);
  authUserActions.classList.toggle("hidden", !isSignedIn);
  authGate.classList.toggle("hidden", isSignedIn);
  dashboardContent.classList.toggle("hidden", !isSignedIn);

  if (!isSignedIn) {
    alertBanner.classList.add("hidden");
    closePreviewModal();
  }
}

// Image Compression via HTML <canvas> (max width 800px + Firestore 1 MiB safety)
function compressImageFile(file) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type || !file.type.startsWith("image/")) {
      reject(new Error("Please select a valid image file (PNG, JPG, WebP, etc.)."));
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = function () {
      try {
        let targetWidth = img.naturalWidth || img.width;
        let targetHeight = img.naturalHeight || img.height;

        if (targetWidth > MAX_IMAGE_WIDTH) {
          const scale = MAX_IMAGE_WIDTH / targetWidth;
          targetWidth = MAX_IMAGE_WIDTH;
          targetHeight = Math.max(1, Math.round(targetHeight * scale));
        }

        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error("Unable to initialize canvas for image compression."));
          return;
        }

        const encodeAtSize = (w, h, quality) => {
          canvas.width = w;
          canvas.height = h;
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          return canvas.toDataURL("image/jpeg", quality);
        };

        let quality = JPEG_QUALITY;
        let dataUrl = encodeAtSize(targetWidth, targetHeight, quality);

        // Ensure photo comfortably fits within Firestore's 1 MiB document size limit
        while (dataUrl.length > MAX_FIRESTORE_PHOTO_CHARS && quality > 0.4) {
          quality = Number((quality - 0.1).toFixed(2));
          dataUrl = encodeAtSize(targetWidth, targetHeight, quality);
        }
        while (dataUrl.length > MAX_FIRESTORE_PHOTO_CHARS && targetWidth > 420) {
          targetWidth = Math.round(targetWidth * 0.8);
          targetHeight = Math.max(1, Math.round(targetHeight * 0.8));
          dataUrl = encodeAtSize(targetWidth, targetHeight, quality);
        }

        if (dataUrl.length > MAX_FIRESTORE_PHOTO_CHARS) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error("Image is too large even after compression. Please choose a smaller photo."));
          return;
        }

        const approxKb = Math.max(1, Math.round((dataUrl.length * 3) / 4 / 1024));
        URL.revokeObjectURL(objectUrl);
        resolve({
          dataUrl,
          width: targetWidth,
          height: targetHeight,
          approxKb,
        });
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };

    img.onerror = function () {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not decode the selected image."));
    };

    img.src = objectUrl;
  });
}

async function handlePhotoSelection(file) {
  clearFormError();
  if (!file) return;

  try {
    const compressed = await compressImageFile(file);
    pendingPhotoDataUrl = compressed.dataUrl;
    photoPreviewImg.src = compressed.dataUrl;
    photoSizeInfo.textContent = `${compressed.width}×${compressed.height}px · ~${compressed.approxKb} KB`;
    photoPlaceholder.classList.add("hidden");
    photoPreviewWrap.classList.remove("hidden");
  } catch (err) {
    clearPendingPhoto();
    showFormError(err.message || "Failed to process image.");
  }
}

function clearPendingPhoto() {
  pendingPhotoDataUrl = "";
  photoInput.value = "";
  photoPreviewImg.removeAttribute("src");
  photoSizeInfo.textContent = "";
  photoPreviewWrap.classList.add("hidden");
  photoPlaceholder.classList.remove("hidden");
}

// Notifications
function updateNotificationUI() {
  if (typeof window === "undefined" || !("Notification" in window)) {
    notifStatusBtn.classList.add("hidden");
    enableNotifBtn.classList.add("hidden");
    return;
  }

  const perm = Notification.permission;
  if (perm === "granted") {
    notifStatusLabel.textContent = "Alerts On";
    enableNotifBtn.classList.add("hidden");
  } else if (perm === "denied") {
    notifStatusLabel.textContent = "Alerts Blocked";
    enableNotifBtn.classList.add("hidden");
  } else {
    notifStatusLabel.textContent = "Enable Alerts";
    enableNotifBtn.classList.remove("hidden");
  }
}

async function triggerBrowserNotification(urgentItems, options = {}) {
  if (!urgentItems.length) return;
  if (typeof window === "undefined" || !("Notification" in window)) return;

  let permission = Notification.permission;
  if (permission === "default" && options.requestPermission) {
    try {
      permission = await Notification.requestPermission();
    } catch (_err) {
      return;
    }
    updateNotificationUI();
  }

  if (permission !== "granted") return;

  const expiredCount = urgentItems.filter((x) => x.info.status === "expired").length;
  const soonCount = urgentItems.filter((x) => x.info.status === "soon").length;
  const topItem = urgentItems[0];

  const parts = [];
  if (expiredCount > 0) parts.push(`${expiredCount} expired`);
  if (soonCount > 0) parts.push(`${soonCount} expiring within ${SOON_THRESHOLD_DAYS} days`);

  const body = `${parts.join(", ")}. Next: ${topItem.item.productName} (${formatDaysLeftText(
    topItem.info.daysLeft
  )}).`;

  try {
    new Notification("WarrantyGuard Expiry Alert", {
      body,
      tag: "warrantyguard-expiry-alert",
    });
  } catch (_err) {
    // Ignore environments where Notification constructor is restricted
  }
}

// Enrich & Sort
function getSortedEnrichedItems() {
  return items
    .map((item) => ({
      item,
      info: calculateExpiryInfo(item.purchaseDate, Number(item.warrantyMonths)),
    }))
    .filter((entry) => entry.info !== null)
    .sort((a, b) => {
      if (a.info.daysLeft !== b.info.daysLeft) {
        return a.info.daysLeft - b.info.daysLeft;
      }
      return a.item.productName.localeCompare(b.item.productName);
    });
}

// Rendering
function render() {
  if (!currentUser) return;

  const enriched = getSortedEnrichedItems();

  const activeCount = enriched.filter((e) => e.info.status === "active").length;
  const soonCount = enriched.filter((e) => e.info.status === "soon").length;
  const expiredCount = enriched.filter((e) => e.info.status === "expired").length;

  statTotal.textContent = String(enriched.length);
  statActive.textContent = String(activeCount);
  statSoon.textContent = String(soonCount);
  statExpired.textContent = String(expiredCount);

  countAll.textContent = String(enriched.length);
  countActive.textContent = String(activeCount);
  countSoon.textContent = String(soonCount);
  countExpired.textContent = String(expiredCount);

  const urgentItems = enriched.filter(
    (e) => e.info.status === "soon" || e.info.status === "expired"
  );
  renderAlertBanner(urgentItems, expiredCount, soonCount);

  if (!hasNotifiedOnLoad && urgentItems.length > 0) {
    hasNotifiedOnLoad = true;
    triggerBrowserNotification(urgentItems, { requestPermission: false });
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filtered = enriched.filter(({ item, info }) => {
    if (currentFilter !== "all" && info.status !== currentFilter) {
      return false;
    }
    if (normalizedQuery) {
      const haystack = `${item.productName} ${item.notes || ""}`.toLowerCase();
      if (!haystack.includes(normalizedQuery)) {
        return false;
      }
    }
    return true;
  });

  renderCards(filtered, enriched.length);
  updateNotificationUI();
}

function renderAlertBanner(urgentItems, expiredCount, soonCount) {
  if (urgentItems.length === 0 || bannerDismissed) {
    alertBanner.classList.add("hidden");
    return;
  }

  alertBanner.classList.remove("hidden");
  alertBanner.classList.toggle("is-expired", expiredCount > 0);

  const summaryParts = [];
  if (expiredCount > 0) {
    summaryParts.push(
      `${expiredCount} ${expiredCount === 1 ? "warranty has" : "warranties have"} expired`
    );
  }
  if (soonCount > 0) {
    summaryParts.push(
      `${soonCount} ${soonCount === 1 ? "warranty expires" : "warranties expire"} within ${SOON_THRESHOLD_DAYS} days`
    );
  }

  const soonest = urgentItems[0];
  alertTitle.textContent =
    expiredCount > 0 ? "Expired & Urgent Warranties" : "Warranties Expiring Soon";
  alertMessage.textContent = `${summaryParts.join(" · ")}. Soonest: ${
    soonest.item.productName
  } (${formatDaysLeftText(soonest.info.daysLeft)}).`;

  viewUrgentBtn.textContent = expiredCount > 0 && soonCount === 0 ? "Show Expired" : "Show Urgent";
}

function renderCards(filtered, totalCount) {
  vaultList.innerHTML = "";

  if (filtered.length === 0) {
    emptyState.classList.remove("hidden");
    if (totalCount === 0) {
      emptyTitle.textContent = "Your WarrantyGuard vault is empty";
      emptySubtitle.textContent = "Add your first product warranty and receipt photo above.";
      resetFiltersBtn.classList.add("hidden");
      seedSamplesBtn.classList.remove("hidden");
    } else {
      emptyTitle.textContent = "No warranties match your filter";
      emptySubtitle.textContent = "Try adjusting your search query or switching status tabs.";
      resetFiltersBtn.classList.remove("hidden");
      seedSamplesBtn.classList.add("hidden");
    }
    return;
  }

  emptyState.classList.add("hidden");
  seedSamplesBtn.classList.add("hidden");

  const fragment = document.createDocumentFragment();
  for (const { item, info } of filtered) {
    const card = document.createElement("article");
    card.className = `warranty-card status-${info.status}`;
    card.dataset.id = item.id;

    const cardTop = document.createElement("div");
    cardTop.className = "card-top";

    const titleBlock = document.createElement("div");
    titleBlock.className = "card-title-block";

    const title = document.createElement("h3");
    title.className = "card-title";
    title.textContent = item.productName;

    const duration = document.createElement("p");
    duration.className = "card-duration";
    duration.textContent = `${item.warrantyMonths}-month coverage`;

    titleBlock.append(title, duration);

    const badge = document.createElement("span");
    badge.className = `status-badge badge-${info.status}`;
    badge.textContent = info.statusLabel;

    cardTop.append(titleBlock, badge);

    const cardBody = document.createElement("div");
    cardBody.className = "card-body";

    if (item.photoDataUrl) {
      const thumbBtn = document.createElement("button");
      thumbBtn.type = "button";
      thumbBtn.className = "receipt-thumb-btn";
      thumbBtn.setAttribute("aria-label", `Preview receipt for ${item.productName}`);
      thumbBtn.addEventListener("click", () => openPreviewModal(item, info));

      const thumbImg = document.createElement("img");
      thumbImg.src = item.photoDataUrl;
      thumbImg.alt = `${item.productName} receipt thumbnail`;
      thumbImg.loading = "lazy";

      const zoomHint = document.createElement("span");
      zoomHint.className = "thumb-zoom-hint";
      zoomHint.setAttribute("aria-hidden", "true");
      zoomHint.innerHTML =
        '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>';

      thumbBtn.append(thumbImg, zoomHint);
      cardBody.appendChild(thumbBtn);
    } else {
      const noThumb = document.createElement("div");
      noThumb.className = "receipt-placeholder";
      noThumb.innerHTML =
        '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg><span>No photo</span>';
      cardBody.appendChild(noThumb);
    }

    const datesCol = document.createElement("div");
    datesCol.className = "card-dates";

    datesCol.appendChild(createDateLine("Purchased", formatDisplayDate(info.purchaseDate)));
    datesCol.appendChild(createDateLine("Expires", formatDisplayDate(info.expiryDate)));

    const daysLine = document.createElement("div");
    daysLine.className = `days-left-pill status-${info.status}`;
    daysLine.textContent = formatDaysLeftText(info.daysLeft);
    datesCol.appendChild(daysLine);

    cardBody.appendChild(datesCol);
    card.append(cardTop, cardBody);

    if (item.notes && item.notes.trim()) {
      const notesEl = document.createElement("p");
      notesEl.className = "card-notes";
      notesEl.textContent = item.notes.trim();
      card.appendChild(notesEl);
    }

    const cardFooter = document.createElement("div");
    cardFooter.className = "card-footer";

    if (item.photoDataUrl) {
      const viewBtn = document.createElement("button");
      viewBtn.type = "button";
      viewBtn.className = "card-view-link";
      viewBtn.textContent = "View Receipt";
      viewBtn.addEventListener("click", () => openPreviewModal(item, info));
      cardFooter.appendChild(viewBtn);
    } else {
      const noPhotoLabel = document.createElement("span");
      noPhotoLabel.className = "card-no-photo-label";
      noPhotoLabel.textContent = "No receipt attached";
      cardFooter.appendChild(noPhotoLabel);
    }

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn-delete";
    deleteBtn.setAttribute("aria-label", `Delete ${item.productName}`);
    deleteBtn.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path></svg> Delete';
    deleteBtn.addEventListener("click", () => deleteItem(item.id));
    cardFooter.appendChild(deleteBtn);

    card.appendChild(cardFooter);
    fragment.appendChild(card);
  }

  vaultList.appendChild(fragment);
}

function createDateLine(label, value) {
  const line = document.createElement("div");
  line.className = "date-line";
  const labelEl = document.createElement("span");
  labelEl.className = "date-label";
  labelEl.textContent = label;
  const valEl = document.createElement("span");
  valEl.className = "date-val";
  valEl.textContent = value;
  line.append(labelEl, valEl);
  return line;
}

// Actions
async function deleteItem(id) {
  const target = items.find((item) => item.id === id);
  if (!target || !currentUser) return;

  try {
    await deleteWarrantyFromFirestore(id);
    lastDeletedItem = { ...target };
    showToast(`Deleted "${target.productName}"`, true);
  } catch (err) {
    console.error("Delete warranty error:", err);
    showToast("Failed to delete warranty. Please try again.");
  }
}

async function undoDelete() {
  if (!lastDeletedItem || !currentUser) return;
  const itemToRestore = lastDeletedItem;
  lastDeletedItem = null;

  try {
    await saveWarrantyToFirestore(itemToRestore);
    showToast(`Restored "${itemToRestore.productName}"`);
  } catch (err) {
    console.error("Undo delete error:", err);
    showToast("Could not restore warranty.");
  }
}

async function loadSampleWarranties() {
  if (!currentUser || !db) return;
  seedSamplesBtn.disabled = true;
  seedSamplesBtn.textContent = "Loading samples...";

  try {
    const samples = createSampleItemsForUser(currentUser.uid);
    const batch = writeBatch(db);
    for (const sample of samples) {
      batch.set(userWarrantyDoc(currentUser.uid, sample.id), sample);
    }
    await batch.commit();
    showToast("Loaded sample warranties into your vault");
  } catch (err) {
    console.error("Load sample warranties error:", err);
    showToast("Failed to load sample warranties.");
  } finally {
    seedSamplesBtn.disabled = false;
    seedSamplesBtn.textContent = "Load Sample Warranties";
  }
}

function openPreviewModal(item, info) {
  if (!item.photoDataUrl) return;
  modalTitle.textContent = item.productName;
  modalMeta.textContent = `Purchased ${formatDisplayDate(
    info.purchaseDate
  )} · Expires ${formatDisplayDate(info.expiryDate)} (${formatDaysLeftText(info.daysLeft)})`;
  modalImage.src = item.photoDataUrl;
  modalImage.alt = `${item.productName} full-screen warranty card`;
  previewModal.classList.remove("hidden");
  document.body.style.overflow = "hidden";
  modalCloseBtn.focus();
}

function closePreviewModal() {
  if (previewModal.classList.contains("hidden")) return;
  previewModal.classList.add("hidden");
  modalImage.removeAttribute("src");
  document.body.style.overflow = "";
}

function updateLiveExpiryPreview() {
  const purchaseDateVal = purchaseDateInput.value;
  const monthsVal = Number(warrantyMonthsInput.value);

  presetChips.forEach((chip) => {
    chip.classList.toggle("active", Number(chip.dataset.months) === monthsVal);
  });

  const info = calculateExpiryInfo(purchaseDateVal, monthsVal);
  if (!info || monthsVal < 1) {
    liveExpiryPreview.classList.add("hidden");
    return;
  }

  liveExpiryPreview.classList.remove("hidden");
  liveExpiryPreview.textContent = `Calculated Expiry: ${formatDisplayDate(
    info.expiryDate
  )} (${formatDaysLeftText(info.daysLeft)} · ${info.statusLabel})`;
}

function showFormError(message) {
  formError.textContent = message;
  formError.classList.remove("hidden");
}

function clearFormError() {
  formError.textContent = "";
  formError.classList.add("hidden");
}

function showToast(message, withUndo = false) {
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }

  toastEl.innerHTML = "";
  const textSpan = document.createElement("span");
  textSpan.textContent = message;
  toastEl.appendChild(textSpan);

  if (withUndo && lastDeletedItem) {
    const undoBtn = document.createElement("button");
    undoBtn.type = "button";
    undoBtn.className = "toast-undo-btn";
    undoBtn.textContent = "Undo";
    undoBtn.addEventListener("click", undoDelete);
    toastEl.appendChild(undoBtn);
  }

  toastEl.classList.remove("hidden");
  toastTimer = setTimeout(() => {
    toastEl.classList.add("hidden");
    lastDeletedItem = null;
  }, 4500);
}

// Export & Import JSON
function exportJsonBackup() {
  if (!currentUser) return;
  const payload = {
    app: "WarrantyGuard",
    version: 2,
    exportedAt: new Date().toISOString(),
    items,
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `warrantyguard-backup-${formatYmd(getTodayLocal())}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  showToast(`Exported ${items.length} ${items.length === 1 ? "warranty" : "warranties"}`);
}

function importJsonBackup(file) {
  if (!file || !currentUser || !db) return;
  const reader = new FileReader();
  reader.onload = async function () {
    try {
      const parsed = JSON.parse(String(reader.result || ""));
      const candidateList = Array.isArray(parsed)
        ? parsed
        : parsed && Array.isArray(parsed.items)
        ? parsed.items
        : null;

      if (!candidateList) {
        showToast("Invalid backup file: expected an array of warranties.");
        return;
      }

      const sanitized = candidateList
        .filter(isValidItem)
        .map((raw) => ({
          id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : generateId(),
          userId: currentUser.uid,
          productName: raw.productName.trim().slice(0, 120),
          purchaseDate: raw.purchaseDate.trim(),
          warrantyMonths: Math.round(Number(raw.warrantyMonths)),
          notes: typeof raw.notes === "string" ? raw.notes.slice(0, 400) : "",
          photoDataUrl:
            typeof raw.photoDataUrl === "string" &&
            raw.photoDataUrl.startsWith("data:image/") &&
            raw.photoDataUrl.length <= MAX_FIRESTORE_PHOTO_CHARS
              ? raw.photoDataUrl
              : "",
          createdAt:
            typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString(),
        }));

      if (sanitized.length === 0) {
        showToast("No valid warranty records found in that JSON file.");
        return;
      }

      // Write imported records to the current user's Firestore subcollection in chunks
      const CHUNK_SIZE = 400;
      for (let i = 0; i < sanitized.length; i += CHUNK_SIZE) {
        const chunk = sanitized.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const imported of chunk) {
          batch.set(userWarrantyDoc(currentUser.uid, imported.id), imported, { merge: true });
        }
        await batch.commit();
      }

      bannerDismissed = false;
      showToast(
        `Imported ${sanitized.length} ${sanitized.length === 1 ? "warranty" : "warranties"}`
      );
    } catch (err) {
      console.error("Import JSON error:", err);
      showToast("Could not import JSON backup file.");
    } finally {
      importFileInput.value = "";
    }
  };
  reader.onerror = function () {
    showToast("Failed to read backup file.");
    importFileInput.value = "";
  };
  reader.readAsText(file);
}

// Event Listeners
function bindEvents() {
  logoutBtn.addEventListener("click", async () => {
    if (!auth) return;
    try {
      stopWarrantiesListener();
      await signOut(auth);
      showToast("Logged out of WarrantyGuard");
    } catch (err) {
      console.error("Logout error:", err);
      showToast("Failed to log out. Please try again.");
    }
  });

  warrantyForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearFormError();

    if (!currentUser) {
      showFormError("Please log in to save warranties.");
      return;
    }

    const productName = productNameInput.value.trim();
    const purchaseDate = purchaseDateInput.value;
    const warrantyMonths = Number(warrantyMonthsInput.value);
    const notes = productNotesInput.value.trim();

    if (!productName) {
      showFormError("Please enter a product name.");
      productNameInput.focus();
      return;
    }

    if (!parseYmd(purchaseDate)) {
      showFormError("Please choose a valid purchase date.");
      purchaseDateInput.focus();
      return;
    }

    if (!Number.isInteger(warrantyMonths) || warrantyMonths < 1 || warrantyMonths > 240) {
      showFormError("Warranty duration must be a whole number between 1 and 240 months.");
      warrantyMonthsInput.focus();
      return;
    }

    const newItem = {
      id: generateId(),
      userId: currentUser.uid,
      productName,
      purchaseDate,
      warrantyMonths,
      notes,
      photoDataUrl: pendingPhotoDataUrl,
      createdAt: new Date().toISOString(),
    };

    saveWarrantyBtn.disabled = true;
    const prevBtnHtml = saveWarrantyBtn.innerHTML;
    saveWarrantyBtn.textContent = "Saving...";

    try {
      await saveWarrantyToFirestore(newItem);

      const info = calculateExpiryInfo(purchaseDate, warrantyMonths);
      if (info && (info.status === "soon" || info.status === "expired")) {
        bannerDismissed = false;
      }

      warrantyForm.reset();
      purchaseDateInput.value = formatYmd(getTodayLocal());
      warrantyMonthsInput.value = "12";
      clearPendingPhoto();
      updateLiveExpiryPreview();

      if (info && (info.status === "soon" || info.status === "expired")) {
        const urgent = getSortedEnrichedItems().filter(
          (e) => e.info.status === "soon" || e.info.status === "expired"
        );
        await triggerBrowserNotification(urgent, { requestPermission: true });
      }

      showToast(`Saved "${productName}" to vault`);
    } catch (err) {
      console.error("Save warranty error:", err);
      showFormError("Could not save warranty to Firestore. Check your permissions and connection.");
    } finally {
      saveWarrantyBtn.disabled = false;
      saveWarrantyBtn.innerHTML = prevBtnHtml;
    }
  });

  purchaseDateInput.addEventListener("input", updateLiveExpiryPreview);
  warrantyMonthsInput.addEventListener("input", updateLiveExpiryPreview);

  presetChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      warrantyMonthsInput.value = chip.dataset.months;
      updateLiveExpiryPreview();
    });
  });

  photoInput.addEventListener("change", (event) => {
    const file = event.target.files && event.target.files[0];
    handlePhotoSelection(file);
  });

  photoDropzone.addEventListener("dragover", (event) => {
    event.preventDefault();
    photoDropzone.classList.add("is-dragover");
  });

  photoDropzone.addEventListener("dragleave", () => {
    photoDropzone.classList.remove("is-dragover");
  });

  photoDropzone.addEventListener("drop", (event) => {
    event.preventDefault();
    photoDropzone.classList.remove("is-dragover");
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    if (file) {
      handlePhotoSelection(file);
    }
  });

  clearPhotoBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    clearPendingPhoto();
  });

  searchInput.addEventListener("input", (event) => {
    searchQuery = event.target.value;
    render();
  });

  filterBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      currentFilter = btn.dataset.filter;
      filterBtns.forEach((b) => b.classList.toggle("active", b === btn));
      render();
    });
  });

  resetFiltersBtn.addEventListener("click", () => {
    currentFilter = "all";
    searchQuery = "";
    searchInput.value = "";
    filterBtns.forEach((b) => b.classList.toggle("active", b.dataset.filter === "all"));
    render();
  });

  seedSamplesBtn.addEventListener("click", loadSampleWarranties);

  viewUrgentBtn.addEventListener("click", () => {
    const enriched = getSortedEnrichedItems();
    const hasSoon = enriched.some((e) => e.info.status === "soon");
    const targetFilter = hasSoon ? "soon" : "expired";
    currentFilter = targetFilter;
    filterBtns.forEach((b) => b.classList.toggle("active", b.dataset.filter === targetFilter));
    render();
  });

  dismissAlertBtn.addEventListener("click", () => {
    bannerDismissed = true;
    render();
  });

  async function handleManualNotificationClick() {
    if (typeof window === "undefined" || !("Notification" in window)) {
      showToast("Browser notifications are not supported in this browser.");
      return;
    }

    if (Notification.permission === "denied") {
      showToast("Notifications are blocked in your browser site settings.");
      return;
    }

    const urgent = getSortedEnrichedItems().filter(
      (e) => e.info.status === "soon" || e.info.status === "expired"
    );

    if (Notification.permission === "default") {
      try {
        const perm = await Notification.requestPermission();
        updateNotificationUI();
        if (perm !== "granted") {
          showToast("Browser notification permission was not granted.");
          return;
        }
      } catch (_err) {
        return;
      }
    }

    if (urgent.length > 0) {
      await triggerBrowserNotification(urgent, { requestPermission: false });
      showToast("Expiry alert notification sent.");
    } else {
      try {
        new Notification("WarrantyGuard Alerts Active", {
          body: `All stored warranties are currently active (>${SOON_THRESHOLD_DAYS} days remaining).`,
          tag: "warrantyguard-test",
        });
      } catch (_err) {
        // ignore
      }
      showToast("Alerts enabled — no warranties expiring soon.");
    }
  }

  enableNotifBtn.addEventListener("click", handleManualNotificationClick);
  notifStatusBtn.addEventListener("click", handleManualNotificationClick);

  exportBtn.addEventListener("click", exportJsonBackup);
  importBtn.addEventListener("click", () => importFileInput.click());
  importFileInput.addEventListener("change", (event) => {
    const file = event.target.files && event.target.files[0];
    importJsonBackup(file);
  });

  modalCloseBtn.addEventListener("click", closePreviewModal);
  modalBackdrop.addEventListener("click", closePreviewModal);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !previewModal.classList.contains("hidden")) {
      closePreviewModal();
    }
  });
}

// Initialization
function init() {
  purchaseDateInput.value = formatYmd(getTodayLocal());
  bindEvents();
  updateLiveExpiryPreview();

  if (!isFirebaseConfigured() || !auth || !db) {
    firebaseConfigWarning.classList.remove("hidden");
    setSignedInView(false);
    return;
  }

  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      stopWarrantiesListener();
      currentUser = null;
      items = [];
      lastDeletedItem = null;
      bannerDismissed = false;
      hasNotifiedOnLoad = false;
      currentFilter = "all";
      searchQuery = "";
      if (searchInput) searchInput.value = "";
      filterBtns.forEach((b) => b.classList.toggle("active", b.dataset.filter === "all"));
      setSignedInView(false);
      return;
    }

    currentUser = user;
    hasNotifiedOnLoad = false;
    bannerDismissed = false;
    const displayName = await resolveUserDisplayName(user);
    updateUserHeaderDisplay(displayName);
    setSignedInView(true);
    startWarrantiesListener(user.uid);
  });
}

init();
