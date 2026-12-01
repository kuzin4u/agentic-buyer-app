#!/usr/bin/env python3
"""РП82 «Пятая скорость» для приложения агента покупателя: блокировки без вопроса и журнал действий.
Версия v1.1 от 30.11.2026 (заготовка, задача ТА1, кирпичи ТА1.3б–ТА1.3г).

Изменения v1.1 против v1.0 — по ревью чата 30.11.2026, 12:10, раздел 4, и по измерению против источника.
Все три правила **перенесены из заготовки Платформы** `docs/deploy/claude/2026-11-30-rp82_audit-v1.4.py`
(ветка `task/PS-35-sandbox-path`): форма выводится из источника, а не изобретается заново (Р-1723). Своей
копии правил приложение не держит — расходиться им негде.

  1. **Каталог `.claude` защищён целиком.** `CLAUDE_OWN` был `\\.claude/(settings|hooks)` — шаблон ловил только
     путь с подкаталогом, и команда, где `.claude` стоит **каталогом**, проходила оба слоя (измерено на ветке:
     `mv .claude /tmp/c`, `cp -r /tmp/c .claude`, `rm -rf .claude`, `cd .claude && echo x > settings.json`,
     `git checkout HEAD~1 -- .claude`, `git restore --source=HEAD~1 .claude`, `git rm -r --cached .claude` —
     код 0 и у хука, и у `guard.py`). Стало `\\.claude\\b`. Заготовки в `docs/deploy/claude/` под правило не
     попадают: точки перед `claude` там нет.
  2. **Массовая постановка — по разбору команды, а не по шаблону.** `GIT_ADD_MASS` начинался с `git\\s+add`, и
     его обходили глобальные ключи `git` и синоним `stage`: `git -C . add -A`, `git stage -A`, `git add .claude`,
     `git add docs/core/STATUS.md .claude` — код 0. Вместо двух регулярных выражений — разбор слов сегмента
     (`git_subcommand`, `mass_stage`): ключи `git` до подкоманды пропускаются, `add` и `stage` равноправны.
  3. **Массовый откат рабочего дерева** (пробела в v1.0 не видело и ревью Платформы): `git checkout -- .`,
     `git checkout .`, `git restore .` / `:/`, `git stash` без явного пути, `git clean -f…` снимают **все**
     правки дерева, включая чужие правки `.claude/` и несохранённую работу окна. Явный путь, переключение
     ветки и `git stash list|show|pop|apply|drop` остаются разрешёнными (`restore_all`).
  4. **Запуск файла интерпретатором — в журнал** (правило 4 ревью; у Платформы этого нет ни в v1.3, ни в v1.4).
     `python3 /tmp/x.py` и подобное **не блокируется и закрыть разбором нельзя**: пути `.claude` в команде нет,
     а содержимое скрипта хук не читает. Остаточный риск назван и сделан видимым — строка в журнале (`LOG_BASH`).
  5. **Правило секретов сужено со слова до имени файла** (находка не из ревью, измерением против источника —
     кирпич ТА1.3б; у Платформы тот же класс закрыт в v1.4, изменение 1). v1.0 отклоняла любое чтение, рядом с
     которым стояло слово `token`, `secret` или `password`: `grep -rn "putToken" src/` и
     `grep -n instrument_token src/order/journal.ts` давали код 2. `instrument_token` — слово **инварианта 1**
     CLAUDE.md, и правило мешало законному чтению кода, а не опасному действию. Теперь блокируется чтение, у
     которого в аргументах стоит **файл секрета** (`SECRET_FILE`): `.env`, `.env.*`, `*.pem`, `*.key`, `*.p12`,
     `*.pfx`, ключи ssh, `credentials.json`, `*secret*|*token*` с расширением данных.

Ниже — описание v1.0 без изменений.

Образец — Платформа, `agentic-ps-platform`, `docs/deploy/claude/2026-11-29-rp82_audit-v1.2.py` (РП82 от 28.11.2026,
РП81 от 27.11.2026). Здесь то же устройство; отличия приложения названы ниже.

Заготовка лежит в `docs/deploy/claude/` с датой в начале имени и версией в конце; ставится под системным именем
`.claude/hooks/rp82_audit.py` — по этому имени хук находит Claude Code. Окно в `.claude/` не пишет: это блокировка
самого РП82 и правило CLAUDE.md, ставит файлы владелец одной командой (см. README рядом).

Один файл, две роли — различаются первым аргументом:

  rp82_audit.py pre    PreToolUse: блокирует (код 2) то, что РП82 назвал блокировкой, а не вопросом:
                       запись в `.claude/hooks/**`, `.claude/settings.json`, `.claude/settings.local.json`,
                       `docs/reference/**`, `.env*`, `*.pem`, `*.key` — инструментами Write, Edit, MultiEdit,
                       NotebookEdit; любую Bash-команду, где встречается каталог `.claude`, кроме закрытого
                       перечня чтения и запуска самих хуков; печать секретов и токенов; массовую постановку
                       в индекс (`git add -A`, `-u`, `.`, `git stage -A`, `git -C . add -A`) и `git commit -a`;
                       массовый откат рабочего дерева (`git checkout -- .`, `git restore .`, `git stash`,
                       `git clean -fd`); `yc` без явного профиля и `yc … delete`; торговые действия Trader.
  rp82_audit.py post   PostToolUse: пишет одну строку JSON на каждое действие из прежнего перечня `ask`
                       и на запуск файла интерпретатором (v1.1, правило 4)
                       в `docs/audit/<дата>-<задача>.jsonl`.

Ставится рядом с `guard.py` и **после** него. Страж — первая линия и не ослабляется: push в `main`, принудительный
push, push тегов, слияние PR, запись в `docs/reference/**`, `.env*`, `*.pem`, `*.key`, номера карт и ключи в
содержимом, порядок С1–С3 (полный прогон, дописывание на месте, снимок поломки) — всё это остаётся за `guard.py`.
Этот хук только добавляет блокировки РП82 и журнал; совпадающие пути (`docs/reference/**`, секреты) он держит
вторым слоем — чтобы блокировка не исчезла, если страж однажды подключат к другому перечню инструментов.

Чем отличается от образца Платформы:
  1. Пути приложения: в перечень записи добавлены `docs/reference/**` (в репозитории приложения это копии внешних
     документов, только чтение — правило CLAUDE.md и `deny` настроек), `.env*`, `*.pem`, `*.key`.
  2. Блок `yc` и `mcp__t-invest__*` оставлен без изменений: окно приложения облаком и торговлей не пользуется,
     вреда от блокировки нет, а при появлении таких вызовов они будут остановлены.
  3. Перечень журнала (`LOG_BASH`, `LOG_FILES`) — тот же, что в Платформе: одни и те же действия в двух окнах
     попадают в журнал одинаково.
  4. `NotebookEdit` проверяется наравне с Write, Edit и MultiEdit (в настройках у него свой `matcher`).
  5. Блок массовой постановки в индекс и `git commit -a` (находка самопроверки ТА1.3а): без него запись в
     `.claude/**` заблокирована, а **коммит** чужих изменений этих путей — нет, и правило «коммит `.claude/`
     делает владелец» держалось бы только памятью окна. В образце Платформы v1.2 этого блока не было;
     по нашей находке он появился у Платформы в v1.3 (её шапка называет источником ТА1.3а), и с v1.1
     приложение берёт его форму оттуда — отличия по этому пункту больше нет.

Код задачи и кирпич берутся из `docs/audit/CURRENT` — одна строка вида `TA1 ТА1.1` (код задачи, пробел, код
кирпича). Нет файла — задача выводится из имени ветки, кирпич пустой.
"""
import datetime
import json
import os
import re
import subprocess
import sys

