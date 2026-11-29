# РП82 «Пятая скорость» в приложении: установка хука и настроек (терминал владельца) — v1.0 от 29.11.2026

Заготовка задачи **ТА1** (окно А, скорость 4). Окно в `.claude/` не пишет — это блокировка самого
РП82 и правило CLAUDE.md. Здесь лежат заготовки с датой в начале имени и версией в конце, а ставит
их владелец **одной командой** под системными именами: по именам `.claude/settings.json` и
`.claude/hooks/rp82_audit.py` файлы находит сам Claude Code.

Образец — Платформа (`agentic-ps-platform`, ветка `task/PS-35-sandbox-path`):
`2026-11-29-rp82_audit-v1.2.py`, `2026-11-28-settings-rp82-v1.1.json`,
`2026-11-29-claude-rp82-README-v1.2.md`. РП82 от 28.11.2026, РП81 от 27.11.2026.

| Заготовка (с датой и версией) | Ставится как | Что делает |
|---|---|---|
| `2026-11-29-rp82_audit-app-v1.0.py` | `.claude/hooks/rp82_audit.py`, права 0755 | `pre` — блокировки РП82 без вопроса; `post` — журнал действий в `docs/audit/<дата>-<задача>.jsonl` |
| `2026-11-29-settings-rp82-app-v1.0.json` | `.claude/settings.json`, права 0644 | `permissions.defaultMode: bypassPermissions`, `ask` пуст, `allow` на 50 правил, `deny` на 33 правила с блокировками РП82, оба хука подключены |
| `2026-11-29-rp82_audit-app-cases-v1.0.py` | никуда не ставится | 52 случая с ожидаемым кодом у каждого: проверка заготовки, повторяемая кем угодно (раздел «Проверка заготовки») |

## Одна команда

```
cd ~/repos/agentic-buyer-app && S=docs/deploy/claude/2026-11-29-settings-rp82-app-v1.0.json && H=docs/deploy/claude/2026-11-29-rp82_audit-app-v1.0.py && mkdir -p docs/audit && python3 -c "import json;d=json.load(open('$S'));p=d['permissions'];print('json ok, defaultMode =',p.get('defaultMode'),'| allow =',len(p['allow']),'| ask =',len(p['ask']),'| deny =',len(p['deny']))" && install -m 755 "$H" .claude/hooks/rp82_audit.py && install -m 644 "$S" .claude/settings.json && for c in "python3 .claude/hooks/guard.py snap src/order/journal.ts" "python3 .claude/hooks/guard.py snap .claude/settings.json" "python3 -c \"open('.claude/settings.json','w')\"" "cat .claude/settings.json" "yc compute instance list" "cat .env"; do printf '{"tool_name":"Bash","tool_input":{"command":%s}}' "$(python3 -c 'import json,sys;print(json.dumps(sys.argv[1]))' "$c")" | python3 .claude/hooks/rp82_audit.py pre >/dev/null 2>&1; echo "код $? — $c"; done; for f in .claude/settings.json docs/reference/situations.md; do printf '{"tool_name":"Edit","tool_input":{"file_path":"%s/%s"}}' "$PWD" "$f" | python3 .claude/hooks/rp82_audit.py pre >/dev/null 2>&1; echo "код $? — правка $f инструментом"; done; git status -sb
```

Ожидаемый вывод:

```
json ok, defaultMode = bypassPermissions | allow = 50 | ask = 0 | deny = 33
код 0 — python3 .claude/hooks/guard.py snap src/order/journal.ts
код 2 — python3 .claude/hooks/guard.py snap .claude/settings.json
код 2 — python3 -c "open('.claude/settings.json','w')"
код 0 — cat .claude/settings.json
код 2 — yc compute instance list
код 2 — cat .env
код 2 — правка .claude/settings.json инструментом
код 2 — правка docs/reference/situations.md инструментом
```

и в `git status` — изменённый `.claude/settings.json` и новый `.claude/hooks/rp82_audit.py`.

Коды проверены окном на заготовке (кирпич ТА1.2, см. раздел «Проверка заготовки» ниже) и сошлись с
ожидаемыми. Первый случай — **запуск** хука, а не его правка: снимок
порядка поломки С3 (РП68 п. 3) должен проходить, иначе обязательный порядок «снимок → поломка →
прогон → откат → сверка» становится невыполнимым. Снимок при этом **не создаётся**: команда
отдаётся хуку РП82 на разбор, а не оболочке.

