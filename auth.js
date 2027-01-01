import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  updateProfile,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { doc, setDoc } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { auth, db, isFirebaseConfigured } from "./firebase-config.js";

const mode = document.body.dataset.authMode; // "login" or "signup"

const form = document.getElementById("auth-form");
const nameInput = document.getElementById("full-name");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");
const passwordToggleBtn = document.getElementById("password-toggle-btn");
const submitBtn = document.getElementById("auth-submit-btn");
const forgotPasswordBtn = document.getElementById("forgot-password-btn");

const nameError = document.getElementById("name-error");
const emailError = document.getElementById("email-error");
const passwordError = document.getElementById("password-error");
const formFeedback = document.getElementById("auth-feedback");
const configNotice = document.getElementById("config-notice");

const strengthFill = document.getElementById("strength-bar-fill");
const strengthHint = document.getElementById("strength-hint");

let isSubmittingAuth = false;

const EYE_OPEN_SVG = `
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
    <circle cx="12" cy="12" r="3"></circle>
  </svg>`;

const EYE_OFF_SVG = `
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"></path>
    <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"></path>
    <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"></path>
    <line x1="1" y1="1" x2="23" y2="23"></line>
  </svg>`;

function showFeedback(message, type = "error") {
  if (!formFeedback) return;
  formFeedback.textContent = message;
  formFeedback.className = `auth-feedback is-${type}`;
  formFeedback.classList.remove("hidden");
}

function clearFeedback() {
  if (!formFeedback) return;
  formFeedback.textContent = "";
  formFeedback.classList.add("hidden");
}

function setFieldError(input, errorEl, message) {
  if (!input || !errorEl) return;
  if (message) {
    input.classList.add("is-invalid");
    input.setAttribute("aria-invalid", "true");
    errorEl.textContent = message;
  } else {
    input.classList.remove("is-invalid");
    input.removeAttribute("aria-invalid");
    errorEl.textContent = "";
  }
}

function validateName(showError = true) {
  if (!nameInput) return true;
  const val = nameInput.value.trim();
  let msg = "";
  if (!val) {
    msg = "Full name is required.";
  } else if (val.length < 2) {
    msg = "Name must be at least 2 characters.";
  } else if (val.length > 100) {
    msg = "Name must be 100 characters or fewer.";
  }
  if (showError) setFieldError(nameInput, nameError, msg);
  return msg === "";
}

function validateEmail(showError = true) {
  const val = emailInput.value.trim();
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  let msg = "";
  if (!val) {
    msg = "Email address is required.";
  } else if (!emailPattern.test(val)) {
    msg = "Please enter a valid email address.";
  }
  if (showError) setFieldError(emailInput, emailError, msg);
  return msg === "";
}

function validatePassword(showError = true) {
  const val = passwordInput.value;
  let msg = "";
  if (!val) {
    msg = "Password is required.";
  } else if (mode === "signup" && val.length < 6) {
    msg = "Password must be at least 6 characters.";
  }
  if (showError) setFieldError(passwordInput, passwordError, msg);
  return msg === "";
}

function updatePasswordStrength() {
  if (!strengthFill || !strengthHint) return;
  const val = passwordInput.value;
  strengthFill.className = "strength-bar-fill";

  if (!val) {
    strengthHint.textContent = "Use at least 6 characters (mix letters, numbers, or symbols).";
    return;
  }

  let score = 0;
  if (val.length >= 6) score += 1;
  if (val.length >= 10) score += 1;
  if (/[A-Z]/.test(val) && /[a-z]/.test(val)) score += 1;
  if (/\d/.test(val)) score += 1;
  if (/[^A-Za-z0-9]/.test(val)) score += 1;

  if (val.length < 6 || score <= 1) {
    strengthFill.classList.add("weak");
    strengthHint.textContent =
      val.length < 6 ? "Too short — minimum 6 characters required." : "Weak password — add numbers or symbols.";
  } else if (score <= 3) {
    strengthFill.classList.add("medium");
    strengthHint.textContent = "Moderate password — adding symbols or length makes it stronger.";
  } else {
    strengthFill.classList.add("strong");
    strengthHint.textContent = "Strong password.";
  }
}

function togglePasswordVisibility() {
  const isCurrentlyHidden = passwordInput.type === "password";
  passwordInput.type = isCurrentlyHidden ? "text" : "password";
  passwordToggleBtn.innerHTML = isCurrentlyHidden ? EYE_OFF_SVG : EYE_OPEN_SVG;
  passwordToggleBtn.setAttribute("aria-label", isCurrentlyHidden ? "Hide password" : "Show password");
  passwordToggleBtn.setAttribute("aria-pressed", String(isCurrentlyHidden));
}

