
(() => {
  const $ = id => document.getElementById(id);
  const URL = window.SUPABASE_URL;
  const KEY = window.SUPABASE_ANON_KEY;

  let db, user, profile, peer = null, sub = null, currentRole = null;

  const say = t => {
    if ($('authMsg')) $('authMsg').textContent = t;
  };

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])
  );

  async function start() {
    if (!window.supabase) return say('Не удалось загрузить Supabase.');
    if (!URL || !KEY) return say('Проверь config.js.');

    db = window.supabase.createClient(URL, KEY);

    const { data, error } = await db.auth.getSession();
    if (error) return say(error.message);

    if (data.session) {
      user = data.session.user;
      await enter();
    }
  }

  async function enter() {
    say('Загружаю FLUXOGRAM…');

    let r = await db.from('profiles').select('*')
      .eq('id', user.id).maybeSingle();

    if (r.error) return say('Ошибка профиля: ' + r.error.message);

    if (!r.data) {
      const username = 'user_' + user.id.slice(0, 8);
      r = await db.from('profiles')
        .upsert({ id: user.id, username }, { onConflict: 'id' })
        .select().single();

      if (r.error) return say('Ошибка создания профиля: ' + r.error.message);
    }

    profile = r.data;
    $('auth').classList.add('hide');
    $('app').classList.remove('hide');
    $('who').textContent = profile.username;
    $('profileName').innerHTML = esc(profile.username) + ' <span class="verified">✓</span>';
    $('profileEmail').textContent = user.email || '';

    const a = await db.from('admins').select('role')
      .eq('user_id', user.id).maybeSingle();

    currentRole = a.data?.role || null;

    if (currentRole && !$('adminNav')) {
      const b = document.createElement('button');
      b.id = 'adminNav';
      b.textContent = '🛡 Панель TEAM';
      b.onclick = () => page('admin');
      document.querySelector('.main-nav').insertBefore(b, $('logout'));
    }

    await people();
    page('chats');
    say('');
  }

  async function people() {
    const { data, error } = await db.from('profiles')
      .select('id,username').neq('id', user.id).order('username');

    if (error) {
      $('users').textContent = error.message;
      return;
    }

    $('users').innerHTML = (data || []).map(p =>
      `<div class="person" data-id="${p.id}">
        <span class="avatar">👤</span><span>${esc(p.username)}</span>
      </div>`
    ).join('') || '<div class="empty-users">Пока нет других пользователей</div>';

    $('users').querySelectorAll('[data-id]').forEach(x =>
      x.onclick = () => openChat(x.dataset.id)
    );

    if ($('teamUsers')) {
      $('teamUsers').innerHTML = (data || [])
        .map(p => `<div class="person">${esc(p.username)}</div>`).join('');
    }
  }

  async function openChat(id) {
    const { data, error } = await db.from('profiles')
      .select('*').eq('id', id).single();

    if (error) return alert(error.message);

    peer = data;
    $('chatTitle').textContent = data.username;
    $('chatEmpty').classList.add('hide');
    $('conversation').classList.remove('hide');
    $('app').classList.add('mobile-chat-open');

    await loadMessages();

    if (sub) await db.removeChannel(sub);

    sub = db.channel('dm-' + [user.id, id].sort().join('-'))
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages'
      }, payload => {
        const m = payload.new;

        if (
          (m.sender_id === user.id && m.recipient_id === id) ||
          (m.sender_id === id && m.recipient_id === user.id)
        ) addMessage(m);
      }).subscribe();
  }

  function addMessage(m) {
    if (document.querySelector(`[data-mid="${m.id}"]`)) return;

    const d = document.createElement('div');
    d.className = 'bubble ' + (m.sender_id === user.id ? 'mine' : '');
    d.dataset.mid = m.id;
    d.textContent = m.body || '';

    $('messages').appendChild(d);
    $('messages').scrollTop = $('messages').scrollHeight;
  }

  async function loadMessages() {
    $('messages').innerHTML = '';

    const { data, error } = await db.from('messages').select('*')
      .or(`and(sender_id.eq.${user.id},recipient_id.eq.${peer.id}),and(sender_id.eq.${peer.id},recipient_id.eq.${user.id})`)
      .order('created_at');

    if (error) {
      $('messages').textContent = 'Ошибка: ' + error.message;
      return;
    }

    (data || []).forEach(addMessage);
  }

  $('authBtn').onclick = async () => {
    const email = $('email').value.trim();

    if (!$('codeBox').classList.contains('hide')) {
      const { data, error } = await db.auth.verifyOtp({
        email,
        token: $('code').value.trim(),
        type: 'email'
      });

      if (error) return say(error.message);

      user = data.user;
      await enter();
    } else {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        return say('Введи правильный адрес электронной почты.');

      const { error } = await db.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: true }
      });

      if (error) return say(error.message);

      $('codeBox').classList.remove('hide');
      $('authBtn').textContent = 'Подтвердить код';
      say('Письмо отправлено. Проверь почту и введи код.');
    }
  };

  $('send').onsubmit = async e => {
    e.preventDefault();

    const body = $('message').value.trim();
    if (!body || !peer) return;

    $('message').value = '';

    const { data, error } = await db.from('messages')
      .insert({
        sender_id: user.id,
        recipient_id: peer.id,
        body
      })
      .select().single();

    if (error) return alert('Не удалось отправить: ' + error.message);

    addMessage(data);
  };

  function page(n) {
    document.querySelectorAll('.page').forEach(x => x.classList.add('hide'));
    $('page-' + n)?.classList.remove('hide');

    document.querySelectorAll('[data-page]').forEach(x =>
      x.classList.toggle('selected', x.dataset.page === n)
    );

    const names = {
      chats: 'Все чаты',
      profile: 'Профиль',
      team: 'Команда',
      stats: 'Статистика',
      functions: 'Функции',
      nft: 'NFT-магазин',
      settings: 'Настройки',
      admin: 'Панель TEAM'
    };

    $('heading').textContent = names[n] || 'FLUXOGRAM';

    if (n === 'team') people();

    if (n === 'stats') {
      Promise.all([
        db.from('profiles').select('*', { count: 'exact', head: true }),
        db.from('messages').select('*', { count: 'exact', head: true })
      ]).then(([p, m]) => {
        $('stats').textContent =
          `Пользователей: ${p.count ?? 0} · Сообщений: ${m.count ?? 0}`;
      });
    }

    if (n === 'admin') renderAdmin();
  }

  async function renderAdmin() {
    if (!currentRole) {
      $('adminText').textContent = 'Доступ запрещён.';
      return;
    }

    $('adminText').textContent =
      currentRole === 'owner'
        ? 'Вы вошли как владелец.'
        : 'Вы вошли как администратор.';

    const [{ data: users, error }, { data: roles }] = await Promise.all([
      db.from('profiles').select('id,username').order('username'),
      db.from('admins').select('user_id,role')
    ]);

    if (error) {
      $('adminUsers').textContent = error.message;
      return;
    }

    const map = new Map((roles || []).map(x => [x.user_id, x.role]));

    $('adminUsers').innerHTML = (users || []).map(x => {
      const role = map.get(x.id) || 'user';
      const canChange = currentRole === 'owner' &&
        role !== 'owner' && x.id !== user.id;

      return `<div style="display:flex;gap:12px;padding:12px 0;border-bottom:1px solid #263746">
        <div style="flex:1"><b>${esc(x.username)}</b><small>${role}</small></div>
        ${canChange ? `<button data-role-id="${x.id}" data-make="${role !== 'admin'}">
          ${role === 'admin' ? 'Снять права' : 'Назначить админом'}
        </button>` : ''}
      </div>`;
    }).join('');

    $('adminUsers').querySelectorAll('[data-role-id]').forEach(b =>
      b.onclick = async () => {
        b.disabled = true;

        const { error } = await db.rpc('set_admin_role', {
          target_user_id: b.dataset.roleId,
          make_admin: b.dataset.make === 'true'
        });

        if (error) {
          alert(error.message);
          b.disabled = false;
          return;
        }

        await renderAdmin();
      }
    );
  }

  document.querySelectorAll('[data-page]').forEach(b =>
    b.onclick = () => page(b.dataset.page)
  );

  $('logout').onclick = $('logout2').onclick = async () => {
    if (sub) await db.removeChannel(sub);
    await db.auth.signOut();
    location.reload();
  };

  $('topup').onclick = () =>
    alert('Пополнение и NFT-покупки пока демонстрационные.');

  $('search').oninput = () => {
    const q = $('search').value.toLowerCase();

    $('users').querySelectorAll('.person').forEach(x =>
      x.style.display = x.textContent.toLowerCase().includes(q) ? '' : 'none'
    );
  };

  $('backToUsers').onclick = () => {
    $('app').classList.remove('mobile-chat-open');
    $('conversation').classList.add('hide');
    $('chatEmpty').classList.remove('hide');
  };

  start();
})();
                                                            