ROOT = os.environ.get("CLAUDE_PROJECT_DIR", os.getcwd())
AUDIT_DIR = os.path.join(ROOT, "docs", "audit")

# --- что попадает в журнал: прежний перечень `ask` плюс полномочия РП81 (перечень Платформы, отличий нет) ---
LOG_BASH = [
    # Запуск файла интерпретатором (v1.1, правило 4 — ревью чата 30.11, 12:10, «остаточный риск»): путь `.claude`
    # в такой команде не виден, и блокировкой этот случай не закрыть — хук не читает содержимое скрипта. Поэтому
    # он делается **видимым**: строка в журнал. `python3 -c` под правило не попадает (это не файл), запуск самих
    # хуков попадает — он и так разрешён отдельным правилом, а в журнале его место законно. У Платформы этого
    # правила нет ни в v1.3, ни в v1.4 (измерено ролью `post`) — основание передачи, кирпич ТА1.3е.
    r"(^|[|;&(]\s*)(python3?|node|bash|sh|zsh|perl|ruby|osascript)\s+[^\s|;&<>]*\.(py|js|mjs|cjs|ts|sh|bash|zsh|pl|rb|scpt)\b",
    r"\bgit\s+commit\b", r"\bgit\s+push\b", r"\bgit\s+revert\b",
    r"\bgit\s+checkout\b", r"\bgit\s+restore\b", r"\bgit\s+reset\b",
    r"\bgit\s+pull\b", r"\bgit\s+merge\b", r"\bgit\s+tag\b",
    r"\bnpm\s+(install|i|update|ci)\b",
    r"\bcurl\b", r"\bwget\b",
    r"\bgh\s+api\b", r"\bgh\s+pr\s+(create|merge|ready|edit|comment)\b",
    r"\bgh\s+issue\s+(create|edit|comment|close)\b",
    r"\byc\b", r"\bssh\b", r"\bscp\b",
]
LOG_FILES = [
    r"^CLAUDE\.md$", r"^\.claude/", r"^\.github/workflows/",
    r"^package(-lock)?\.json$",
]