function mapFirebaseAuthError(error) {
  const code = error && error.code ? error.code : "";
  switch (code) {
    case "auth/email-already-in-use":
      return "An account with this email already exists. Try logging in instead.";
    case "auth/invalid-email":
      return "That email address does not look valid.";
    case "auth/weak-password":
      return "Password is too weak. Please use at least 6 characters.";
    case "auth/invalid-credential":
    case "auth/user-not-found":
    case "auth/wrong-password":
      return "Incorrect email or password. Please check your credentials and try again.";
    case "auth/too-many-requests":
      return "Too many failed attempts. Please wait a moment before trying again.";
    case "auth/network-request-failed":
      return "Network error. Check your internet connection and try again.";
    case "auth/operation-not-allowed":
      return "Email/Password sign-in is not enabled in your Firebase Authentication settings.";
    case "auth/unauthorized-domain":
      return "This domain is not authorized in Firebase Auth settings. Add localhost / 127.0.0.1 in Firebase Console.";
    default:
      return error && error.message ? error.message : "Authentication failed. Please try again.";
  }
}

function setLoadingState(loading, label) {
  submitBtn.disabled = loading;
  submitBtn.textContent = label;
}

function checkEnvironmentAndConfig() {
  if (!isFirebaseConfigured()) {
    if (configNotice) {
      configNotice.innerHTML =
        '<strong>Firebase setup required:</strong> Paste your Firebase Web App config into <code>js/firebase-config.js</code> and enable Email/Password sign-in in Firebase Console.';
      configNotice.className = "auth-feedback is-warning";
      configNotice.classList.remove("hidden");
    }
    return false;
  }
  return true;
}

function bindEvents() {
  if (passwordToggleBtn) {
    passwordToggleBtn.addEventListener("click", togglePasswordVisibility);
  }

  if (nameInput) {
    nameInput.addEventListener("blur", () => validateName(true));
    nameInput.addEventListener("input", () => {
      if (nameInput.classList.contains("is-invalid")) validateName(true);
      clearFeedback();
    });
  }

  emailInput.addEventListener("blur", () => validateEmail(true));
  emailInput.addEventListener("input", () => {
    if (emailInput.classList.contains("is-invalid")) validateEmail(true);
    clearFeedback();
  });

  passwordInput.addEventListener("blur", () => validatePassword(true));
  passwordInput.addEventListener("input", () => {
    if (passwordInput.classList.contains("is-invalid")) validatePassword(true);
    if (mode === "signup") updatePasswordStrength();
    clearFeedback();
  });

  if (forgotPasswordBtn) {
    forgotPasswordBtn.addEventListener("click", async () => {
      clearFeedback();
      if (!checkEnvironmentAndConfig() || !auth) return;
      if (!validateEmail(true)) {
        emailInput.focus();
        return;
      }

      try {
        await sendPasswordResetEmail(auth, emailInput.value.trim());
        showFeedback(
          "Password reset email sent. Check your inbox (and spam folder) for reset instructions.",
          "success"
        );
      } catch (err) {
        showFeedback(mapFirebaseAuthError(err), "error");
      }
    });
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearFeedback();

    const isNameValid = validateName(true);
    const isEmailValid = validateEmail(true);
    const isPasswordValid = validatePassword(true);

    if (!isNameValid || !isEmailValid || !isPasswordValid) {
      if (!isNameValid && nameInput) nameInput.focus();
      else if (!isEmailValid) emailInput.focus();
      else passwordInput.focus();
      return;
    }

    if (!checkEnvironmentAndConfig() || !auth) {
      showFeedback("Configure Firebase in js/firebase-config.js before signing in.", "warning");
      return;
    }

    const email = emailInput.value.trim();
    const password = passwordInput.value;
    const defaultLabel = mode === "signup" ? "Create Account" : "Log In to Vault";

    isSubmittingAuth = true;
    setLoadingState(true, mode === "signup" ? "Creating account..." : "Signing in...");

    try {
      if (mode === "signup") {
        const displayName = nameInput.value.trim();
        const credential = await createUserWithEmailAndPassword(auth, email, password);

        await updateProfile(credential.user, { displayName });

        if (db) {
          const nowIso = new Date().toISOString();
          await setDoc(
            doc(db, "users", credential.user.uid),
            {
              displayName,
              email: credential.user.email || email,
              createdAt: nowIso,
              updatedAt: nowIso,
            },
            { merge: true }
          );
        }
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }

      window.location.replace("index.html");
    } catch (err) {
      isSubmittingAuth = false;
      setLoadingState(false, defaultLabel);
      showFeedback(mapFirebaseAuthError(err), "error");
    }
  });
}

function init() {
  checkEnvironmentAndConfig();
  bindEvents();

  if (auth) {
    onAuthStateChanged(auth, (user) => {
      if (user && !isSubmittingAuth) {
        window.location.replace("index.html");
      }
    });
  }
}

init();
