(()=> {
 const $=id=>document.getElementById(id);
 const cfg=window.FLUXOGRAM_CONFIG||{};
 let db,user,profile,peer=null,sub=null,currentRole=null;
 const say=t=>{ if($('authMsg')) $('authMsg').textContent=t; };
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const showApp=()=>{$('auth').classList.add('hide');$('app').classList.remove('hide');};
 async function start(){
   if(!window.supabase){say('Не удалось загрузить Supabase. Проверь интернет.');return;}
   if(!cfg.SUPABASE_URL||!cfg.SUPABASE_KEY||cfg.SUPABASE_URL.includes('ВСТАВЬ')||cfg.SUPABASE_KEY.includes('ВСТАВЬ')){say('Сначала заполни config.js: Project URL и Publishable key.');return;}
   db=window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_KEY);
   const {data,error}=await db.auth.getSession();
   if(error){say(error.message);return;}
   if(data.session){user=data.session.user;await enter();}
 }
 async function enter(){
   say('Загружаю FLUXOGRAM…');
   let r=await db.from('profiles').select('*').eq('id',user.id).maybeSingle();
   if(r.error){say('Ошибка профиля: '+r.error.message);return;}
   if(!r.data){
     const phone=(user.phone||'user').replace(/\D/g,'').slice(-8)||'user';
     const username='user_'+phone+'_'+user.id.slice(0,4);
     r=await db.from('profiles').upsert({id:user.id,username},{onConflict:'id'}).select().single();
     if(r.error){say('Не удалось создать профиль: '+r.error.message);return;}
   }
   profile=r.data; showApp();
   $('who').textContent=profile.username;
   $('profileName').innerHTML=esc(profile.username)+' <span class="verified">✓</span>';
   $('profileEmail').textContent=user.phone||'';
   const a=await db.from('admins').select('role').eq('user_id',user.id).maybeSingle();
   currentRole=a.data?.role||null;
   if(a.error) console.warn('Admin role lookup:',a.error.message);
   if(currentRole){
     let b=$('adminNav');
     if(!b){b=document.createElement('button');b.id='adminNav';b.innerHTML='<span>🛡</span> Панель TEAM';b.onclick=()=>page('admin');document.querySelector('.main-nav').insertBefore(b,$('logout'));}
   }
   await people();
   page('chats');
   say('');
 }
 async function people(){
   const {data,error}=await db.from('profiles').select('id,username').neq('id',user.id).order('username');
   if(error){$('users').textContent='Ошибка списка: '+error.message;return;}
   $('users').innerHTML=(data||[]).map(p=>`<div class="person" data-id="${p.id}"><span class="avatar">👤</span><span>${esc(p.username)}</span></div>`).join('')||'<div class="empty-users">Пока нет других пользователей</div>';
   $('users').querySelectorAll('[data-id]').forEach(x=>x.onclick=()=>openChat(x.dataset.id));
   if($('teamUsers')) $('teamUsers').innerHTML=(data||[]).map(p=>`<div class="person">${esc(p.username)}</div>`).join('')||'Пока нет пользователей';
 }
 async function openChat(id){
   const {data,error}=await db.from('profiles').select('*').eq('id',id).single();
   if(error){alert(error.message);return;}
   peer=data;$('chatTitle').textContent=data.username;
   $('chatEmpty').classList.add('hide');$('conversation').classList.remove('hide');$('app').classList.add('mobile-chat-open');
   await loadMessages();
   if(sub) await db.removeChannel(sub);
   sub=db.channel('dm-'+[user.id,id].sort().join('-')).on('postgres_changes',{event:'INSERT',schema:'public',table:'messages'},payload=>{
     const m=payload.new;
     if((m.sender_id===user.id&&m.recipient_id===id)||(m.sender_id===id&&m.recipient_id===user.id)) addMessage(m);
   }).subscribe();
 }
 function addMessage(m){
   if(document.querySelector(`[data-mid="${m.id}"]`))return;
   const d=document.createElement('div');d.className='bubble '+(m.sender_id===user.id?'mine':'');d.dataset.mid=m.id;d.textContent=m.body||'';$('messages').appendChild(d);$('messages').scrollTop=$('messages').scrollHeight;
 }
 async function loadMessages(){
   $('messages').innerHTML='';
   const {data,error}=await db.from('messages').select('*').or(`and(sender_id.eq.${user.id},recipient_id.eq.${peer.id}),and(sender_id.eq.${peer.id},recipient_id.eq.${user.id})`).order('created_at');
   if(error){$('messages').textContent='Ошибка загрузки сообщений: '+error.message;return;}
   (data||[]).forEach(addMessage);
 }
 $('authBtn').onclick=async()=>{
   const phone=$('email').value.trim();
   if(!$('codeBox').classList.contains('hide')){
     const {data,error}=await db.auth.verifyOtp({phone,token:$('code').value.trim(),type:'sms'});
     if(error){say(error.message);return;} user=data.user;await enter();
   }else{
     if(!/^\+[1-9]\d{7,14}$/.test(phone)){say('Введи номер в международном формате, например +49123456789.');return;}
     const {error}=await db.auth.signInWithOtp({phone,options:{shouldCreateUser:true}});
     if(error){say(error.message);return;}
     $('codeBox').classList.remove('hide');$('authBtn').textContent='Подтвердить код';say('SMS отправлено. Введи код из сообщения.');
   }
 };
 $('send').onsubmit=async e=>{
   e.preventDefault();const body=$('message').value.trim();if(!body||!peer)return;
   $('message').value='';
   const {data,error}=await db.from('messages').insert({sender_id:user.id,recipient_id:peer.id,body}).select().single();
   if(error){alert('Не удалось отправить: '+error.message);return;}addMessage(data);
 };
 function page(n){
   document.querySelectorAll('.page').forEach(x=>x.classList.add('hide'));
   $('page-'+n)?.classList.remove('hide');
   document.querySelectorAll('[data-page]').forEach(x=>x.classList.toggle('selected',x.dataset.page===n));
   const names={chats:'Все чаты',profile:'Профиль',team:'Команда',stats:'Статистика',functions:'Функции',nft:'NFT-магазин',settings:'Настройки',admin:'Панель TEAM'};
   $('heading').textContent=names[n]||'FLUXOGRAM';
   if(n==='team')people();
   if(n==='stats') Promise.all([db.from('profiles').select('*',{count:'exact',head:true}),db.from('messages').select('*',{count:'exact',head:true})]).then(([p,m])=>$('stats').textContent=`Пользователей: ${p.count??0} · Сообщений: ${m.count??0}`);
   if(n==='admin')renderAdmin();
 }
 async function renderAdmin(){
   if(!currentRole){$('adminText').textContent='Доступ запрещён: нет роли администратора.';return;}
   $('adminText').textContent=currentRole==='owner'?'Вы вошли как владелец.':'Вы вошли как администратор.';
   const [{data:users,error},{data:roles}] = await Promise.all([
     db.from('profiles').select('id,username').order('username'),
     db.from('admins').select('user_id,role')
   ]);
   if(error){$('adminUsers').textContent=error.message;return;}
   const map=new Map((roles||[]).map(x=>[x.user_id,x.role]));
   $('adminUsers').innerHTML=(users||[]).map(x=>{
     const role=map.get(x.id)||'user', isSelf=x.id===user.id;
     const canChange=currentRole==='owner'&&role!=='owner'&&!isSelf;
     return `<div class="admin-user" style="display:flex;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid #263746"><div style="flex:1"><b>${esc(x.username)}</b><small style="display:block;color:#91a4b7">${role==='owner'?'Владелец':role==='admin'?'Администратор':'Пользователь'}</small></div>${canChange?`<button data-role-id="${x.id}" data-make="${role==='admin'?'false':'true'}" style="background:#3390ec;padding:9px 12px;border-radius:8px;color:white">${role==='admin'?'Снять права':'Назначить админом'}</button>`:''}</div>`;
   }).join('')||'Нет пользователей';
   $('adminUsers').querySelectorAll('[data-role-id]').forEach(b=>b.onclick=async()=>{
     b.disabled=true;
     const {error}=await db.rpc('set_admin_role',{target_user_id:b.dataset.roleId,make_admin:b.dataset.make==='true'});
     if(error){alert(error.message);b.disabled=false;return;}await renderAdmin();
   });
 }
 document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>page(b.dataset.page));
 $('logout').onclick=$('logout2').onclick=async()=>{if(sub)await db.removeChannel(sub);await db.auth.signOut();location.reload();};
 $('topup').onclick=()=>alert('Пополнение и NFT-покупки пока демонстрационные.');
 $('search').oninput=()=>{const q=$('search').value.toLowerCase();$('users').querySelectorAll('.person').forEach(x=>x.style.display=x.textContent.toLowerCase().includes(q)?'':'none');};
 $('backToUsers').onclick=()=>{$('app').classList.remove('mobile-chat-open');$('conversation').classList.add('hide');$('chatEmpty').classList.remove('hide');};
 start();
})();
