/* Academia sign-in config.
   Firebase WEB config (public by design — it identifies the project, it is
   not a password). Security comes from Firestore rules — see firestore.rules.
   NEVER put a service-account key, private key, password or OTP here. */
window.ACADEMIA_FIREBASE_CONFIG = {
  apiKey: "AIzaSyBEgN_Oxl6x4n1xLFOP9urjQhd5uKAXq3Q",
  authDomain: "academia-kerala.firebaseapp.com",
  projectId: "academia-kerala",
  storageBucket: "academia-kerala.firebasestorage.app",
  messagingSenderId: "705084752675",
  appId: "1:705084752675:web:8ff20dd847f530cc920296",
  measurementId: "G-THY5NDJRYL"
};
/* Google email(s) allowed to see the student tracking dashboard.
   Sinan: confirm the exact Gmail you will sign in with, then replace
   YOUR_ADMIN_GOOGLE_EMAIL below (and REPLACE_ADMIN_EMAIL in firestore.rules). */
window.ACADEMIA_ADMIN_EMAILS = ["YOUR_ADMIN_GOOGLE_EMAIL"];