# --- блокировки РП82 (не вопрос, а отказ): путь записи → причина ---
DENY_WRITE_FILES = [
    (r"^\.claude/hooks/",
     "хуки Claude Code правит только владелец (РП82): положи заготовку в `docs/deploy/claude/` "
     "и дай команду для терминала."),
    (r"^\.claude/settings\.json$",
     "настройки Claude Code правит только владелец (РП82): положи заготовку в `docs/deploy/claude/` "
     "и дай команду для терминала."),
    (r"^\.claude/settings\.local\.json$",
     "настройки Claude Code правит только владелец (РП82): положи заготовку в `docs/deploy/claude/` "
     "и дай команду для терминала."),
    (r"^docs/reference/",
     "`docs/reference/**` — только чтение (правило CLAUDE.md и `deny` настроек): это копии внешних документов, "
     "правит их владелец выпуском новой версии."),
    (r"(^|/)\.env(\.|$)",
     "`.env*` не читается и не пишется (секреты — вне репозитория); то же держит `guard.py`."),
    (r"\.(pem|key)$",
     "ключи (`*.pem`, `*.key`) в репозиторий не пишутся; ключи тестов создаются в прогоне во временный каталог."),
]
# Правило секретов — по **имени файла**, не по слову (v1.1, правило 5; форма из заготовки Платформы v1.4,
# изменение 1 — её находка Т14.2). Прежнее правило v1.0 отклоняло любое чтение, где рядом стояло слово `token`,
# `secret` или `password`, и мешало законному чтению кода, а не опасному действию. Для приложения это не мелочь:
# `instrument_token` — слово **инварианта 1** CLAUDE.md, оно стоит в коде, тестах и журнале постоянно, и на
# скорости 5 правило останавливало бы обычную работу каждый день. Измерено на заготовке v1.0 (кирпич ТА1.3б):
# `grep -rn "putToken" src/` и `grep -n instrument_token src/order/journal.ts` давали код 2, у Платформы v1.4 — 0.
# Опасное действие ловится и суженым правилом: блокируется чтение, у которого в аргументах стоит файл секрета.
SECRET_FILE = (
    r"(?:[^\s|;&<>]*/)?"                      # необязательный путь
    r"(?:"
    r"\.env(?:\.[^\s|;&<>]*)?"                # .env, .env.local
    r"|[^\s|;&<>]*\.(?:pem|key|p12|pfx|jks|keystore)"
    r"|id_(?:ed25519|rsa|ecdsa|dsa)(?:\.[^\s|;&<>]*)?"
    r"|credentials\.json"
    r"|[^\s|;&<>/]*(?:secret|password|passwd)[^\s|;&<>/]*\.(?:json|ya?ml|txt|conf|ini|env)"
    r"|[^\s|;&<>/]*token[^\s|;&<>/]*\.(?:json|ya?ml|txt|conf|ini|env)"
    r")"
)
SECRET_READ = re.compile(
    r"\b(cat|less|more|head|tail|bat|grep|egrep|rg|strings|xxd|od|base64|openssl\s+(rsa|pkey|ec))\b"
    r"[^|;&]*?(?<![\w./-])" + SECRET_FILE + r"(?![\w-])",
    re.IGNORECASE,
)
YC_DELETE = re.compile(r"\byc\b[^|;&]*?\bdelete\b")

