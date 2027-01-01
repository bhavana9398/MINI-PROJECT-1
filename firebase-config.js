import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

/**
 * Firebase Web App configuration for project: warrantygaurd.
 * Replace the remaining placeholder values (apiKey, messagingSenderId, appId)
 * with your Web App config from:
 * Firebase Console -> Project Settings -> Your Apps -> Web App (</>).
 */
export const firebaseConfig = {
  apiKey: "AIzaSyBMDzBIV8G5R2hqD_2LTbgqGV8i-gQUWso",
  authDomain: "warrantygaurd.firebaseapp.com",
  projectId: "warrantygaurd",
  storageBucket: "warrantygaurd.firebasestorage.app",
  messagingSenderId: "306686162989",
  appId: "1:306686162989:web:b8a0c339fa91d39e8a60a4",
};
export function isFirebaseConfigured() {
  return (
    typeof firebaseConfig.apiKey === "string" &&
    firebaseConfig.apiKey.trim() !== "" &&
    !firebaseConfig.apiKey.startsWith("YOUR_") &&
    typeof firebaseConfig.authDomain === "string" &&
    !firebaseConfig.authDomain.startsWith("YOUR_") &&
    typeof firebaseConfig.projectId === "string" &&
    !firebaseConfig.projectId.startsWith("YOUR_") &&
    typeof firebaseConfig.appId === "string" &&
    !firebaseConfig.appId.startsWith("YOUR_")
  );
}

let app = null;
let auth = null;
let db = null;

if (isFirebaseConfigured()) {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
}

export { app, auth, db };
