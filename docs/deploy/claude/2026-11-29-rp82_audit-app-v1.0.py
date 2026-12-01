#!/usr/bin/env python3
"""РП82 «Пятая скорость» для приложения агента покупателя: блокировки без вопроса и журнал действий.
Версия v1.0 от 29.11.2026 (заготовка, задача ТА1).

Образец — Платформа, `agentic-ps-platform`, `docs/deploy/claude/2026-11-29-rp82_audit-v1.2.py` (РП82 от 28.11.2026,
РП81 от 27.11.2026). Здесь то же устройство; отличия приложения названы ниже.

Заготовка лежит в `docs/deploy/claude/` с датой в начале имени и версией в конце; ставится под системным именем
`.claude/hooks/rp82_audit.py` — по этому имени хук находит Claude Code. Окно в `.claude/` не пишет: это блокировка
самого РП82 и правило CLAUDE.md, ставит файлы владелец одной командой (см. README рядом).

Один файл, две роли — различаются первым аргументом:

  rp82_audit.py pre    PreToolUse: блокирует (код 2) то, что РП82 назвал блокировкой, а не вопросом:
                       запись в `.claude/hooks/**`, `.claude/settings.json`, `.claude/settings.local.json`,
                       `docs/reference/**`, `.env*`, `*.pem`, `*.key` — инструментами Write, Edit, MultiEdit,
                       NotebookEdit; любую Bash-команду, где встречается `.claude/settings` или `.claude/hooks`,
                       кроме закрытого перечня чтения и запуска самих хуков; печать секретов и токенов;
                       массовую постановку в индекс (`git add -A`, `-u`, `.`) и `git commit -a`;
                       `yc` без явного профиля и `yc … delete`; торговые действия Trader.
  rp82_audit.py post   PostToolUse: пишет одну строку JSON на каждое действие из прежнего перечня `ask`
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
     делает владелец» держалось бы только памятью окна. В образце Платформы этого блока нет.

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
SECRET_READ = re.compile(
    r"\b(cat|less|more|head|tail|bat|grep|egrep|rg|strings|xxd|od|base64|openssl\s+(rsa|pkey|ec))\b"
    r"[^|;&]*?(\.env\b|\.env\.|\.pem\b|\.key\b|id_ed25519\b|id_rsa\b|secret|password|passwd|token)",
    re.IGNORECASE,
)
YC_DELETE = re.compile(r"\byc\b[^|;&]*?\bdelete\b")

# Массовая постановка в индекс и коммит «всего изменённого» (находка самопроверки ТА1.3а): запись в `.claude/**`
# заблокирована, но `git add -A` и `git commit -a` закоммитили бы **чужие** изменения этих путей — установку,
# сделанную владельцем, — под авторством окна, и обошли бы правило «коммит `.claude/` делает владелец».
# Правило CLAUDE.md («файлы явно, без `git add -A`, если не оговорено») здесь исполняется хуком, а не памятью.
# Явный путь (`git add docs/core/STATUS.md`) не затронут; путь в `.claude/` ловит CLAUDE_OWN выше.
GIT_ADD_MASS = re.compile(r"\bgit\s+add\b[^|;&\n]*?(?:(?<=\s)(?:-A|--all|-u|--update|\.|:/))(?=\s|$)")
GIT_COMMIT_ALL = re.compile(r"\bgit\s+commit\b[^|;&\n]*?(?:(?<=\s)(?:-a|--all|-[a-zA-Z]*a[a-zA-Z]*))(?=\s|$)")

# Путь к настройкам и хукам Claude Code в любой Bash-команде (ревью чата Платформы 16:12, находка 2): блокируется
# всё, кроме закрытого перечня чтения. Шаблоны `cp`/`mv`/`install`/`tee`/`sed -i` обходятся интерпретатором
# (`python3 -c`, `node -e`, `perl -pi`) и перенаправлением `>`, а с записью в настройки снимаются все блокировки РП82.
CLAUDE_OWN = re.compile(r"\.claude/(settings|hooks)")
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
    if GIT_ADD_MASS.search(cmd):
        deny("`git add` со `-A`, `--all`, `-u` или `.` заблокирован: он поставил бы в индекс и `.claude/**`, "
             "которые ставит и коммитит владелец. Перечисляй файлы явно (правило CLAUDE.md «файлы явно, "
             "без `git add -A`, если не оговорено»).")
    if GIT_COMMIT_ALL.search(cmd):
        deny("`git commit -a` заблокирован: он коммитит всё изменённое, включая `.claude/**` после установки "
             "владельцем. Сначала `git add <файлы>` явно, потом `git commit -F <файл сообщения>`.")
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
        deny("`.claude/settings*.json` и `.claude/hooks/**` правит только владелец (РП82). "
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
