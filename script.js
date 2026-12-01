
// EM AR SOCIAL — Supabase Configuration
const SUPABASE_URL = "https://imfmotiqxhunrlbezsew.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_YEslHtEDN4iW1CFDS5bWqQ_Aibxw0Ev";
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

  if (error) throw error;
  if (data) return data;

  const display_name =
    user.user_metadata?.display_name ||
    user.email.split("@")[0];

  const { data: created, error: insertError } = await db
    .from("profiles")
    .upsert({ id: user.id, display_name })
    .select()
    .single();

  if (insertError) throw insertError;

  return created;
}

async function loadApp(user) {
  currentUser = user;

  try {
    currentProfile = await ensureProfile(user);
    showApp();
    syncProfileUI();
    await loadFeed();
  } catch (err) {
    toast("Setup issue: " + err.message);
    console.error(err);
  }
}

function syncProfileUI() {
  const name = currentProfile?.display_name || "Member";

  $("sideName").textContent = name;

  $("sideAvatar").innerHTML =
    currentProfile?.avatar_url
      ? `<img src="${esc(currentProfile.avatar_url)}">`
      : esc(initials(name));

  $("composerAvatar").innerHTML = $("sideAvatar").innerHTML;
  $("profileAvatar").innerHTML = $("sideAvatar").innerHTML;

  $("profileName").textContent = name;
  $("profileEmail").textContent = currentUser.email;

  $("editName").value = name;
  $("editBio").value = currentProfile?.bio || "";
}

// NAVIGATION
document.querySelectorAll(".nav-item").forEach(btn => {
  btn.addEventListener("click", async () => {
    document.querySelectorAll(".nav-item")
      .forEach(x => x.classList.toggle("active", x === btn));

    const section = btn.dataset.section;

    ["feed", "profile", "people"].forEach(s => {
      $(`${s}Section`).classList.toggle("hidden", s !== section);
    });

    if (section === "profile") await loadMyPosts();
    if (section === "people") await loadPeople();
  });
});

// UPDATE PROFILE
$("profileForm").addEventListener("submit", async e => {
  e.preventDefault();

  const display_name = $("editName").value.trim();
  const bio = $("editBio").value.trim();

  if (!display_name) return;

  const { data, error } = await db
    .from("profiles")
    .update({ display_name, bio })
    .eq("id", currentUser.id)
    .select()
    .single();

  if (error) {
    $("profileMessage").textContent = error.message;
    return;
  }

  currentProfile = data;
  syncProfileUI();

  $("profileMessage").textContent = "Profile updated.";
});

// IMAGE UPLOAD PREVIEW
$("postImage").addEventListener("change", e => {
  const file = e.target.files[0];
  if (!file) return;

  if (!file.type.startsWith("image/")) {
    toast("Please choose an image.");
    e.target.value = "";
    return;
  }

  if (file.size > 8 * 1024 * 1024) {
    toast("Image must be 8 MB or smaller.");
    e.target.value = "";
    return;
  }

  selectedImage = file;

  $("imagePreview").src = URL.createObjectURL(file);
  $("imagePreviewWrap").classList.remove("hidden");
  $("fileName").textContent = file.name;
});

function clearSelectedImage() {
  $("postImage").value = "";
  selectedImage = null;
  $("imagePreviewWrap").classList.add("hidden");
  $("imagePreview").src = "";
  $("fileName").textContent = "Images up to 8 MB";
}

$("clearImage").addEventListener("click", clearSelectedImage);

// CREATE POST
$("postForm").addEventListener("submit", async e => {
  e.preventDefault();

  const content = $("postText").value.trim();

  if (!content && !selectedImage) {
    toast("Write something or add a photo.");
    return;
  }

  const btn = $("publishBtn");
  btn.disabled = true;

  try {
    let image_url = null;

    if (selectedImage) {
      const ext = selectedImage.name
        .split(".").pop().toLowerCase()
        .replace(/[^a-z0-9]/g, "") || "jpg";

      const path =
        `${currentUser.id}/${crypto.randomUUID()}.${ext}`;

      const { error: uploadError } = await db.storage
        .from(BUCKET)
        .upload(path, selectedImage, {
          cacheControl: "3600",
          upsert: false,
          contentType: selectedImage.type
        });

      if (uploadError) throw uploadError;

      const { data } = db.storage
        .from(BUCKET)
        .getPublicUrl(path);

      image_url = data.publicUrl;
    }

    const { error } = await db
      .from("posts")
      .insert({
        user_id: currentUser.id,
        content,
        image_url
      });

    if (error) throw error;

    $("postText").value = "";
    clearSelectedImage();

    await loadFeed();
    toast("Your post is live!");

  } catch (err) {
    toast(err.message || "Could not publish post.");
    console.error(err);
  } finally {
    btn.disabled = false;
  }
});

$("refreshBtn").addEventListener("click", loadFeed);

// GET POSTS
async function getPosts(userId = null) {
  let query = db
    .from("posts")
    .select(`
      id,
      user_id,
      content,
      image_url,
      created_at,
      profiles(display_name,avatar_url),
      likes(user_id),
      comments(
        id,
        user_id,
        content,
        created_at,
        profiles(display_name)
      )
    `)
    .order("created_at", { ascending: false })
    .limit(50);

  if (userId) query = query.eq("user_id", userId);

  const { data, error } = await query;

  if (error) throw error;

  return data || [];
}

