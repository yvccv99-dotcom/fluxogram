const SUPABASE_URL = "https://xpdnkdgmbtuqnitwsant.supabase.co";
const SUPABASE_KEY = "sb_publishable_a8RGoJGPUsJMw3aatWRtYg_ZPi_n8mi";

const db = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY
);

let me = null;
let profile = null;
let users = [];
let peer = null;
let subscription = null;

const $ = id => document.getElementById(id);

function showMessage(text) {
  $("msg").textContent = text;
}

async function enter(user) {
  me = user;

  let result = await db
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  profile = result.data;

  if (!profile) {
    const username =
      user.user_metadata.username ||
      user.email.split("@")[0];

    const created = await db
      .from("profiles")
      .insert({
        id: user.id,
        username
      })
      .select()
      .single();

    if (created.error) {
      showMessage(created.error.message);
      return;
    }

    profile = created.data;
  }

  $("auth").classList.add("hidden");
  $("app").classList.remove("hidden");

  await loadUsers();
}

async function loadUsers() {
  const result = await db
    .from("profiles")
    .select("id, username")
    .neq("id", me.id)
    .order("username");

  if (result.error) {
    showMessage(result.error.message);
    return;
  }

  users = result.data || [];
  renderUsers();
}

function renderUsers() {
  const query = $("search").value.toLowerCase();

  $("list").innerHTML = users
    .filter(user =>
      user.username.toLowerCase().includes(query)
    )
    .map(user => `
      <button class="person" data-id="${user.id}">
        <span class="avatar">
          ${user.username[0].toUpperCase()}
        </span>
        <span>
          <b>${user.username}</b>
          <br>
          <small>Открыть чат</small>
        </span>
      </button>
    `).join("");

  document.querySelectorAll(".person").forEach(button => {
    button.onclick = () => openChat(button.dataset.id);
  });
}

$("search").oninput = renderUsers;

$("signup").onclick = async () => {
  const email = $("email").value.trim();
  const password = $("pass").value;
  const username = $("uname").value.trim();

  if (!email || password.length < 6 || !username) {
    showMessage("Заполни все поля. Пароль — минимум 6 символов.");
    return;
  }

  const result = await db.auth.signUp({
    email,
    password,
    options: {
      data: { username }
    }
  });

  showMessage(
    result.error?.message ||
    "Проверь почту для подтверждения регистрации."
  );
};

$("login").onclick = async () => {
  const result = await db.auth.signInWithPassword({
    email: $("email").value.trim(),
    password: $("pass").value
  });

  showMessage(result.error?.message || "Вход выполнен.");
};

async function openChat(id) {
  peer = users.find(user => user.id === id);

  if (!peer) return;

  $("app").classList.add("open");
  $("title").textContent = peer.username;
  $("status").textContent = "личный чат";
  $("sendform").classList.remove("hidden");
  $("back").classList.remove("hidden");

  await loadMessages();

  if (subscription) {
    await db.removeChannel(subscription);
  }

  subscription = db
    .channel("chat-" + [me.id, id].sort().join("-"))
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "messages"
      },
      event => {
        const message = event.new;

        if (
          (message.user_id === me.id &&
           message.recipient_id === id) ||
          (message.user_id === id &&
           message.recipient_id === me.id)
        ) {
          addMessage(message);
        }
      }
    )
    .subscribe();
}

async function loadMessages() {
  const result = await db
    .from("messages")
    .select("*")
    .or(
      `and(user_id.eq.${me.id},recipient_id.eq.${peer.id}),` +
      `and(user_id.eq.${peer.id},recipient_id.eq.${me.id})`
    )
    .order("created_at");

  $("content").innerHTML = "";

  if (result.error) {
    $("content").textContent = result.error.message;
    return;
  }

  (result.data || []).forEach(addMessage);
}

function addMessage(message) {
  const bubble = document.createElement("div");

  bubble.className =
    "bubble " +
    (message.user_id === me.id ? "mine" : "");

  bubble.textContent = message.message;

  $("content").appendChild(bubble);
  $("content").scrollTop = $("content").scrollHeight;
}

$("sendform").onsubmit = async event => {
  event.preventDefault();

  const message = $("message").value.trim();

  if (!message || !peer) return;

  const result = await db
    .from("messages")
    .insert({
      user_id: me.id,
      recipient_id: peer.id,
      message
    });

  if (result.error) {
    alert(result.error.message);
  } else {
    $("message").value = "";
  }
};

$("back").onclick = () => {
  $("app").classList.remove("open");
  $("back").classList.add("hidden");
  $("sendform").classList.add("hidden");
  peer = null;
};

$("new").onclick = () => {
  alert(
    users.length
      ? "Выбери собеседника в списке."
      : "Пока нет других пользователей."
  );
};

(async () => {
  const result = await db.auth.getSession();

  if (result.data.session) {
    await enter(result.data.session.user);
  }

  db.auth.onAuthStateChange((_event, session) => {
    if (session?.user) enter(session.user);
  });
})();
document.getElementById("login").addEventListener("click", async () => {
  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("pass").value;
  const msg = document.getElementById("msg");

  const { data, error } = await db.auth.signInWithPassword({
    email,
    password
  });

  if (error) {
    msg.textContent = error.message;
    return;
  }

  document.getElementById("auth").classList.add("hidden");
  document.getElementById("app").classList.remove("hidden");
  document.getElementById("who").textContent =
    data.user.email || "Пользователь";
  msg.textContent = "";
});