# Массовая постановка в индекс и коммит «всего изменённого» (находка самопроверки ТА1.3а): запись в `.claude/**`
# заблокирована, но `git add -A` и `git commit -a` закоммитили бы **чужие** изменения этих путей — установку,
# сделанную владельцем, — под авторством окна, и обошли бы правило «коммит `.claude/` делает владелец».
# Правило CLAUDE.md («файлы явно, без `git add -A`, если не оговорено») здесь исполняется хуком, а не памятью.
# Явный путь (`git add docs/core/STATUS.md`) не затронут; путь в `.claude/` ловит CLAUDE_OWN выше.
#
# v1.1 (правило 2): два регулярных выражения заменены разбором слов — их обходили глобальные ключи `git`
# (`git -C . add -A`) и синоним `stage` (`git stage -A`). Разбор перенесён из заготовки Платформы v1.4.
# Ключи `git`, у которых своё значение отдельным словом: их пропускаем при поиске подкоманды (`git -C . add -A`).
GIT_GLOBAL_WITH_VALUE = ("-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--super-prefix")
# Аргументы, означающие «всё дерево» у `git add` / `git stage`.
STAGE_ALL_WORDS = (".", "..", "*", ":/", "-A", "--all", "-u", "--update", "--no-ignore-removal", "--ignore-removal")
# Массовый откат рабочего дерева (v1.1, правило 3): `git checkout -- .`, `git checkout .`, `git restore .` / `:/`,
# `git stash` без явного пути, `git clean -f…` снимают **все** правки дерева, в том числе чужие правки `.claude/`
# и несохранённую работу окна. Явные пути и переключение ветки остаются разрешёнными.
RESTORE_ALL_WORDS = (".", "..", "*", ":/", "--", "-a", "--all")

