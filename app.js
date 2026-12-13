let me=null, socket=null, peer=null, users=[];
const $=id=>document.getElementById(id);
let mode="login";
$("loginTab").onclick=()=>setMode("login"); $("registerTab").onclick=()=>setMode("register");
function setMode(m){mode=m;$("displayName").hidden=m!=="register";$("authButton").textContent=m==="login"?"Войти":"Создать аккаунт";$("loginTab").classList.toggle("selected",m==="login");$("registerTab").classList.toggle("selected",m==="register");$("authError").textContent=""}
$("authButton").onclick=async()=>{
  $("authError").textContent="";
  const body={username:$("username").value,password:$("password").value,displayName:$("displayName").value};
  try{const r=await fetch("/api/"+(mode==="login"?"login":"register"),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw Error(d.error);await start(d.user)}catch(e){$("authError").textContent=e.message}
};
async function api(url,opts={}){const r=await fetch(url,{...opts,headers:{"Content-Type":"application/json",...(opts.headers||{})}});const d=await r.json();if(!r.ok)throw Error(d.error||"Ошибка");return d}
async function boot(){try{const d=await api("/api/me");await start(d.user)}catch{}}
async function start(user){
 me=user;$("auth").hidden=true;$("app").hidden=false;
 $("who").textContent="@"+me.username;
 $("profileName").innerHTML=esc(me.displayName)+(me.verified?' <span class="verified">✔</span>':'');
 $("profileUsername").textContent="@"+me.username;
 $("profileRole").textContent=({owner:"Владелец",admin:"Администратор",moderator:"Модератор",user:"Пользователь"})[me.role];
 $("adminNav").hidden=!["owner","admin","moderator"].includes(me.role);
 socket=io();
 socket.on("connect_error",e=>console.warn(e.message));
 socket.on("message",m=>{if(peer&&((m.sender_id===peer.id)||(m.sender_id===me.id)))renderMessage(m)});
 await loadUsers();
}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
async function loadUsers(){const d=await api("/api/users");users=d.users;renderUsers(users)}
function renderUsers(list){$("users").innerHTML=list.map(u=>`<div class="person" data-id="${u.id}"><div class="avatar">${esc(u.displayName[0]||"U")}</div><div><b>${esc(u.displayName)} ${u.verified?'<span class="verified">✔</span>':""}</b><div class="muted">@${esc(u.username)}</div></div></div>`).join("")||"<p class='muted'>Пользователей пока нет. Пригласи друзей зарегистрироваться.</p>";document.querySelectorAll(".person").forEach(el=>el.onclick=()=>openPeer(Number(el.dataset.id)))}
$("search").oninput=()=>renderUsers(users.filter(u=>(u.displayName+" "+u.username).toLowerCase().includes($("search").value.toLowerCase())));
async function openPeer(id){peer=users.find(u=>u.id===id);if(!peer)return;$("chatPanel").hidden=false;$("peerName").innerHTML=esc(peer.displayName)+(peer.verified?' <span class="verified">✔</span>':"");socket.emit("join",id);$("messages").innerHTML="";const d=await api("/api/messages/"+id);d.messages.forEach(renderMessage);$("chatPanel").scrollIntoView({behavior:"smooth"})}
function renderMessage(m){const el=document.createElement("div");el.className="bubble "+(m.sender_id===me.id?"mine":"");el.innerHTML=esc(m.body)+"<small>"+esc(m.display_name)+" · "+esc(m.created_at)+"</small>";$("messages").appendChild(el);$("messages").scrollTop=$("messages").scrollHeight}
$("sendForm").onsubmit=e=>{e.preventDefault();const body=$("messageText").value.trim();if(!body||!peer)return;socket.emit("message",{peerId:peer.id,body});$("messageText").value=""};
$("back").onclick=()=>{$("chatPanel").hidden=true;peer=null};
document.querySelectorAll("nav button[data-page]").forEach(b=>b.onclick=()=>{document.querySelectorAll(".page").forEach(p=>p.hidden=true);$(b.dataset.page).hidden=false;document.querySelectorAll("nav button").forEach(x=>x.classList.toggle("selected",x===b));if(b.dataset.page==="admin")loadAdmin()});
$("logout").onclick=async()=>{await api("/api/logout",{method:"POST"});location.reload()};
async function loadAdmin(){
 try{const d=await api("/api/admin/users");$("adminUsers").innerHTML=d.users.map(u=>`<div class="adminrow"><b>${esc(u.display_name)}</b> ${u.verified?'<span class="verified">✔</span>':""}<div class="muted">@${esc(u.username)} · ${esc(u.role)} · ${u.banned?"заблокирован":"активен"}</div><div>
 ${me.role==="owner"&&u.role!=="owner"?`<select data-role="${u.id}"><option value="user">Пользователь</option><option value="moderator" ${u.role==="moderator"?"selected":""}>Модератор</option><option value="admin" ${u.role==="admin"?"selected":""}>Администратор</option></select><button data-setrole="${u.id}">Роль</button>`:""}
 ${u.role!=="owner"&&u.id!==me.id?`<button data-act="verify" data-id="${u.id}">${u.verified?"Снять галочку":"Верифицировать"}</button><button class="ban" data-act="${u.banned?"unban":"ban"}" data-id="${u.id}">${u.banned?"Разблокировать":"Бан"}</button><button class="ban" data-act="delete" data-id="${u.id}">Удалить</button>`:""}
 </div></div>`).join("");
 document.querySelectorAll("[data-act]").forEach(b=>b.onclick=async()=>{if(!confirm("Подтвердить действие?"))return;await api("/api/admin/users/"+b.dataset.id+"/action",{method:"POST",body:JSON.stringify({action:b.dataset.act})});await loadAdmin();await loadUsers()});
 document.querySelectorAll("[data-setrole]").forEach(b=>b.onclick=async()=>{const id=b.dataset.setrole,role=document.querySelector(`[data-role="${id}"]`).value;await api("/api/admin/users/"+id+"/role",{method:"POST",body:JSON.stringify({role})});await loadAdmin()});
 }catch(e){$("adminUsers").textContent=e.message}
}
boot();