// DISPLAY POSTS
function renderPosts(posts, target) {
  if (!posts.length) {
    target.innerHTML =
      '<div class="empty-state">No posts yet. Be the first to share a moment!</div>';
    return;
  }

  target.innerHTML = posts.map(post => {
    const author = post.profiles?.display_name || "Member";

    const liked = post.likes?.some(
      l => l.user_id === currentUser.id
    );

    const comments = post.comments || [];

    return `
      <article class="post-card glass" data-post="${post.id}">

        <div class="post-head">
          ${avatarHTML(author, post.profiles?.avatar_url)}
          <div>
            <div class="post-author">${esc(author)}</div>
            <div class="post-date">${timeAgo(post.created_at)}</div>
          </div>
        </div>

        ${post.content
          ? `<div class="post-body">${esc(post.content)}</div>`
          : ""}

        ${post.image_url
          ? `<img class="post-image" src="${esc(post.image_url)}" alt="Post image" loading="lazy">`
          : ""}

        <div class="post-actions">
          <button class="action-btn ${liked ? "liked" : ""}" data-like="${post.id}">
            ${liked ? "♥" : "♡"} ${post.likes?.length || 0} Likes
          </button>

          <button class="action-btn" data-comments="${post.id}">
            ▱ ${comments.length} Comments
          </button>
        </div>

        <div class="comments" id="comments-${post.id}">
          <div class="comment-list">
            ${comments.map(c => `
              <div class="comment-row">
                <b>${esc(c.profiles?.display_name || "Member")}</b>
                ${esc(c.content)}
              </div>
            `).join("")}
          </div>

          <form class="comment-form" data-comment-form="${post.id}">
            <input name="comment" maxlength="500"
              placeholder="Write a comment..." required>
            <button type="submit">Send</button>
          </form>
        </div>
      </article>
    `;
  }).join("");
}

// LOAD FEED
async function loadFeed() {
  const target = $("feed");
  target.innerHTML = '<div class="empty-state">Loading posts...</div>';

  try {
    renderPosts(await getPosts(), target);
  } catch (err) {
    target.innerHTML =
      `<div class="empty-state">Could not load feed: ${esc(err.message)}</div>`;
  }
}

// LOAD MY POSTS
async function loadMyPosts() {
  const target = $("myPosts");
  target.innerHTML = '<div class="empty-state">Loading...</div>';

  try {
    renderPosts(await getPosts(currentUser.id), target);
  } catch (err) {
    target.innerHTML =
      `<div class="empty-state">${esc(err.message)}</div>`;
  }
}

// LIKE / UNLIKE
document.addEventListener("click", async e => {
  const like = e.target.closest("[data-like]");

  if (like) {
    const postId = like.dataset.like;
    like.disabled = true;

    try {
      const { data: existing, error: checkError } = await db
        .from("likes")
        .select("id")
        .eq("post_id", postId)
        .eq("user_id", currentUser.id)
        .maybeSingle();

      if (checkError) throw checkError;

      if (existing) {
        const { error } = await db
          .from("likes")
          .delete()
          .eq("id", existing.id);

        if (error) throw error;

      } else {
        const { error } = await db
          .from("likes")
          .insert({
            post_id: postId,
            user_id: currentUser.id
          });

        if (error) throw error;
      }

      await loadFeed();

      if (!$("profileSection").classList.contains("hidden")) {
        await loadMyPosts();
      }

    } catch (err) {
      toast(err.message);
    } finally {
      like.disabled = false;
    }
  }

  const cm = e.target.closest("[data-comments]");

  if (cm) {
    $(`comments-${cm.dataset.comments}`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }
});

// COMMENTS
document.addEventListener("submit", async e => {
  const form = e.target.closest("[data-comment-form]");
  if (!form) return;

  e.preventDefault();

  const input = form.elements.comment;
  const content = input.value.trim();

  if (!content) return;

  const btn = form.querySelector("button");
  btn.disabled = true;

  try {
    const { error } = await db.from("comments").insert({
      post_id: form.dataset.commentForm,
      user_id: currentUser.id,
      content
    });

    if (error) throw error;

    await loadFeed();

    if (!$("profileSection").classList.contains("hidden")) {
      await loadMyPosts();
    }

  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
});

// PEOPLE DIRECTORY
async function loadPeople() {
  const target = $("peopleList");
  target.textContent = "Loading people...";

  const { data, error } = await db
    .from("profiles")
    .select("id,display_name,bio,avatar_url")
    .neq("id", currentUser.id)
    .order("display_name")
    .limit(60);

  if (error) {
    target.textContent = error.message;
    return;
  }

  if (!data.length) {
    target.innerHTML =
      '<div class="empty-state">You are one of the first here. Invite a friend to join!</div>';
    return;
  }

  target.innerHTML = data.map(p => `
    <div class="person-row">
      ${avatarHTML(p.display_name, p.avatar_url)}
      <div class="person-info">
        <strong>${esc(p.display_name)}</strong>
        <small>${esc(p.bio || "EM AR SOCIAL member")}</small>
      </div>
    </div>
  `).join("");
}

// RESTORE SESSION
db.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_IN" && session?.user && !currentUser) {
    loadApp(session.user);
  }

  if (event === "SIGNED_OUT") {
    currentUser = null;
    showAuth();
  }
});

// INITIAL LOAD
(async () => {
  const { data: { session } } = await db.auth.getSession();

  if (session?.user) {
    await loadApp(session.user);
  } else {
    showAuth();
  }
})();
