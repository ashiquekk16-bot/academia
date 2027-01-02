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
  function applyAdminVisibility() {
    window.__academiaAdmin = isAdmin();
    document.querySelectorAll("[data-admin-only]").forEach(function (el) {
      el.style.display = isAdmin() ? "" : "none";
    });
    if (typeof window.renderDataBar === "function") { try { window.renderDataBar(); } catch (e) {} }
  }
  function updateIdentity() {
    window.__academiaUser = user || null;
    applyAdminVisibility();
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
        : "Learning with Academia — jobs, dissertation & CV support.";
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
    var adm = document.getElementById("academiaTopAdmin");
    if (!adm && top && top.parentNode) {
      adm = document.createElement("button");
      adm.id = "academiaTopAdmin"; adm.type = "button"; adm.textContent = "📊 Admin";
      adm.style.cssText = "margin-left:auto;min-height:40px;padding:8px 16px;border:0;border-radius:999px;background:#162A43;color:#fff;font:700 14px Montserrat,system-ui,sans-serif;cursor:pointer";
      adm.addEventListener("click", function () {
        if (typeof window.go === "function") window.go("profile");
        setTimeout(function () {
          var d = document.getElementById("academiaDashboard");
          if (d) d.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 350);
        loadDashboard();
      });
      top.parentNode.insertBefore(adm, top);
    }
    if (adm) adm.style.display = isAdmin() ? "" : "none";
    if (user) {
      if (strip) strip.style.display = "none";
      if (top) top.style.display = "none";
    } else {
      if (strip) strip.style.display = "flex";
      if (top) top.style.display = "";
    }
  }
  function render() {
    applyAdminVisibility();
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
        '<p style="margin:0 0 14px;color:#5b6b7a;font-size:14px">Your saved jobs follow you on any phone.</p>' +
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
      '<div id="academiaMySubs" style="margin-top:18px"></div>' +
      (isAdmin() ? '<div id="academiaDashboard" style="margin-top:18px"></div>' : "");
    var so = document.getElementById("academiaSignOut");
    if (so) so.addEventListener("click", function () { auth.signOut(); });
    updateIdentity();
    renderSuggestionCard();
            renderTourReplay();
            setTimeout(function () { showTour(false); }, 600);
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


  /* ---------- Job submissions: admin approval first ----------
     Students submit to pendingPosts (status pending, invisible).
     Only admin can approve/reject. Approved posts merge into Feed.
     Personal "My posts" stay personal (own phone/account only, not
     shown to other students), so they are not gated here. */
  function postRow(doc, adminMode) {
    var d = doc.data() || {}, f = d.fields || {};
    var status = d.status || "pending";
    var chip = status === "approved" ? "#2FAE8F" : (status === "rejected" ? "#b3261e" : "#b7791f");
    var when = f.when || (f.lastDate ? "Last date " + f.lastDate : "");
    return '<div style="padding:12px 0;border-top:1px solid #eef3f6">' +
      '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
      '<span style="background:#14607A;color:#fff;border-radius:999px;padding:2px 10px;font-size:11px;font-weight:700">' +
      "💼 JOB" + '</span>' +
      '<span style="color:' + chip + ';font-size:12px;font-weight:800;text-transform:uppercase">' + esc(status) + "</span></div>" +
      '<b style="display:block;color:#162A43;font-size:15px;margin:6px 0 2px">' + esc(f.title || "Untitled") + "</b>" +
      '<div style="color:#5b6b7a;font-size:13px">' + esc(f.org || "") + (f.place ? " · " + esc(f.place) : "") +
      (when ? " · " + esc(when) : "") + "</div>" +
      (f.description || f.desc ? '<p style="color:#5b6b7a;font-size:13px;margin:6px 0">' + esc(String(f.description || f.desc).slice(0, 280)) + "</p>" : "") +
      '<div style="color:#8496a5;font-size:12px">By ' + esc(d.submitterName || "Student") +
      (adminMode ? " · " + esc(d.submitterEmail || "") : "") + " · " + fmtDate(d.createdAt) + "</div>" +
      (adminMode && status === "pending"
        ? '<div style="display:flex;gap:8px;margin-top:10px">' +
          '<button data-approve-post="' + doc.id + '" style="flex:1;min-height:44px;border:0;border-radius:999px;background:#2FAE8F;color:#fff;font:700 14px Montserrat,system-ui,sans-serif;cursor:pointer">✓ Approve — publish</button>' +
          '<button data-reject-post="' + doc.id + '" style="flex:1;min-height:44px;border:1px solid #e3b7b3;border-radius:999px;background:#fff;color:#b3261e;font:700 14px Montserrat,system-ui,sans-serif;cursor:pointer">Reject</button></div>'
        : "") +
      "</div>";
  }
  function loadApproved() {
    if (!db || !user) return Promise.resolve();
    return db.collection("pendingPosts").where("status", "==", "approved").limit(100).get()
      .then(function (snap) {
        var list = [];
        snap.forEach(function (doc) {
          var d = doc.data() || {};
          if (d.type === "job") list.push({ id: doc.id, type: d.type, fields: d.fields || {} });
        });
        window.__approvedCommunityPosts = list;
        if (typeof window.__mergeApprovedCommunityPosts === "function") {
          window.__mergeApprovedCommunityPosts();
          if (typeof window.__renderCurrentView === "function") { try { window.__renderCurrentView(); } catch (e) {} }
          if (typeof window.renderDataBar === "function") { try { window.renderDataBar(); } catch (e) {} }
        }
      }).catch(function () { /* rules not republished yet: approved simply absent */ });
  }
  function renderMySubs() {
    var host = document.getElementById("academiaMySubs");
    if (!host || !db || !user) return;
    host.innerHTML = '<h3 style="margin:0 0 4px;color:#162A43">My submissions</h3><p style="color:#5b6b7a;font-size:13px">Loading…</p>';
    db.collection("pendingPosts").where("uid", "==", user.uid).limit(50).get()
      .then(function (snap) {
        var docs = [];
        snap.forEach(function (doc) { if ((doc.data() || {}).type === "job") docs.push(doc); });
        docs.sort(function (a, b) {
          var ta = a.data().createdAt, tb = b.data().createdAt;
          return ((tb && tb.toMillis ? tb.toMillis() : 0) - (ta && ta.toMillis ? ta.toMillis() : 0));
        });
        host.innerHTML = '<h3 style="margin:0 0 4px;color:#162A43">My submissions (' + docs.length + ")</h3>" +
          (docs.length ? docs.map(function (doc) { return postRow(doc, false); }).join("")
                       : '<p style="color:#5b6b7a;font-size:13px">No job submitted yet. Submit one from Feed — admin approves before it shows.</p>');
      })
      .catch(function (err) {
        host.innerHTML = '<h3 style="margin:0 0 4px;color:#162A43">My submissions</h3>' +
          '<p style="color:#b3261e;font-size:13px">Could not load (' + esc(err && err.code ? err.code : "error") +
          "). Admin may need to republish Firestore rules.</p>";
      });
  }
  function fmtDate(ts) {
    try {
      var d = ts && ts.toDate ? ts.toDate() : null;
      return d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) +
        " " + d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "—";
    } catch (e) { return "—"; }
  }


  /* ---------- First-time welcome tour (once per student) ---------- */
  var tourStep = 0;
  function tourKey() { return "academia-tour-done-" + (user ? user.uid : "guest"); }
  function tourDone() { try { return localStorage.getItem(tourKey()) === "1"; } catch (e) { return false; } }
  function markTourDone() { try { localStorage.setItem(tourKey(), "1"); } catch (e) {} }
  var TOUR = [
    { icon: "💼", title: "Find jobs", line: "Kerala teaching, admin & online jobs. Fresher-friendly, with deadline alerts." },
    { icon: "🔖", title: "Save & get alerts", line: "Bookmark jobs and set reminders before last dates." },
    { icon: "🎓", title: "CV & dissertation help", line: "ATS CV made for you, dissertation & presentation support on WhatsApp." }
  ];
  function closeTour() {
    markTourDone();
    var el = document.getElementById("academiaTour");
    if (el) el.remove();
    document.body.style.overflow = "";
    var feed = document.querySelector('#bottomNav [data-nav="feed"]') || document.querySelector('[data-nav="feed"]');
    if (feed) feed.click();
  }
  function renderTourStep() {
    var el = document.getElementById("academiaTour");
    if (!el) return;
    var t = TOUR[tourStep];
    var dots = TOUR.map(function (_, i) {
      return '<span style="width:' + (i === tourStep ? "26px" : "9px") + ';height:9px;border-radius:999px;background:' + (i === tourStep ? "#9CC63B" : "rgba(255,255,255,.35)") + ';display:inline-block;transition:all .25s"></span>';
    }).join("");
    el.innerHTML =
      '<div style="max-width:420px;width:100%;text-align:center;color:#fff">' +
      '<div style="font-size:13px;font-weight:800;letter-spacing:.14em;opacity:.85">WELCOME TO ACADEMIA</div>' +
      '<div style="font-size:84px;margin:34px 0 10px;line-height:1">' + t.icon + "</div>" +
      '<h2 style="color:#fff;font:800 30px Montserrat,system-ui,sans-serif;margin:0 0 12px">' + t.title + "</h2>" +
      '<p style="font-size:16px;line-height:1.55;opacity:.94;margin:0 auto 34px;max-width:340px">' + t.line + "</p>" +
      '<div style="display:flex;gap:8px;justify-content:center;margin-bottom:30px">' + dots + "</div>" +
      '<button type="button" data-tour-next style="width:100%;min-height:56px;border:0;border-radius:999px;background:#9CC63B;color:#162A43;font:800 16px Montserrat,system-ui,sans-serif;cursor:pointer">' +
      (tourStep === TOUR.length - 1 ? "Start exploring →" : "Next →") + "</button>" +
      '<button type="button" data-tour-skip style="margin-top:14px;min-height:44px;border:0;background:none;color:#cdeffd;font:600 14px Montserrat,system-ui,sans-serif;cursor:pointer">Skip</button>' +
      "</div>";
    el.querySelector("[data-tour-next]").addEventListener("click", function () {
      if (tourStep < TOUR.length - 1) { tourStep++; renderTourStep(); } else closeTour();
    });
    el.querySelector("[data-tour-skip]").addEventListener("click", closeTour);
  }
  function showTour(force) {
    if (!user || (!force && tourDone()) || document.getElementById("academiaTour")) return;
    tourStep = 0;
    var el = document.createElement("div");
    el.id = "academiaTour";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "Welcome to Academia");
    el.style.cssText = "position:fixed;inset:0;z-index:9998;background:linear-gradient(160deg,#162A43 0%,#14607A 62%,#2FAE8F 130%);display:flex;align-items:center;justify-content:center;padding:24px;overflow:auto";
    var startX = null;
    el.addEventListener("touchstart", function (e) { startX = e.touches[0].clientX; }, { passive: true });
    el.addEventListener("touchend", function (e) {
      if (startX === null) return;
      var dx = e.changedTouches[0].clientX - startX; startX = null;
      if (dx < -50 && tourStep < TOUR.length - 1) { tourStep++; renderTourStep(); }
      else if (dx > 50 && tourStep > 0) { tourStep--; renderTourStep(); }
    }, { passive: true });
    document.body.appendChild(el);
    document.body.style.overflow = "hidden";
    renderTourStep();
  }
  function renderTourReplay() {
    var host = document.getElementById("view-profile");
    if (!host || !user) return;
    var el = document.getElementById("academiaTourReplay");
    if (!el) {
      el = document.createElement("section");
      el.id = "academiaTourReplay";
      el.style.cssText = "background:#fff;border:1px solid #e3ebef;border-radius:20px;padding:16px 18px;margin:0 0 16px;box-shadow:0 8px 24px rgba(22,42,67,.06);display:flex;align-items:center;justify-content:space-between;gap:12px";
      var sug = document.getElementById("academiaSuggestions");
      if (sug && sug.nextSibling) host.insertBefore(el, sug.nextSibling); else host.appendChild(el);
    }
    el.innerHTML = '<div><b style="color:#162A43">👋 Welcome tour</b><div style="color:#5b6b7a;font-size:13px">Jobs · CV &amp; dissertation help</div></div>' +
      '<button type="button" data-tour-replay style="min-height:46px;border:0;border-radius:999px;background:#14607A;color:#fff;padding:11px 18px;font:700 14px Montserrat,system-ui,sans-serif;cursor:pointer;white-space:nowrap">See welcome tour</button>';
    el.querySelector("[data-tour-replay]").addEventListener("click", function () { showTour(true); });
  }

  /* ---------- Suggestions: students -> admin panel ---------- */
  var suggestRating = 0;
  function suggestionSection() {
    var host = document.getElementById("view-profile");
    if (!host) return null;
    var el = document.getElementById("academiaSuggestions");
    if (!el) {
      el = document.createElement("section");
      el.id = "academiaSuggestions";
      el.setAttribute("aria-label", "Send a suggestion");
      el.style.cssText = "background:#fff;border:1px solid #e3ebef;border-radius:20px;padding:18px;margin:0 0 16px;box-shadow:0 8px 24px rgba(22,42,67,.06)";
      var authCard = document.getElementById("academiaAuthCard");
      if (authCard && authCard.nextSibling) host.insertBefore(el, authCard.nextSibling);
      else host.appendChild(el);
    }
    return el;
  }
  function renderSuggestionCard() {
    var el = suggestionSection();
    if (!el) return;
    if (!user) { el.style.display = "none"; return; }
    el.style.display = "";
    var cats = ["App improvement", "Jobs", "CV / Dissertation", "Other"];
    var stars = "";
    for (var i = 1; i <= 5; i++) {
      stars += '<button type="button" data-suggest-rating="' + i + '" aria-label="' + i + ' stars" ' +
        'style="min-width:44px;min-height:44px;border:0;background:none;font-size:26px;cursor:pointer;color:' +
        (i <= suggestRating ? "#9CC63B" : "#c7d5dd") + '">★</button>';
    }
    el.innerHTML =
      '<h2 style="margin:0 0 4px;color:#162A43;font-size:19px">💡 Send suggestion</h2>' +
      '<p style="margin:0 0 14px;color:#5b6b7a;font-size:14px">Tell us what to improve. It goes straight to the Academia admin panel.</p>' +
      '<label style="display:block;font-size:13px;font-weight:700;color:#14607A;margin-bottom:6px">Category</label>' +
      '<select id="academiaSuggestCategory" style="width:100%;min-height:48px;padding:10px 14px;border:1px solid #d7e2e8;border-radius:14px;font:600 14px Montserrat,system-ui,sans-serif;color:#162A43;background:#fff;margin-bottom:12px">' +
      cats.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + "</option>"; }).join("") + "</select>" +
      '<label style="display:block;font-size:13px;font-weight:700;color:#14607A;margin-bottom:6px">Your suggestion *</label>' +
      '<textarea id="academiaSuggestMessage" rows="4" maxlength="1000" placeholder="Example: Add more Arabic teacher jobs in Malappuram…" ' +
      'style="width:100%;box-sizing:border-box;padding:12px 14px;border:1px solid #d7e2e8;border-radius:14px;font:400 15px Montserrat,system-ui,sans-serif;color:#162A43;resize:vertical"></textarea>' +
      '<div style="display:flex;align-items:center;gap:2px;margin:8px 0 4px"><span style="font-size:13px;font-weight:700;color:#14607A;margin-right:6px">Rating (optional)</span>' + stars + "</div>" +
      '<p id="academiaSuggestError" style="display:none;color:#b3261e;font-size:13px;font-weight:600;margin:8px 0"></p>' +
      '<button type="button" data-suggest-submit style="width:100%;min-height:50px;border:0;border-radius:999px;background:linear-gradient(120deg,#14607A,#2FAE8F);color:#fff;font:700 15px Montserrat,system-ui,sans-serif;cursor:pointer">💡 Send suggestion</button>' +
      '<div id="academiaMySuggestions" style="margin-top:18px"></div>';
    renderMySuggestions();
  }
  function suggestionStatusChip(status) {
    var c = status === "done" ? "#2FAE8F" : (status === "read" ? "#14607A" : "#b7791f");
    var label = status === "done" ? "DONE ✓" : (status === "read" ? "READ" : "NEW");
    return '<span style="color:' + c + ';font-size:12px;font-weight:800">' + label + "</span>";
  }
  function renderMySuggestions() {
    var host = document.getElementById("academiaMySuggestions");
    if (!host || !db || !user) return;
    host.innerHTML = '<h3 style="margin:0 0 4px;color:#162A43">My suggestions</h3><p style="color:#5b6b7a;font-size:13px">Loading…</p>';
    db.collection("suggestions").where("uid", "==", user.uid).limit(50).get()
      .then(function (snap) {
        var docs = [];
        snap.forEach(function (doc) { docs.push(doc); });
        docs.sort(function (a, b) { return tsMs(b.data().createdAt) - tsMs(a.data().createdAt); });
        host.innerHTML = '<h3 style="margin:0 0 4px;color:#162A43">My suggestions (' + docs.length + ")</h3>" +
          (docs.length ? docs.map(function (doc) {
            var d = doc.data() || {};
            return '<div style="padding:10px 0;border-top:1px solid #eef3f6">' +
              '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
              '<span style="background:#F4F7F9;border:1px solid #e3ebef;border-radius:999px;padding:2px 10px;font-size:11px;font-weight:700;color:#14607A">' + esc(d.category || "Other") + "</span>" +
              suggestionStatusChip(d.status || "new") +
              (d.rating ? '<span style="color:#9CC63B;font-size:13px">' + "★".repeat(d.rating) + "</span>" : "") + "</div>" +
              '<p style="color:#162A43;font-size:14px;margin:6px 0 2px;white-space:pre-wrap">' + esc(d.message || "") + "</p>" +
              '<div style="color:#8496a5;font-size:12px">' + fmtDate(d.createdAt) + "</div></div>";
          }).join("")
          : '<p style="color:#5b6b7a;font-size:13px">No suggestions yet. Your ideas help Academia improve.</p>');
      })
      .catch(function (err) {
        host.innerHTML = '<h3 style="margin:0 0 4px;color:#162A43">My suggestions</h3>' +
          '<p style="color:#b3261e;font-size:13px">Could not load (' + esc(err && err.code ? err.code : "error") +
          "). Admin may need to republish Firestore rules.</p>";
      });
  }
  function submitSuggestion() {
    var msgEl = document.getElementById("academiaSuggestMessage");
    var catEl = document.getElementById("academiaSuggestCategory");
    var errEl = document.getElementById("academiaSuggestError");
    var message = msgEl ? msgEl.value.trim() : "";
    function showErr(t) { if (errEl) { errEl.textContent = t; errEl.style.display = "block"; } }
    if (!message) { showErr("Please write your suggestion first."); if (msgEl) msgEl.focus(); return; }
    if (!db || !user) { showErr("Sign in first, then send your suggestion."); return; }
    if (errEl) errEl.style.display = "none";
    db.collection("suggestions").add({
      uid: user.uid, name: user.displayName || "", email: user.email || "",
      category: catEl ? catEl.value : "Other",
      message: message.slice(0, 1000),
      rating: suggestRating || 0,
      status: "new",
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    }).then(function () {
      suggestRating = 0;
      renderSuggestionCard();
            renderTourReplay();
            setTimeout(function () { showTour(false); }, 600);
      if (typeof window.toast === "function") window.toast("Suggestion sent ✓ Thank you!");
      if (isAdmin()) loadDashboard();
    }).catch(function (err) {
      var code = err && err.code ? err.code : "error";
      showErr("Could not send (" + code + ")." +
        (code.indexOf("permission") > -1 ? " Admin must republish updated Firestore rules, then try again." : " Check internet and try again."));
    });
  }
  function suggestionAdminRow(doc) {
    var d = doc.data() || {}, status = d.status || "new";
    return '<div style="padding:12px 0;border-top:1px solid #eef3f6">' +
      '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
      '<span style="background:#14607A;color:#fff;border-radius:999px;padding:2px 10px;font-size:11px;font-weight:700">💡 ' + esc(d.category || "Other") + "</span>" +
      suggestionStatusChip(status) +
      (d.rating ? '<span style="color:#9CC63B;font-size:13px">' + "★".repeat(d.rating) + "</span>" : "") + "</div>" +
      '<p style="color:#162A43;font-size:14px;margin:6px 0 2px;white-space:pre-wrap">' + esc(d.message || "") + "</p>" +
      '<div style="color:#8496a5;font-size:12px">By ' + esc(d.name || "Student") + " · " + esc(d.email || "") + " · " + fmtDate(d.createdAt) + "</div>" +
      '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">' +
      (status === "new" ? '<button data-suggestion-status="' + doc.id + ':read" style="flex:1;min-height:44px;border:1px solid #d7e2e8;border-radius:999px;background:#F4F7F9;color:#162A43;font:700 13px Montserrat,system-ui,sans-serif;cursor:pointer">Mark read</button>' : "") +
      (status !== "done" ? '<button data-suggestion-status="' + doc.id + ':done" style="flex:1;min-height:44px;border:0;border-radius:999px;background:#2FAE8F;color:#fff;font:700 13px Montserrat,system-ui,sans-serif;cursor:pointer">✓ Done</button>' : "") +
      '<button data-suggestion-delete="' + doc.id + '" style="min-height:44px;padding:10px 16px;border:1px solid #e3b7b3;border-radius:999px;background:#fff;color:#b3261e;font:700 13px Montserrat,system-ui,sans-serif;cursor:pointer">Delete</button></div></div>';
  }
  function updateSuggestion(id, status) {
    if (!db || !isAdmin()) return;
    db.collection("suggestions").doc(id).update({
      status: status,
      reviewedAt: firebase.firestore.FieldValue.serverTimestamp(),
      reviewedBy: user.email || ""
    }).then(function () {
      loadDashboard(); renderMySuggestions();
      if (typeof window.toast === "function") window.toast(status === "done" ? "Suggestion marked done ✓" : "Marked read");
    }).catch(function (err) {
      alert("Could not update (" + (err && err.code ? err.code : "error") + "). Republish updated Firestore rules.");
    });
  }
  function deleteSuggestion(id) {
    if (!db || !isAdmin()) return;
    db.collection("suggestions").doc(id).delete().then(function () {
      loadDashboard(); renderMySuggestions();
      if (typeof window.toast === "function") window.toast("Suggestion deleted");
    }).catch(function (err) {
      alert("Could not delete (" + (err && err.code ? err.code : "error") + "). Republish updated Firestore rules.");
    });
  }

  /* ---------- Admin dashboard (Sinan only: ashiquekk16@gmail.com) ----------
     All process in one place: how many students entered, post requests
     waiting for approval + history, CV/dissertation enquiries.
     Enforced by Firestore rules; students/signed-out never see this. */
  var dash = { students: null, posts: null, enquiries: null, suggestions: null, errors: {}, query: "", sort: "joined", loading: false };
  function tsMs(ts) { return ts && ts.toMillis ? ts.toMillis() : 0; }
  function startOfDay(t) { var d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function rulesError(err) {
    var code = err && err.code ? err.code : "error";
    return '<p style="color:#b3261e;font-size:13px;font-weight:600">⚠ Could not load (' + esc(code) + ")." +
      (code.indexOf("permission") > -1
        ? " Firestore rules are not republished yet — Firebase console → Firestore → Rules → paste updated rules → Publish, then tap Refresh."
        : " Check internet, then tap Refresh.") + "</p>";
  }
  function statCard(label, value, sub) {
    return '<div style="flex:1 1 30%;min-width:96px;background:#F4F7F9;border:1px solid #e3ebef;border-radius:16px;padding:12px">' +
      '<div style="font-size:26px;font-weight:800;color:#162A43;line-height:1">' + value + "</div>" +
      '<div style="font-size:12px;font-weight:700;color:#14607A;margin-top:5px">' + label + "</div>" +
      (sub ? '<div style="font-size:11px;color:#8496a5">' + sub + "</div>" : "") + "</div>";
  }
  function studentRow(s) {
    return '<div style="display:flex;gap:10px;align-items:center;padding:10px 0;border-top:1px solid #eef3f6">' +
      (s.photo ? '<img src="' + esc(s.photo) + '" alt="" style="width:40px;height:40px;border-radius:50%;object-fit:cover;flex:none">'
               : '<span style="width:40px;height:40px;border-radius:50%;background:#14607A;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;flex:none">' + esc(initials(s.name, s.email)) + "</span>") +
      '<div style="min-width:0;flex:1"><b style="color:#162A43;font-size:14px">' + esc(s.name || "Student") + "</b>" +
      '<div style="color:#5b6b7a;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(s.email || "") + "</div>" +
      '<div style="color:#8496a5;font-size:12px">Joined ' + fmtDate(s.joinedAt) + " · Active " + fmtDate(s.lastActive) +
      " · Saved " + (s.savedCount || 0) + " · Applied " + (s.appliedCount || 0) + " · Posts " + (s.myPostsCount || 0) + "</div></div></div>";
  }
  function renderStudentList() {
    var host = document.getElementById("academiaDashStudents");
    if (!host || !dash.students) return;
    var q = dash.query.toLowerCase();
    var list = dash.students.filter(function (s) {
      return !q || String(s.name || "").toLowerCase().indexOf(q) > -1 ||
             String(s.email || "").toLowerCase().indexOf(q) > -1;
    });
    list.sort(function (a, b) {
      if (dash.sort === "active") return tsMs(b.lastActive) - tsMs(a.lastActive);
      if (dash.sort === "name") return String(a.name || "").localeCompare(String(b.name || ""));
      return tsMs(b.joinedAt) - tsMs(a.joinedAt);
    });
    host.innerHTML = list.length ? list.map(studentRow).join("")
      : '<p style="color:#5b6b7a;font-size:13px">' + (dash.students.length ? "No student matches your search." : "No students yet. They appear here as soon as they sign in.") + "</p>";
  }
  function enquiryRow(d) {
    var kind = String(d.kind || "whatsapp").toLowerCase();
    var label = kind.indexOf("cv") > -1 ? "💼 ATS CV" :
      (kind.indexOf("diss") > -1 || kind.indexOf("research") > -1 ? "📚 Dissertation" : "💬 WhatsApp");
    return '<div style="padding:12px 0;border-top:1px solid #eef3f6">' +
      '<span style="background:#F4F7F9;border:1px solid #e3ebef;border-radius:999px;padding:2px 10px;font-size:11px;font-weight:700;color:#14607A">' + label + "</span>" +
      '<b style="display:block;color:#162A43;font-size:14px;margin:6px 0 2px">' + esc(d.name || "Student") + "</b>" +
      '<div style="color:#5b6b7a;font-size:12px">' + esc(d.email || "") + " · " + fmtDate(d.at) + "</div>" +
      (d.detail ? '<p style="color:#5b6b7a;font-size:13px;margin:6px 0 0;white-space:pre-wrap">' + esc(String(d.detail).slice(0, 500)) + "</p>" : "") +
      "</div>";
  }
  function renderDashboard() {
    var host = document.getElementById("academiaDashboard");
    if (!host || !isAdmin()) return;
    var now = Date.now(), today = startOfDay(now), week = today - 6 * 86400000;
    var st = dash.students || [], posts = dash.posts || [], enq = dash.enquiries || [];
    var joinedToday = st.filter(function (s) { return tsMs(s.joinedAt) >= today; }).length;
    var joinedWeek = st.filter(function (s) { return tsMs(s.joinedAt) >= week; }).length;
    var activeToday = st.filter(function (s) { return tsMs(s.lastActive) >= today; }).length;
    posts = posts.filter(function (d) { return (d.data() || {}).type === "job"; }); /* Events removed */
    var pending = posts.filter(function (d) { return (d.data().status || "pending") === "pending"; });
    var approved = posts.filter(function (d) { return d.data().status === "approved"; });
    var rejected = posts.filter(function (d) { return d.data().status === "rejected"; });
    var history = approved.concat(rejected).sort(function (a, b) {
      return Math.max(tsMs(b.data().reviewedAt), tsMs(b.data().createdAt)) -
             Math.max(tsMs(a.data().reviewedAt), tsMs(a.data().createdAt));
    }).slice(0, 30);
    pending.sort(function (a, b) { return tsMs(a.data().createdAt) - tsMs(b.data().createdAt); });
    var sugg = (dash.suggestions || []).slice().sort(function (a, b) { return tsMs(b.data().createdAt) - tsMs(a.data().createdAt); });
    var suggNew = sugg.filter(function (d) { return (d.data().status || "new") === "new"; }).length;
    var enqSorted = enq.slice().sort(function (a, b) { return tsMs(b.at) - tsMs(a.at); }).slice(0, 50);
    var anyError = dash.errors.students || dash.errors.posts || dash.errors.enquiries || dash.errors.suggestions;
    host.innerHTML =
      '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">' +
      '<h3 style="margin:0;color:#162A43;font-size:19px;flex:1">📊 Admin Dashboard</h3>' +
      '<button data-dash-refresh style="min-height:40px;padding:8px 16px;border:0;border-radius:999px;background:#9CC63B;color:#162A43;font:700 13px Montserrat,system-ui,sans-serif;cursor:pointer">↻ Refresh</button></div>' +
      '<p style="color:#8496a5;font-size:12px;margin:4px 0 14px">Only you (' + esc(user.email || "") + ') can see this.</p>' +
      (anyError ? '<div style="background:#fdf0ef;border:1px solid #f0c9c5;border-radius:14px;padding:12px;margin-bottom:14px">' +
        '<b style="color:#b3261e;font-size:13px">Some data could not load.</b>' +
        '<p style="color:#b3261e;font-size:13px;margin:4px 0 0">If it says permission-denied, republish the updated Firestore rules: Firebase console → Firestore → Rules → paste → Publish. Then tap Refresh.</p></div>' : "") +
      '<div style="display:flex;gap:10px;flex-wrap:wrap">' +
      statCard("Students entered", dash.students ? st.length : "—", joinedToday + " joined today") +
      statCard("Joined this week", dash.students ? joinedWeek : "—", "last 7 days") +
      statCard("Active today", dash.students ? activeToday : "—", "opened Academia") +
      statCard("⏳ Post requests", dash.posts ? pending.length : "—", "waiting approval") +
      statCard("Approved / Rejected", dash.posts ? approved.length + " / " + rejected.length : "—", "post history") +
      statCard("Enquiries", dash.enquiries ? enq.length : "—", "CV · dissertation · WhatsApp") +
      statCard("💡 New suggestions", dash.suggestions ? suggNew : "—", (dash.suggestions ? sugg.length : "—") + " total from students") +
      "</div>" +
      '<h3 style="margin:22px 0 4px;color:#162A43">⏳ Post requests waiting (' + pending.length + ")</h3>" +
      (dash.errors.posts ? rulesError(dash.errors.posts)
        : pending.length ? pending.map(function (doc) { return postRow(doc, true); }).join("")
        : '<p style="color:#5b6b7a;font-size:13px">Nothing waiting. New job submissions come here for your approval.</p>') +
      '<h3 style="margin:22px 0 8px;color:#162A43">🎓 Students (' + (dash.students ? st.length : "—") + ")</h3>" +
      (dash.errors.students ? rulesError(dash.errors.students)
        : '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:4px">' +
          '<input id="academiaDashSearch" type="search" placeholder="Search name or email" value="' + esc(dash.query) + '" ' +
          'style="flex:1;min-width:160px;min-height:44px;padding:10px 14px;border:1px solid #d7e2e8;border-radius:999px;font:400 14px Montserrat,system-ui,sans-serif;color:#162A43">' +
          '<select id="academiaDashSort" style="min-height:44px;padding:10px;border:1px solid #d7e2e8;border-radius:999px;font:600 13px Montserrat,system-ui,sans-serif;color:#162A43;background:#fff">' +
          '<option value="joined"' + (dash.sort === "joined" ? " selected" : "") + '>Newest joined</option>' +
          '<option value="active"' + (dash.sort === "active" ? " selected" : "") + '>Recently active</option>' +
          '<option value="name"' + (dash.sort === "name" ? " selected" : "") + '>Name A–Z</option></select></div>' +
          '<div id="academiaDashStudents"></div>') +
      '<h3 style="margin:22px 0 4px;color:#162A43">💡 Suggestions (' + (dash.suggestions ? sugg.length : "—") + (suggNew ? " · " + suggNew + " new" : "") + ")</h3>" +
      (dash.errors.suggestions ? rulesError(dash.errors.suggestions)
        : sugg.length ? sugg.slice(0, 50).map(suggestionAdminRow).join("")
        : '<p style="color:#5b6b7a;font-size:13px">No suggestions yet. Student suggestions appear here.</p>') +
      '<h3 style="margin:22px 0 4px;color:#162A43">💬 Enquiries (' + (dash.enquiries ? enq.length : "—") + ")</h3>" +
      (dash.errors.enquiries ? rulesError(dash.errors.enquiries)
        : enqSorted.length ? enqSorted.map(enquiryRow).join("")
        : '<p style="color:#5b6b7a;font-size:13px">No enquiries logged yet. CV/dissertation WhatsApp taps appear here.</p>') +
      '<h3 style="margin:22px 0 4px;color:#162A43">🗂 Post history (' + history.length + ")</h3>" +
      (dash.errors.posts ? rulesError(dash.errors.posts)
        : history.length ? history.map(function (doc) { return postRow(doc, true); }).join("")
        : '<p style="color:#5b6b7a;font-size:13px">No approved/rejected posts yet.</p>');
    renderStudentList();
    var search = document.getElementById("academiaDashSearch");
    if (search) search.addEventListener("input", function () { dash.query = search.value; renderStudentList(); });
    var sort = document.getElementById("academiaDashSort");
    if (sort) sort.addEventListener("change", function () { dash.sort = sort.value; renderStudentList(); });
  }
  function loadDashboard() {
    var host = document.getElementById("academiaDashboard");
    if (!host || !db || !isAdmin() || dash.loading) return Promise.resolve();
    dash.loading = true;
    if (!dash.students && !dash.posts && !dash.enquiries && !dash.suggestions)
      host.innerHTML = '<h3 style="margin:0;color:#162A43">📊 Admin Dashboard</h3><p style="color:#5b6b7a;font-size:13px">Loading students, post requests, suggestions &amp; enquiries…</p>';
    function grab(name, query, map) {
      return query.get().then(function (snap) {
        var list = []; snap.forEach(function (doc) { list.push(map(doc)); });
        dash[name] = list; delete dash.errors[name];
      }).catch(function (err) { dash[name] = null; dash.errors[name] = err; });
    }
    return Promise.all([
      grab("students", db.collection("students").limit(500), function (doc) { return doc.data() || {}; }),
      grab("posts", db.collection("pendingPosts").limit(200), function (doc) { return doc; }),
      grab("enquiries", db.collection("enquiries").limit(200), function (doc) { return doc.data() || {}; }),
      grab("suggestions", db.collection("suggestions").limit(200), function (doc) { return doc; })
    ]).then(function () { dash.loading = false; renderDashboard(); });
  }
  function renderPending() { loadDashboard(); }
  function reviewPost(id, status) {
    if (!db || !isAdmin()) return;
    db.collection("pendingPosts").doc(id).update({
      status: status,
      reviewedAt: firebase.firestore.FieldValue.serverTimestamp(),
      reviewedBy: user.email || ""
    }).then(function () {
      loadDashboard(); renderMySubs(); loadApproved();
      if (typeof window.toast === "function") window.toast(status === "approved" ? "Approved — now live in Feed ✓" : "Rejected");
    }).catch(function (err) {
      alert("Could not " + status + " (" + (err && err.code ? err.code : "error") + "). Republish updated Firestore rules.");
    });
  }
  window.AcademiaPosts = {
    submit: function (type, fields) {
      if (!db || !user) return Promise.reject({ code: "auth/not-signed-in" });
      return db.collection("pendingPosts").add({
        type: "job", fields: fields, status: "pending",
        uid: user.uid, submitterName: user.displayName || "", submitterEmail: user.email || "",
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      }).then(function (ref) { renderMySubs(); return ref; });
    }
  };

  function renderAdmin() { loadDashboard(); }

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
    return ref.get().then(function (doc) {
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
  window.AcademiaLogEnquiry = function (kind, detail) { logEnquiry(kind, detail); };
  function logEnquiry(kind, detail) {
    if (!user || !db) return;
    db.collection("enquiries").add({
      uid: user.uid, name: user.displayName || "", email: user.email || "",
      kind: kind, detail: String(detail || "").slice(0, 500),
      at: firebase.firestore.FieldValue.serverTimestamp()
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
      if (b) { e.preventDefault(); signIn(); return; }
      var rf = e.target.closest ? e.target.closest("[data-dash-refresh]") : null;
      if (rf) { loadDashboard(); return; }
      var so2 = e.target.closest ? e.target.closest("[data-suggest-open]") : null;
      if (so2) {
        if (typeof window.go === "function") window.go("profile");
        setTimeout(function () {
          var sec = document.getElementById("academiaSuggestions");
          if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
          var ta = document.getElementById("academiaSuggestMessage");
          if (ta) ta.focus();
        }, 350);
        return;
      }
      var sr = e.target.closest ? e.target.closest("[data-suggest-rating]") : null;
      if (sr) {
        var keepMsg = document.getElementById("academiaSuggestMessage");
        var keepCat = document.getElementById("academiaSuggestCategory");
        var mv = keepMsg ? keepMsg.value : "", cv = keepCat ? keepCat.value : "";
        suggestRating = parseInt(sr.getAttribute("data-suggest-rating"), 10) || 0;
        renderSuggestionCard();
            renderTourReplay();
            setTimeout(function () { showTour(false); }, 600);
        var m2 = document.getElementById("academiaSuggestMessage");
        var c2 = document.getElementById("academiaSuggestCategory");
        if (m2) m2.value = mv;
        if (c2 && cv) c2.value = cv;
        return;
      }
      var ss = e.target.closest ? e.target.closest("[data-suggest-submit]") : null;
      if (ss) { submitSuggestion(); return; }
      var su = e.target.closest ? e.target.closest("[data-suggestion-status]") : null;
      if (su) {
        var parts = su.getAttribute("data-suggestion-status").split(":");
        updateSuggestion(parts[0], parts[1]);
        return;
      }
      var sd = e.target.closest ? e.target.closest("[data-suggestion-delete]") : null;
      if (sd) {
        if (window.confirm("Delete this suggestion?"))
          deleteSuggestion(sd.getAttribute("data-suggestion-delete"));
        return;
      }
      var ap = e.target.closest ? e.target.closest("[data-approve-post]") : null;
      if (ap) { reviewPost(ap.getAttribute("data-approve-post"), "approved"); return; }
      var rj = e.target.closest ? e.target.closest("[data-reject-post]") : null;
      if (rj) {
        if (window.confirm("Reject this submission? It will not appear in Feed."))
          reviewPost(rj.getAttribute("data-reject-post"), "rejected");
      }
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
          applyAdminVisibility();
          if (u) {
            loadApproved();
            renderMySubs();
            renderSuggestionCard();
            renderTourReplay();
            setTimeout(function () { showTour(false); }, 600);
            sync().then(function () { if (isAdmin()) loadDashboard(); });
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
          if (a) {
            var txt = "";
            try { txt = decodeURIComponent((a.href.split("text=")[1] || "").split("&")[0].replace(/\+/g, " ")); } catch (e2) {}
            var low = txt.toLowerCase();
            var kind = (low.indexOf("cv") > -1 || low.indexOf("cover letter") > -1 || low.indexOf("linkedin") > -1) ? "ats-cv"
              : (low.indexOf("dissertation") > -1 || low.indexOf("research") > -1 || low.indexOf("viva") > -1 || low.indexOf("topic") > -1) ? "dissertation"
              : "whatsapp";
            logEnquiry(kind, txt);
          }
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
