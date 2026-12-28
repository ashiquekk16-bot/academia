/* Academia student sign-in (Firebase Auth Google + Firestore).
   Inactive until auth-config.js contains a real Firebase web config.
   Never breaks the app: every path is guarded and failures stay silent
   except a small note in Profile. */
(function () {
  "use strict";
  var cfg = window.ACADEMIA_FIREBASE_CONFIG || null;
  var admins = (window.ACADEMIA_ADMIN_EMAILS || []).map(function (e) {
    return String(e).toLowerCase();
  });
  var configured = !!(cfg && cfg.apiKey && cfg.projectId && cfg.authDomain);
  var auth = null, db = null, user = null, lastSnap = "", syncTimer = null, authResolved = false, syncError = "";
  var persistenceReady = null; /* resolves once LOCAL persistence is set */

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function isAdmin() {
    return !!(user && user.email && admins.indexOf(user.email.toLowerCase()) > -1);
  }

  function initials(name, email) {
    var parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return String(email || "S").slice(0, 1).toUpperCase();
  }
  function updateIdentity() {
    window.__academiaUser = user || null;
    if (!user) return;
    var name = user.displayName || "Student";
    document.querySelectorAll("[data-user-name]").forEach(function (el) { el.textContent = name; });
    document.querySelectorAll("[data-user-sub]").forEach(function (el) {
      el.textContent = isAdmin() ? "Founder · Academia" : (user.email || "Academia student");
    });
    document.querySelectorAll("[data-user-handle]").forEach(function (el) {
      el.textContent = isAdmin() ? "Founder · Academia · " + (user.email || "") : (user.email || "Academia student");
    });
    document.querySelectorAll("[data-user-bio]").forEach(function (el) {
      el.textContent = isAdmin() ? "Founder of Academia. Building tools for students."
        : "Learning with Academia — jobs, events, dissertation & CV support.";
    });
    document.querySelectorAll("[data-user-badge]").forEach(function (el) {
      el.style.display = isAdmin() ? "" : "none";
    });
    updateAvatars();
  }

  /* ---------- UI card in Profile ---------- */
  function card() {
    var host = document.getElementById("view-profile");
    if (!host) return null;
    var el = document.getElementById("academiaAuthCard");
    if (!el) {
      el = document.createElement("section");
      el.id = "academiaAuthCard";
      el.setAttribute("aria-label", "Student sign in");
      el.style.cssText = "background:#fff;border:1px solid #e3ebef;border-radius:20px;padding:18px;margin:0 0 16px;box-shadow:0 8px 24px rgba(22,42,67,.06)";
      host.insertBefore(el, host.firstChild);
    }
    return el;
  }

  /* ---------- Sign-in gate: no entry until signed in ---------- */
  function gate() {
    var g = document.getElementById("academiaGate");
    if (!g) return;
    var loading = document.getElementById("academiaGateLoading");
    var content = document.getElementById("academiaGateContent");
    if (user) {
      g.style.display = "none";
      document.body.style.overflow = "";
    } else {
      g.style.display = "flex";
      document.body.style.overflow = "hidden";
      if (authResolved) {
        if (loading) loading.style.display = "none";
        if (content) content.style.display = "block";
      }
    }
  }
  function renderStrip() {
    var strip = document.getElementById("academiaSignInStrip");
    var top = document.getElementById("academiaTopSignIn");
    if (user) {
      if (strip) strip.style.display = "none";
      if (top) top.style.display = "none";
    } else {
      if (strip) strip.style.display = "flex";
      if (top) top.style.display = "";
    }
  }
  function render() {
    gate();
    renderStrip();
    var el = card();
    if (!el) return;
    if (!configured) {
      el.innerHTML =
        '<h2 style="margin:0 0 6px;color:#162A43;font-size:19px">Student sign-in</h2>' +
        '<p style="margin:0;color:#5b6b7a;font-size:14px">Coming soon. Saved jobs stay on this phone for now.</p>';
      return;
    }
    if (!user) {
      el.innerHTML =
        '<h2 style="margin:0 0 6px;color:#162A43;font-size:19px">Sign in to Academia</h2>' +
        '<p style="margin:0 0 14px;color:#5b6b7a;font-size:14px">Your saved jobs &amp; events follow you on any phone.</p>' +
        '<button id="academiaSignIn" data-academia-signin style="display:flex;align-items:center;gap:10px;min-height:48px;padding:12px 20px;border:1px solid #d7e2e8;border-radius:999px;background:#fff;color:#162A43;font:600 15px Montserrat,system-ui,sans-serif;cursor:pointer">' +
        '<span style="font-weight:800;color:#14607A">G</span> Continue with Google</button>' +
        '<p style="margin:12px 0 0;color:#8496a5;font-size:12px">We save your name, email and saved items so Academia can help you. Only Academia can see them.</p>';
      var b = document.getElementById("academiaSignIn");
      if (b) b.addEventListener("click", signIn);
      return;
    }
    var photo = user.photoURL
      ? '<img src="' + esc(user.photoURL) + '" alt="" style="width:52px;height:52px;border-radius:50%;object-fit:cover">'
      : '<span style="width:52px;height:52px;border-radius:50%;background:linear-gradient(135deg,#14607A,#162A43);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700">' +
        esc(initials(user.displayName, user.email)) + "</span>";
    el.innerHTML =
      '<div style="display:flex;gap:14px;align-items:center">' + photo +
      '<div style="min-width:0"><h2 style="margin:0;color:#162A43;font-size:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' +
      esc(user.displayName || "Student") + '</h2>' +
      '<p style="margin:2px 0 0;color:#5b6b7a;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' +
      esc(user.email || "") + "</p></div></div>" +
      '<p id="academiaSyncStatus" style="margin:12px 0;color:' + (syncError ? "#b3261e" : "#14607A") + ';font-size:13px;font-weight:600">' +
      (syncError ? esc(syncError) : "✓ Signed in — saved items sync to your account.") + "</p>" +
      '<button id="academiaSignOut" style="min-height:44px;padding:10px 18px;border:1px solid #d7e2e8;border-radius:999px;background:#F4F7F9;color:#162A43;font:600 14px Montserrat,system-ui,sans-serif;cursor:pointer">Sign out</button>' +
      (isAdmin() ? '<div id="academiaAdmin" style="margin-top:18px"></div>' : "");
    var so = document.getElementById("academiaSignOut");
    if (so) so.addEventListener("click", function () { auth.signOut(); });
    updateIdentity();
  }
  function updateAvatars() {
    if (!user) return;
    var ini = initials(user.displayName, user.email);
    document.querySelectorAll("[data-user-avatar]").forEach(function (a) {
      if (user.photoURL) {
        a.innerHTML = '<img src="' + esc(user.photoURL) + '" alt="">';
      } else {
        a.textContent = ini;
      }
    });
  }

  /* ---------- Admin tracking (Sinan only, enforced by Firestore rules) ---------- */
  function fmtDate(ts) {
    try {
      var d = ts && ts.toDate ? ts.toDate() : null;
      return d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) +
        " " + d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "—";
    } catch (e) { return "—"; }
  }
  function renderAdmin() {
    var host = document.getElementById("academiaAdmin");
    if (!host || !db) return;
    host.innerHTML = '<h3 style="margin:0 0 8px;color:#162A43">Students</h3><p style="color:#5b6b7a;font-size:13px">Loading…</p>';
    db.collection("students").limit(200).get()
      .then(function (snap) {
        var rows = "";
        snap.forEach(function (doc) {
          var s = doc.data() || {};
          rows += '<div style="display:flex;gap:10px;align-items:center;padding:10px 0;border-top:1px solid #eef3f6">' +
            (s.photo ? '<img src="' + esc(s.photo) + '" alt="" style="width:38px;height:38px;border-radius:50%;object-fit:cover">'
                     : '<span style="width:38px;height:38px;border-radius:50%;background:#14607A;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700">' + esc(initials(s.name, s.email)) + "</span>") +
            '<div style="min-width:0;flex:1"><b style="color:#162A43;font-size:14px">' + esc(s.name || "Student") + "</b>" +
            '<div style="color:#5b6b7a;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(s.email || "") + "</div>" +
            '<div style="color:#8496a5;font-size:12px">Joined ' + fmtDate(s.joinedAt) + " · Active " + fmtDate(s.lastActive) +
            " · Saved " + (s.savedCount || 0) + " · Applied " + (s.appliedCount || 0) + "</div></div></div>";
        });
        host.innerHTML = '<h3 style="margin:0 0 4px;color:#162A43">Students (' + snap.size + ")</h3>" +
          (rows || '<p style="color:#5b6b7a;font-size:13px">No students yet.</p>');
      })
      .catch(function () {
        host.innerHTML = '<h3 style="margin:0 0 4px;color:#162A43">Students</h3>' +
          '<p style="color:#b3261e;font-size:13px">Could not load. Check Firestore rules admin email.</p>';
      });
  }

  /* ---------- Sync saved items from phone storage ---------- */
  function localData() {
    try { return JSON.parse(localStorage.getItem("ilm-student-data-v1") || "{}"); }
    catch (e) { return {}; }
  }
  function trueKeys(obj) {
    return Object.keys(obj || {}).filter(function (k) { return obj[k]; });
  }
  function sync() {
    if (!user || !db) return Promise.resolve(false);
    var d = localData();
    var payload = {
      name: user.displayName || "", email: user.email || "", photo: user.photoURL || "",
      savedJobs: trueKeys(d.savedJobs), applied: trueKeys(d.applied),
      registered: trueKeys(d.registered), notified: trueKeys(d.notified),
      savedCount: trueKeys(d.savedJobs).length + trueKeys(d.registered).length,
      appliedCount: trueKeys(d.applied).length,
      myPosts: (Array.isArray(d.userPosts) ? d.userPosts : []).map(function (p) {
        return { id: p.id || "", subject: p.subject || "", caption: p.caption || "", at: p.at || 0 };
      }),
      myPostsCount: Array.isArray(d.userPosts) ? d.userPosts.length : 0
    };
    var snap = JSON.stringify(payload);
    var ref = db.collection("students").doc(user.uid);
    var FV = firebase.firestore.FieldValue;
    ref.get().then(function (doc) {
      var write = Object.assign({}, payload, { lastActive: FV.serverTimestamp() });
      if (!doc.exists) write.joinedAt = FV.serverTimestamp();
      if (snap === lastSnap && doc.exists) {
        return ref.set({ lastActive: FV.serverTimestamp() }, { merge: true });
      }
      lastSnap = snap;
      return ref.set(write, { merge: true });
    }).then(function () {
      if (syncError) { syncError = ""; render(); }
      return true;
    }).catch(function (err) {
      syncError = "⚠ Could not save your student record (" + (err && err.code ? err.code : "error") +
        "). Check internet / Firestore rules, then reopen.";
      var st = document.getElementById("academiaSyncStatus");
      if (st) { st.textContent = syncError; st.style.color = "#b3261e"; }
      return false;
    });
  }
  function logEnquiry(kind) {
    if (!user || !db) return;
    db.collection("enquiries").add({
      uid: user.uid, name: user.displayName || "", email: user.email || "",
      kind: kind, at: firebase.firestore.FieldValue.serverTimestamp()
    }).catch(function () {});
  }

  /* ---------- Sign in ---------- */
  function signIn() {
    if (!configured) { alert("Sign-in is loading. Check internet and tap again."); return; }
    if (!auth) { alert("Sign-in is still loading. Wait a few seconds and tap again."); return; }
    var provider = new firebase.auth.GoogleAuthProvider();
    /* Stay signed in on this device until manual sign-out: make sure
       LOCAL persistence is applied before any sign-in attempt. */
    (persistenceReady || Promise.resolve())
      .then(function () { return auth.signInWithPopup(provider); })
      .catch(function (err) {
      var code = err && err.code ? err.code : "";
      if (code === "auth/popup-blocked" || code === "auth/popup-closed-by-user" ||
          code === "auth/cancelled-popup-request" ||
          code === "auth/operation-not-supported-in-this-environment") {
        auth.signInWithRedirect(provider).catch(function (e2) {
          alert("Sign-in could not open. Please try again. (" + (e2 && e2.code ? e2.code : "error") + ")");
        });
      } else if (code !== "auth/user-cancelled") {
        alert("Sign-in failed. Please try again. (" + code + ")");
      }
    });
  }
  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement("script");
      s.src = src; s.onload = res; s.onerror = rej;
      document.head.appendChild(s);
    });
  }
  function init() {
    document.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest("[data-academia-signin]") : null;
      if (b) { e.preventDefault(); signIn(); }
    });
    render();
    if (!configured) {
      authResolved = true;
      gate();
      var ge2 = document.getElementById("academiaGateError");
      if (ge2) { ge2.style.display = "block"; ge2.textContent = "Sign-in is being set up. Please try again soon."; }
      return;
    }
    var base = "https://www.gstatic.com/firebasejs/10.12.2/";
    loadScript(base + "firebase-app-compat.js")
      .then(function () { return loadScript(base + "firebase-auth-compat.js"); })
      .then(function () { return loadScript(base + "firebase-firestore-compat.js"); })
      .then(function () {
        firebase.initializeApp(cfg);
        auth = firebase.auth();
        db = firebase.firestore();
        /* Persistent sign-in: once a student signs in on this device,
           the app opens directly every time — no sign-in again — until
           they tap Sign out themselves. LOCAL persistence stores the
           session in IndexedDB/localStorage so it survives closing the
           app, restarting the phone and PWA relaunches. The gate stays
           on its Loading state until Firebase restores the session, so
           signed-in students never see a sign-in flash. */
        persistenceReady = auth
          .setPersistence(firebase.auth.Auth.Persistence.LOCAL)
          .catch(function () { /* default is already LOCAL; never block entry */ });
        persistenceReady.then(function () {
          return auth.getRedirectResult().catch(function () {});
        });
        auth.onAuthStateChanged(function (u) {
          authResolved = true;
          user = u;
          render();
          if (u) {
            sync().then(function () { if (isAdmin()) renderAdmin(); });
            clearInterval(syncTimer);
            syncTimer = setInterval(sync, 30000);
          } else {
            clearInterval(syncTimer);
          }
        });
        document.addEventListener("visibilitychange", function () {
          if (!document.hidden) sync();
        });
        document.addEventListener("click", function (e) {
          var a = e.target.closest ? e.target.closest('a[href*="wa.me/918590409367"]') : null;
          if (a) logEnquiry("whatsapp");
          setTimeout(sync, 800);
        }, true);
      })
      .catch(function () {
        authResolved = true;
        gate();
        var ge = document.getElementById("academiaGateError");
        if (ge) { ge.style.display = "block"; ge.textContent = "Sign-in could not load. Check internet, then reopen the app."; }
        var el = card();
        if (el && !user) {
          var p = document.createElement("p");
          p.style.cssText = "margin:12px 0 0;color:#b3261e;font-size:13px";
          p.textContent = "Sign-in could not load. Check internet, then reopen the app.";
          el.appendChild(p);
        }
      });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else { init(); }
})();