# Путь к каталогу Claude Code в любой Bash-команде (ревью чата Платформы 16:12, находка 2): блокируется
# всё, кроме закрытого перечня чтения. Шаблоны `cp`/`mv`/`install`/`tee`/`sed -i` обходятся интерпретатором
# (`python3 -c`, `node -e`, `perl -pi`) и перенаправлением `>`, а с записью в настройки снимаются все блокировки РП82.
# v1.1 (правило 1): `\.claude\b` вместо `\.claude/(settings|hooks)` — каталог целиком, включая сам путь `.claude`
# без файла (`git add .claude`, `mv .claude /tmp/c`, `git checkout HEAD~1 -- .claude`). Заготовки в
# `docs/deploy/claude/` под правило не попадают: точки перед `claude` там нет.
CLAUDE_OWN = re.compile(r"\.claude\b")
# Чтение: команда целиком — одно из этих чтений и ничего больше (ни конвейера с записью, ни `>`): иначе блок.
CLAUDE_READ_OK = re.compile(
    r"^\s*(cat|grep|egrep|fgrep|ls|sha256sum|shasum|git\s+diff|git\s+show|git\s+log|git\s+status)\b"
    r"(\s+--?[A-Za-z0-9=-]+|\s+[^|;&<>`$()\n\r]+)*\s*$"
)
# Запуск самих хуков: `python3 [путь]/.claude/hooks/{guard,rp82_audit}.py <аргументы>` — обязательный порядок
# поломки С3 по РП68 п. 3 (`snap` и `verify`, см. шапку `guard.py`) и самопроверка хука РП82. Код хуков правит
# владелец, а их **выполнение** — обычная проверка. Аргументы не ведут в `.claude/` (иначе снимок и сверка
# подменяли бы настройки), команда — ровно запуск, без `>`, конвейера, подстановки и второй команды.
CLAUDE_RUN_OK = re.compile(
    # Путь к хуку: как в настройках (`"$CLAUDE_PROJECT_DIR"/.claude/hooks/…`) или обычный, без прочих подстановок.
    r"^\s*python3?\s+((?:\"\$CLAUDE_PROJECT_DIR\"|\$CLAUDE_PROJECT_DIR|\"?[^\s\"|;&<>`$()\n\r]*)"
    r"/?\.claude/hooks/(guard|rp82_audit)\.py\"?)"
    r"(\s+(snap|verify|pre|post))?(\s+[^|;&<>`$()\n\r]+)?\s*$"
)


def git_subcommand(words):
    """(подкоманда, остальные слова) для сегмента со словом `git`; ключи `git` до подкоманды пропускаются."""
    i = words.index("git") + 1
    while i < len(words):
        w = words[i]
        if w in GIT_GLOBAL_WITH_VALUE:
            i += 2
            continue
        if w.startswith("-"):
            i += 1
            continue
        return w, words[i + 1:]
    return "", []


def short_cluster(arg, letter):
    """Короткий ключ (`-am`), в котором есть буква: `--amend` и значения сюда не попадают."""
    return arg.startswith("-") and not arg.startswith("--") and letter in arg[1:]


def mass_stage(cmd):
    """Первое найденное место массовой постановки в индекс или пустая строка."""
    for seg in re.split(r"[|;&]+", cmd):
        words = seg.split()
        if "git" not in words:
            continue
        sub, args = git_subcommand(words)
        if sub in ("add", "stage"):
            for a in args:
                if a in STAGE_ALL_WORDS or short_cluster(a, "A") or short_cluster(a, "u"):
                    return "git %s %s" % (sub, a)
        elif sub == "commit":
            for a in args:
                if a == "--all" or short_cluster(a, "a"):
                    return "git commit %s" % a
    return ""


