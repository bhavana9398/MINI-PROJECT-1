# WarrantyGuard — Warranty & Receipt Expiry Vault

WarrantyGuard is a responsive web application for tracking product warranties, storing compressed receipt photos, and receiving 7-day expiry alerts—now powered by **Firebase Authentication** and **Cloud Firestore** with per-user data isolation.

## Project Structure (VS Code Ready)

```text
WarrantyVault/
├── .vscode/
│   └── settings.json          # VS Code editor & Live Server settings
├── css/
│   ├── style.css              # Dashboard & shared WarrantyGuard theme styles
│   └── auth.css               # Login & Sign Up page styles
├── js/
│   ├── firebase-config.js     # Firebase App, Auth, and Firestore setup
│   ├── auth.js                # Login, registration, validation & password toggle
│   └── app.js                 # Dashboard logic, Firestore sync & receipt compression
├── index.html                 # Main WarrantyGuard dashboard
├── login.html                 # User Login page
├── signup.html                # User Registration (Sign Up) page
├── firestore.rules            # Firestore security rules isolating user records
└── firebase.json              # Firebase CLI config (Firestore rules + Hosting)
```

## Firebase Setup

1. **Create a Firebase Project** in the [Firebase Console](https://console.firebase.google.com/).
2. **Register a Web App** (`</>` icon) in Project Settings and copy the `firebaseConfig` object.
3. **Update `js/firebase-config.js`** with your project's credentials (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`).
4. **Enable Email/Password Authentication**:
   - Go to **Authentication → Sign-in method → Email/Password** and enable it.
   - Under **Authentication → Settings → Authorized domains**, ensure `127.0.0.1` and `localhost` are listed (both are enabled by default).
5. **Create Cloud Firestore & Apply Security Rules**:
   - Go to **Firestore Database → Create database**.
   - In the **Rules** tab, paste the contents of `firestore.rules` (or deploy via Firebase CLI: `firebase deploy --only firestore:rules`).

## Running Locally in VS Code

Because Firebase ES modules and Authentication require an HTTP(S) origin rather than `file://`, open the `WarrantyVault` folder in VS Code and start **Live Server** (`Go Live` on port `5500`), or run any local static server (such as `npx serve .` or `python -m http.server 5500`) and open `http://127.0.0.1:5500`.
