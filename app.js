
const SUPABASE_URL = "https://xpdnkdgmbtuqnitwsant.supabase.co";
const SUPABASE_KEY = "sb_publishable_a8RGoJGPUsJMw3aatWRtYg_ZPi_n8mi";

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const $ = id => document.getElementById(id);
let me = null;
let peer = null;
let users = [];
let channel = null;
let mode = "login";

$("loginTab").onclick = () => setMode("login");
$("registerTab").onclick = () => setMode("register");

function setMode(m) {
  mode = m;
  $("displayName").hidden = m !== "register";
  $("username").placeholder = "Email";
  $("authButton").textContent = m === "login" ? "Войти" : "Создать аккаунт";
  $("loginTab").classList.toggle("selected", m === "login");
  $("registerTab").classList.toggle("selected", m === "register");
  $("authError").textContent = "";
}

function showError(message) {
  $("authError").textContent = message;
}

$("authButton").onclick = async () => {
  showError("");
  const email = $("username").value.trim();
  const password = $("password").value;
  const displayName = $("displayName").value.trim();

  if (!email || !password) return showError("Введи email и пароль.");
  if (mode === "register" && !displayName) return showError("Введи имя пользователя.");

  $("authButton").disabled = true;

  try {
    if (mode === "register") {
      const { data, error } = await sb.auth.signUp({
        email,
        password,
        options: { data: { username: displayName } }
      });
      if (error) throw error;

      if (!data.session) {
        showError("Проверь почту и подтверди регистрацию. Затем войди.");
        return;
      }
      await start(data.user);
    } else {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await start(data.user);
    }
  } catch (e) {
    showError(e.message);
  } finally {
    $("authButton").disabled = false;
  }
};

async function start(user) {
  me = user;

  const username = user.user_metadata?.username || user.email.split("@")[0];

  const { error } = await sb.from("profiles").upsert({
    id: user.id,
    username
  });
  if (error) throw error;

  $("auth").hidden = true;
  $("app").hidden = false;
  $("who").textContent = "@" + username;
  $("profileName").textContent = username;
  $("profileUsername").textContent = "@" + username;
  $("profileRole").textContent = "Пользователь";
  $("adminNav").hidden = true;

  await loadUsers();
  listenMessages();
}

async function loadUsers() {
  const { data, error } = await sb
    .from("profiles")
    .select("id, username")
    .neq("id", me.id)
    .order("username");

  if (error) throw error;

  users = data || [];
  renderUsers(users);
}

function renderUsers(list) {
  $("users").innerHTML = list.map(u => `
    <div class="person" data-id="${u.id}">
      <div class="avatar">${escapeHTML(u.username[0] || "U")}</div>
      <div><b>${escapeHTML(u.username)}</b>
      <div class="muted">@${escapeHTML(u.username)}</div></div>
    </div>
  `).join("") || "<p class='muted'>Пока нет других пользователей.</p>";

  document.querySelectorAll(".person").forEach(el => {
    el.onclick = () => openPeer(el.dataset.id);
  });
}

$("search").oninput = () => {
  const q = $("search").value.toLowerCase();
  renderUsers(users.filter(u => u.username.toLowerCase().includes(q)));
};

async function openPeer(id) {
  peer = users.find(u => u.id === id);
  if (!peer) return;

  $("chatPanel").hidden = false;
  $("peerName").textContent = peer.username;
  $("messages").innerHTML = "";

  const { data, error } = await sb.from("messages")
    .select("*")
    .or(
      `and(user_id.eq.${me.id},recipient_id.eq.${peer.id}),and(user_id.eq.${peer.id},recipient_id.eq.${me.id})`
    )
    .order("created_at");

  if (error) {
    $("messages").textContent = error.message;
    return;
  }

  (data || []).forEach(renderMessage);
  $("chatPanel").scrollIntoView({ behavior: "smooth" });
}

function renderMessage(m) {
  const el = document.createElement("div");
  el.className = "bubble " + (m.user_id === me.id ? "mine" : "");
  el.textContent = m.message;
  $("messages").appendChild(el);
  $("messages").scrollTop = $("messages").scrollHeight;
}

$("sendForm").onsubmit = async e => {
  e.preventDefault();

  const message = $("messageText").value.trim();
  if (!message || !peer) return;

  $("messageText").value = "";

  const { error } = await sb.from("messages").insert({
    user_id: me.id,
    recipient_id: peer.id,
    message
  });

  if (error) alert("Не удалось отправить: " + error.message);
};

function listenMessages() {
  if (channel) sb.removeChannel(channel);

  channel = sb.channel("fluxogram-messages")
    .on("postgres_changes", {
      event: "INSERT",
      schema: "public",
      table: "messages"
    }, payload => {
      const m = payload.new;
      if (
        peer &&
        ((m.user_id === me.id && m.recipient_id === peer.id) ||
         (m.user_id === peer.id && m.recipient_id === me.id))
      ) {
        renderMessage(m);
      }
    })
    .subscribe();
}

$("back").onclick = () => {
  $("chatPanel").hidden = true;
  peer = null;
};

document.querySelectorAll("nav button[data-page]").forEach(b => {
  b.onclick = () => {
    document.querySelectorAll(".page").forEach(p => p.hidden = true);
    $(b.dataset.page).hidden = false;
    document.querySelectorAll("nav button").forEach(x =>
      x.classList.toggle("selected", x === b)
    );
  };
});

$("logout").onclick = async () => {
  await sb.auth.signOut();
  location.reload();
};

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;",
    '"': "&quot;", "'": "&#39;"
  }[c]));
}

async function boot() {
  const { data } = await sb.auth.getSession();
  if (data.session) {
    try {
      await start(data.session.user);
    } catch (e) {
      showError(e.message);
    }
  }
}

boot();
    