def restore_all(cmd):
    """Первое найденное место массового отката рабочего дерева или пустая строка."""
    for seg in re.split(r"[|;&]+", cmd):
        words = seg.split()
        if "git" not in words:
            continue
        sub, args = git_subcommand(words)
        if sub == "clean":
            # `git clean` без аргументов ничего не удаляет, но с любым из -f/-d/-x — удаляет файлы дерева.
            # Отличие от заготовки Платформы v1.4 (найдено набором случаев ТА1.3б, измерением): там блокируется
            # **любой** `git clean -f…`, в том числе с явным путём (`git clean -fd src/` — код 2). Это расходится
            # и с шапкой самого v1.4 («явный путь… остаётся разрешённым»), и с требованием ревью чата 30.11, 12:10,
            # п. 3 («с явным путём не в `.claude/` — проходят»); у `stash`, `checkout` и `restore` разбор путей там
            # есть, у `clean` его нет. Здесь разбор такой же, как у `stash`: опасен `clean` **без** явного пути.
            # Основание передачи в Платформу (кирпич ТА1.3е). Путь в `.claude` ловит правило каталога выше.
            keys = [a for a in args
                    if (a.startswith("-") and not a.startswith("--") and any(c in a[1:] for c in "fdx"))
                    or a in ("--force", "--d", "-X")]
            if keys:
                paths = [a for a in args if not a.startswith("-")]
                if not paths or any(p in RESTORE_ALL_WORDS for p in paths):
                    return "git clean %s" % (" ".join(args) or "(без пути)")
        elif sub == "stash":
            # `git stash list|show|drop|pop|apply` — чтение и работа с уже сохранённым; опасен сам `git stash [push]`
            # без явного пути: он уносит всё дерево в стопку.
            action = next((a for a in args if not a.startswith("-")), "push")
            # `git stash save <сообщение>` путей не принимает вовсе — это всегда всё дерево.
            if action == "save":
                return "git stash save"
            if action in ("push", "--", "."):
                paths = []
                skip = False
                for a in args:
                    if skip:  # значение ключа (`-m <сообщение>`) — не путь
                        skip = False
                        continue
                    if a in ("-m", "--message"):
                        skip = True
                        continue
                    if a.startswith("-") or a == "push":
                        continue
                    paths.append(a)
                if not paths or any(p in RESTORE_ALL_WORDS for p in paths):
                    return "git stash %s" % (" ".join(args) or "(без пути)")
        elif sub in ("checkout", "restore"):
            for a in args:
                if a in RESTORE_ALL_WORDS and a != "--":
                    return "git %s %s" % (sub, a)
            # `git checkout -- .` и `git restore -- :/`: путь стоит после `--`.
            if "--" in args:
                after = args[args.index("--") + 1:]
                if not after or any(p in RESTORE_ALL_WORDS for p in after):
                    return "git %s -- %s" % (sub, " ".join(after) or "(без пути)")
    return ""


def rel(path):
    try:
        return os.path.relpath(os.path.abspath(path), ROOT)
    except Exception:
        return path or ""


