// EM AR SOCIAL — Supabase Configuration
const SUPABASE_URL = "https://otcoizrguwznxjtcqomk.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_FxlPmqXYvSbQsct2AG98ng_wwsA8fX0";
const BUCKET = "emar-social-media";

const db = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY
);

const $ = id => document.getElementById(id);

let currentUser = null;
let currentProfile = null;
let authMode = "login";
let selectedImage = null;
let toastTimer;

function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3000);
}

function esc(value = "") {
  return String(value).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;",
    '"': "&quot;", "'": "&#39;"
  }[c]));
}

function initials(name = "EM AR") {
  return name.trim().split(/\s+/).slice(0, 2)
    .map(x => x[0] || "").join("").toUpperCase() || "E";
}

function avatarHTML(name, url, extra = "") {
  return `<div class="avatar ${extra}">
    ${url ? `<img src="${esc(url)}" alt="">` : esc(initials(name))}
  </div>`;
}

function timeAgo(value) {
  const d = new Date(value);
  const s = Math.max(0, (Date.now() - d) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + "m ago";
  if (s < 86400) return Math.floor(s / 3600) + "h ago";
  return d.toLocaleDateString();
}

function setAuthMessage(msg) {
  $("authMessage").textContent = msg;
}

function showAuth() {
  $("authView").classList.remove("hidden");
  $("appView").classList.add("hidden");
  $("signOutBtn").classList.add("hidden");
  $("headerUser").textContent = "";
}

function showApp() {
  $("authView").classList.add("hidden");
  $("appView").classList.remove("hidden");
  $("signOutBtn").classList.remove("hidden");
  $("headerUser").textContent =
    currentProfile?.display_name || currentUser.email;
}

// LOGIN / REGISTER TABS
document.querySelectorAll("[data-auth-tab]").forEach(btn => {
  btn.addEventListener("click", () => {
    authMode = btn.dataset.authTab;

    document.querySelectorAll("[data-auth-tab]")
      .forEach(x => x.classList.toggle("active", x === btn));

    $("nameLabel").classList.toggle("hidden", authMode !== "signup");

    $("authSubmit").innerHTML =
      authMode === "signup"
        ? 'Create account <span>→</span>'
        : 'Log in <span>→</span>';

    setAuthMessage("");
  });
});

// LOGIN / SIGNUP
$("authForm").addEventListener("submit", async e => {
  e.preventDefault();

  const email = $("email").value.trim();
  const password = $("password").value;
  const btn = $("authSubmit");

  btn.disabled = true;
  setAuthMessage("Please wait...");

  try {
    if (authMode === "signup") {
      const name = $("fullName").value.trim();

      if (!name) throw Error("Please enter your name.");

      const { data, error } = await db.auth.signUp({
        email,
        password,
        options: {
          data: { display_name: name }
        }
      });

      if (error) throw error;

      if (data.session) {
        await loadApp(data.user);
      } else {
        setAuthMessage(
          "Account created! Check your email to confirm, then log in."
        );
      }

    } else {
      const { data, error } =
        await db.auth.signInWithPassword({ email, password });

      if (error) throw error;

      await loadApp(data.user);
    }

  } catch (err) {
    setAuthMessage(err.message || "Something went wrong.");
  } finally {
    btn.disabled = false;
  }
});

// SIGN OUT
$("signOutBtn").addEventListener("click", async () => {
  await db.auth.signOut();
  currentUser = null;
  currentProfile = null;
  showAuth();
  toast("Signed out.");
});

// PROFILE
async function ensureProfile(user) {
  const { data, error } = await db
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();
