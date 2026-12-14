FLUXOGRAM — единая сборка (SMS + интерфейс в стиле Telegram + TEAM)

ВАЖНО
Это самостоятельный мессенджер FLUXOGRAM, не официальный Telegram.
SMS требует включённого Phone Provider и настроенного SMS-провайдера в Supabase.
Реальные чаты работают только после настройки Supabase, RLS и Realtime.
NFT, звёзды, граммы и пополнение пока демонстрационные.

УСТАНОВКА
1. Распакуй ZIP.
2. Загрузи ВСЕ 6 файлов в корень GitHub-репозитория fluxogram, заменив старые файлы.
3. Открой config.js и вставь свои Supabase Project URL и Publishable key.
   Не вставляй service_role/secret key.
4. Supabase → SQL Editor → New query. Вставь весь setup.sql и нажми Run.
   Этот SQL обновляет существующую таблицу messages, не удаляя её, создаёт/обновляет admins и назначает owner UUID, указанный владельцем в чате.
5. Supabase → Authentication → Providers → Phone: включи Phone и настрой SMS provider.
6. Supabase → Database → Replication / Publications: включи Realtime для public.messages.
7. GitHub → Settings → Pages: источник Deploy from branch, ветка main, папка /(root).
8. Открой сайт и обнови страницу. На телефоне можно включить «Версия для ПК» при загрузке файлов в GitHub.

ВХОД
Введи номер в международном формате, например +49123456789.
Нажми «Продолжить», дождись SMS, введи код и нажми «Подтвердить код».

TEAM
После успешного входа владелец увидит «Панель TEAM».
Владелец может назначать администраторов и снимать их права.
Администраторы не могут менять роль владельца.

ЕСЛИ САЙТ ПОКАЗЫВАЕТ СТАРУЮ ВЕРСИЮ
Подожди минуту, затем обнови страницу. Если Android показывает старый сайт, открой его в режиме инкогнито или очисти кэш браузера.

Состав: index.html, style.css, app.js, config.js, setup.sql, README.txt.