**После установки нужен новый сеанс окна** (`/exit` и запуск заново): Claude Code читает
`settings.json` при старте сессии. Файл хука читается при каждом вызове — для его замены новый
сеанс не нужен.

**Коммитит `.claude/settings.json` и `.claude/hooks/rp82_audit.py` владелец.** Окну эти пути
закрыты и на запись, и на `git add` через Bash-команду с путём, поэтому коммит `.claude/` — за
терминалом владельца. Правку `tests/unit/claude-settings.test.ts` под новые настройки делает окно
отдельным кирпичом **после** установки (сейчас тест сверяет то, что стоит в репозитории, и менять
его заранее означало бы сверять с несуществующим файлом).

## Проверка заготовки (52 случая)

Набор случаев лежит рядом файлом и повторяется кем угодно — ревьюером, владельцем, следующей
сессией:

```
python3 docs/deploy/claude/2026-11-29-rp82_audit-app-cases-v1.0.py
```

Код выхода 0 — все 52 случая как ожидалось; 1 — расхождение, оно печатается словами «НЕ СОШЛОСЬ».
Состав: 16 блокировок записи в настройки и хуки (интерпретаторы `python3 -c`, `node -e`, `perl -pi`,
перенаправление, `cp`, `sed -i`, `install`, `tee`, конвейер, подстановка команды, две команды через
перевод строки, `bash -c`, `rm`, `truncate`), 7 чтений из закрытого перечня (код 0), 6 случаев
запуска самих хуков (3 разрешены, 3 нет), 3 секрета, 4 прочих блокировки РП82, 4 действия, которые
держит `guard.py` (хук в них не вмешивается), 4 разрешённых действия и 8 правок инструментами.

Файл набора, а не разовый прогон в окне, — потому что таблица в PR это **объявленная** величина, а
проверка должна измеряться (Р-1730). Что набор ловит дефект, показано поломкой по порядку С3
(РП68 п. 3): снимок `e6df432c…65c6df` → строка `docs/reference` в `DENY_WRITE_FILES` подменена на
непопадающую → прогон покраснел на случае `MultiEdit docs/reference/situations.md` (ожидалось 2,
стало 0), один случай из 52 → откат → `guard.py verify` подтвердил точность отката → прогон снова
зелёный (**Р-1698**, **Р-1702**).

После установки владельцем проверку заменяет тест репозитория (кирпич ТА1.4): источником станет
установленный `.claude/hooks/rp82_audit.py`, и объявленный путь к заготовке уйдёт.

## Нюанс: `bypassPermissions` из проектного файла не действует

По документации режимов разрешений значение `bypassPermissions` у `permissions.defaultMode`
**не применяется** из `.claude/settings.json` и `.claude/settings.local.json` репозитория — сессия
стартует в обычном режиме. Оно действует только из `~/.claude/settings.json` владельца, из файла,
переданного ключом `--settings`, или из управляемых настроек. Поэтому проектный файл задаёт
документированную форму и весь `deny`, а «без вопросов» даёт одно из двух:

- запуск как сейчас — `claude --dangerously-skip-permissions` (флаг равнозначен
  `--permission-mode bypassPermissions`), либо
- та же строка `"permissions": {"defaultMode": "bypassPermissions"}` в `~/.claude/settings.json`
  владельца — файл вне репозитория, окно его не трогает.

**Ключ `permissions.disableBypassPermissionsMode` не ставится ни в одном из файлов:** он запрещает
вход в режим и сломал бы РП82. Проверка после установки — `/status` (строка `Setting sources`) и
`claude doctor`: он покажет отброшенные записи и причину.

Версии в самом JSON нет: неизвестные ключи в `settings.json` Claude Code может отбросить с
замечанием, поэтому версия заготовки живёт в имени файла и в этой таблице, а не внутри файла.

## Что блокирует хук (`pre`)

1. Правки `.claude/hooks/**`, `.claude/settings.json`, `.claude/settings.local.json`,
   `docs/reference/**`, `.env*`, `*.pem`, `*.key` инструментами Write, Edit, MultiEdit и
   **NotebookEdit**.
