/* Academia sign-in config.
   Paste the Firebase WEB config here after creating the project.
   This config is public by design (it identifies the project, it is not a
   password). Security comes from Firestore rules — see firestore.rules.
   NEVER put a service-account key, private key, password or OTP here. */
window.ACADEMIA_FIREBASE_CONFIG = null;
/* Example once ready:
window.ACADEMIA_FIREBASE_CONFIG = {
  apiKey: "AIza...",
  authDomain: "academia-kerala.firebaseapp.com",
  projectId: "academia-kerala",
  storageBucket: "academia-kerala.appspot.com",
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abcdef"
};
*/
/* Google email(s) allowed to see the student tracking dashboard.
   Sinan: confirm the exact Gmail you will sign in with. */
window.ACADEMIA_ADMIN_EMAILS = ["YOUR_ADMIN_GOOGLE_EMAIL"];