def current():
    """(код задачи, код кирпича) из docs/audit/CURRENT или из имени ветки."""
    try:
        with open(os.path.join(AUDIT_DIR, "CURRENT"), encoding="utf-8") as f:
            parts = f.read().split()
        if parts:
            return parts[0], (parts[1] if len(parts) > 1 else "")
    except Exception:
        pass
    try:
        out = subprocess.run(["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd=ROOT,
                             capture_output=True, text=True, timeout=5).stdout.strip()
        return (out.split("/")[-1] or "unknown"), ""
    except Exception:
        return "unknown", ""


def deny(message):
    sys.stderr.write("РП82: " + message + "\n")
    sys.exit(2)


def check_pre(tool, ti):
    if tool.startswith("mcp__t-invest__") or tool.startswith("mcp__trader"):
        deny("торговые действия Trader в окне приложения заблокированы (РП82).")
    if tool in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
        target = rel(ti.get("file_path", ""))
        for pat, why in DENY_WRITE_FILES:
            if re.search(pat, target):
                deny("`%s`: %s" % (target, why))
        return
    if tool != "Bash":
        return
    cmd = ti.get("command", "") or ""
    if re.search(r"(^|[|;&(]\s*)yc\b", cmd):
        if YC_DELETE.search(cmd):
            deny("удаления ресурсов облака — только по команде владельца из чата.")
        if "--profile agentic-deploy" not in cmd:
            deny("`yc` — только с явным `--profile agentic-deploy`; профиль `default` принадлежит владельцу. "
                 "Окну приложения облако не нужно.")
    if SECRET_READ.search(cmd):
        deny("печать секретов (`.env`, `*.pem`, `*.key`, пароли, токены) заблокирована.")
    # Массовая постановка в индекс: берёт и чужие правки `.claude/`, сделанные владельцем, и случайные файлы.
    # Проверяется до правила каталога: у `git add -A` пути `.claude` в команде нет вовсе, и правило каталога
    # его не видит.
    mass = mass_stage(cmd)
    if mass:
        deny("массовая постановка в индекс (`%s`) заблокирована: берёт все изменения дерева, в том числе "
             "правки `.claude/` владельца. Перечисляй файлы явно — `git add <путь> <путь>` (правило CLAUDE.md "
             "«файлы явно, без `git add -A`, если не оговорено»)." % mass)
    # Массовый откат рабочего дерева (v1.1): снимает все правки, включая чужие и несохранённую работу окна.
    undo = restore_all(cmd)
    if undo:
        deny("массовый откат рабочего дерева (`%s`) заблокирован: снимает все правки, в том числе правки "
             "`.claude/` владельца и несохранённую работу. Откатывай явным путём — `git restore <путь>`; "
             "снимок поломки закрывает только `guard.py verify`." % undo)
    # Настройки и хуки Claude Code: блокируется любая команда, где встречается путь, кроме закрытого перечня чтения.
    # Перечень проверяется по команде целиком, поэтому `cat … > …`, конвейер, подстановка команды и интерпретатор
    # (`python3 -c`, `node -e`, `perl -pi`) под него не попадают — это и есть блок.
    run = CLAUDE_RUN_OK.match(cmd)
    if run:
        # Путь хука — ровно файл этого репозитория (ревью Z4 Платформы, замечание 13): копия под
        # `tmp/.claude/hooks/guard.py` не считается запуском хука, иначе перечень исключений открывал бы путь мимо
        # блокировки. `$CLAUDE_PROJECT_DIR` — корень проекта (так хук записан в настройках); в проверке переменной
        # может не быть.
        raw_path = run.group(1).replace('"', "").replace("$CLAUDE_PROJECT_DIR", ROOT)
        target = os.path.realpath(os.path.expandvars(raw_path))
        allowed = [os.path.realpath(os.path.join(ROOT, ".claude", "hooks", f"{n}.py")) for n in ("guard", "rp82_audit")]
        if target not in allowed:
            deny("запуск разрешён только для хуков этого репозитория (`.claude/hooks/guard.py`, `rp82_audit.py`).")
        # Аргументы не ведут в `.claude/`: `guard.py snap .claude/settings.json` — снимок настроек.
        if CLAUDE_OWN.search(cmd[run.end(1):]):
            deny("аргумент запуска хука ведёт в `.claude/` — снимок и сверка настроек окну недоступны (РП82).")
    if CLAUDE_OWN.search(cmd) and not CLAUDE_READ_OK.match(cmd) and not run:
        deny("каталог `.claude/` (настройки, хуки, всё остальное) правит только владелец (РП82). "
             "Читать можно `cat`, `grep`, `ls`, `sha256sum`, `shasum`, `git diff|show|log|status` — "
             "без `>`, конвейера и интерпретатора. Заготовку положи в `docs/deploy/claude/` "
             "и дай владельцу одну команду.")


def write_post(tool, ti):
    task, brick = current()
    rec = {"t": datetime.datetime.now().isoformat(timespec="seconds"),
           "task": task, "brick": brick, "tool": tool}
    if tool in ("Write", "Edit", "MultiEdit"):
        target = rel(ti.get("file_path", ""))
        if not any(re.search(p, target) for p in LOG_FILES):
            return
        rec["file"] = target
    elif tool == "Bash":
        cmd = ti.get("command", "") or ""
        if not any(re.search(p, cmd) for p in LOG_BASH):
            return
        rec["cmd"] = cmd[:300]
    else:
        return
    try:
        rec["head"] = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT,
                                     capture_output=True, text=True, timeout=5).stdout.strip()
    except Exception:
        pass
    os.makedirs(AUDIT_DIR, exist_ok=True)
    name = "%s-%s.jsonl" % (datetime.date.today().isoformat(), task)
    with open(os.path.join(AUDIT_DIR, name), "a", encoding="utf-8") as f:
        f.write(json.dumps(rec, ensure_ascii=False) + "\n")


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "post"
    try:
        d = json.load(sys.stdin)
    except Exception:
        return
    tool = d.get("tool_name", "") or ""
    ti = d.get("tool_input", {}) or {}
    if mode == "pre":
        check_pre(tool, ti)
    else:
        try:
            write_post(tool, ti)
        except Exception:
            pass


if __name__ == "__main__":
    main()