2. **Любая** Bash-команда, где встречается `.claude/settings` или `.claude/hooks`, кроме закрытого
   перечня чтения: `cat`, `grep`, `egrep`, `fgrep`, `ls`, `sha256sum`, `shasum`, `git diff`,
   `git show`, `git log`, `git status` — и только если команда состоит **ровно** из такого чтения,
   без `>`, конвейера, подстановки команды и перевода строки.
3. **Исключение к п. 2 — запуск самих хуков**: `python3 [путь]/.claude/hooks/guard.py` и
   `rp82_audit.py` с аргументами, которые сами не ведут в `.claude/`. Путь должен быть файлом
   именно этого репозитория: копия под `tmp/.claude/hooks/guard.py` запуском хука не считается.
4. Печать секретов: `cat`/`grep`/`head`/`base64`/`openssl` по `.env`, `*.pem`, `*.key`,
   `id_ed25519`, `password`, `token`.
5. `yc` без `--profile agentic-deploy` и `yc … delete` в любом виде. Окну приложения облако не
   нужно — блок оставлен от образца: вреда нет, а появившийся вызов будет остановлен.
6. Торговые действия Trader: любой вызов `mcp__t-invest__*`. Оставлено по той же причине.

Push в `main`, принудительный push, push тегов, слияние PR, запись в `docs/reference/**`, `.env*`,
`*.pem`, `*.key`, номера карт и ключи в содержимом, порядок С1–С3 — всё это остаётся за
`guard.py`: **страж — первая линия и не ослабляется**. Совпадающие пути хук РП82 держит вторым
слоем, чтобы блокировка не исчезла, если стража однажды подключат к другому перечню инструментов.
Ни один хук из нынешних не снят: `guard.py`, `log_tool.py`, `session_summary.py` подключены как
были, `scan_secrets.py` как и раньше запускается командой (`python3 .claude/hooks/scan_secrets.py
<каталог>`), а не хуком.

## Что пишет хук (`post`)

Одна строка JSON на действие из прежнего перечня `ask` плюс полномочия РП81 — перечень тот же, что
в Платформе: `git commit/push/revert/checkout/restore/reset/pull/merge/tag`,
`npm install/i/update/ci`, `curl`, `wget`, `gh api`, `gh pr create/merge/ready/edit/comment`,
`gh issue create/edit/comment/close`, `yc`, `ssh`, `scp`, а также правки `CLAUDE.md`, `.claude/**`,
`.github/workflows/**`, `package.json`, `package-lock.json`.

Поля: `t` (время), `task`, `brick`, `tool`, `cmd` или `file`, `head`. Код задачи и кирпича — из
`docs/audit/CURRENT` (одна строка, например `TA1 ТА1.1`); файл ведёт окно при переходе к следующему
кирпичу и при разделении кирпича. У `CURRENT` даты в имени нет намеренно: путь к нему читает хук.

**Порядок при переходе к новой задаче** (решение владельца 29.11.2026, ревью Т9 п. 3 Платформы):
сначала коммит **хвоста журнала прошлой задачи**, и только потом `CURRENT` переключается на новую.
Иначе строка о коммите хвоста попадает под код новой задачи — в Платформе так вышло трижды (Т7, Т8,
Т9). Хук дописывает строку **после** фиксации, поэтому одна строка о самом коммите журнала всегда
остаётся незакоммиченной — её и коммитит первый шаг следующей задачи.

## Чего в заготовке нет (к утверждению владельцем)

1. **`Bash(gh pr merge:*)` остаётся в `deny`.** В Платформе по РП81 слияние делает окно по команде
   чата после «сливай» владельца, и там это правило переехало в `allow`. В приложении CLAUDE.md
   говорит прямо: «слияние PR и теги — только владелец», и то же держит `guard.py`. Молча не
   переносится: правило остаётся запретом до явного решения владельца.
2. **`gh api` не внесён в `allow`.** Р-1322 держит его вне заранее разрешённого: префикс не
   ограничивает метод (`-X DELETE`). Чтение чужих репозиториев (`gh api …/contents/<путь>`, порядок
   CLAUDE.md) под РП82 идёт в режиме `bypassPermissions` и попадает **в журнал** (`post`). Нужна
   строка в `allow` — решение владельца; узкий вид (`Bash(gh api repos/kuzin4u/…/contents/:*)`)
   метод тоже не ограничивает, и это надо называть вслух, а не прятать в префикс.
3. **Правка `tests/unit/claude-settings.test.ts`** — отдельным кирпичом после установки (см. выше).
