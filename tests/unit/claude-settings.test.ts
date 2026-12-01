// .claude/settings.json на скорости 5 (РП82, решение П39): настройки ставит владелец одной командой из заготовки
// docs/deploy/claude/2026-11-29-settings-rp82-app-v1.0.json, окно в `.claude/` не пишет и его не коммитит. Поэтому
// состав настроек здесь руками не объявляется, а измеряется у заготовки (Р-1730): установленный файл сверяется с
// ней побайтно — одной проверкой весь состав (число правил `allow`, `ask`, `deny` и их значения). Нормы РП82 —
// режим по умолчанию, пустой `ask`, запрет записи в `.claude/`, порядок хуков — проверяются на установленном файле
// отдельно, чтобы покраснеть и в том случае, когда подменили саму заготовку.
// Прежний порядок «чтение без подтверждения, запись с вопросом» (передача #6, Р-1249, Р-1321) снят скоростью 5:
// проверки «allow — ровно список только для чтения» и «ask: Bash(git …)» убраны вместе с нормой, а не оставлены
// текстом. Запрет Р-1322 на заранее разрешённые пишущие и неограниченные по методу команды остаётся.
// Пути переопределяются SETTINGS_PATH и BLANK_SETTINGS_PATH (поломки).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

type Hook = { matcher?: string; hooks: { type: string; command: string }[] };
type Settings = {
  permissions: { defaultMode?: string; disableAutoMode?: string; allow: string[]; ask: string[]; deny: string[] };
  hooks: Record<string, Hook[]>;
};

const PATH = process.env.SETTINGS_PATH ?? join(process.cwd(), ".claude/settings.json");
// Источник состава: заготовка, которую ставил владелец (кирпич ТА1.3ж, коммит d9525f7).
const BLANK = process.env.BLANK_SETTINGS_PATH
  ?? join(process.cwd(), "docs/deploy/claude/2026-11-29-settings-rp82-app-v1.0.json");

const raw = readFileSync(PATH, "utf8");
const settings = JSON.parse(raw) as Settings;
const { allow, ask, deny } = settings.permissions;

// Не разрешать заранее (передача #6, п. 2; Р-1322): gh api — префикс не ограничивает метод (-X DELETE); sed — команда w
// пишет файл; awk — print > файл и system(); find — -delete и -exec; base64 — -o; python3 и node — интерпретаторы;
// echo и printf — запись через >; git -C — обход префиксного правила (нюанс (д)).
const NOT_ALLOWED = /^Bash\((gh api|sed|awk|find|base64|python3?|node|echo|printf|git -C)\b/;

/** Имена команд хуков списка `key` в порядке объявления, у записи с указанным matcher. */
function hookCommands(key: string, matcher: string): string[] {
  const entry = (settings.hooks[key] ?? []).find((h) => (h.matcher ?? "") === matcher);
  return (entry?.hooks ?? []).map((x) => x.command);
}

describe(".claude/settings.json: скорость 5 РП82 (П39)", () => {
  it("установленный файл побайтно равен заготовке v1.0 — состав измерением, не объявлением (Р-1730)", () => {
    expect(raw).toBe(readFileSync(BLANK, "utf8"));
  });

  it("режим по умолчанию — bypassPermissions, автоматический режим отключён", () => {
    expect(settings.permissions.defaultMode).toBe("bypassPermissions");
    expect(settings.permissions.disableAutoMode).toBe("disable");
  });

  it("`ask` пуст: на скорости 5 вопроса о записи нет, цену скорости платит журнал РП82", () => {
    expect(ask).toEqual([]);
  });

  it("каталог `.claude/` закрыт на запись — настройки и хуки правит только владелец (РП82)", () => {
    expect(deny).toEqual(
      expect.arrayContaining([
        "Edit(./.claude/hooks/**)",
        "Write(./.claude/hooks/**)",
        "Edit(./.claude/settings.json)",
        "Write(./.claude/settings.json)",
        "Edit(./.claude/settings.local.json)",
        "Write(./.claude/settings.local.json)",
      ]),
    );
  });

  it("прежние запреты на месте: слияние PR, reset --hard, .env, ключи, docs/reference", () => {
    expect(deny).toEqual(
      expect.arrayContaining([
        "Bash(gh pr merge:*)",
        "Bash(git reset --hard:*)",
        "Read(./.env)",
        "Read(./**/*.key)",
        "Edit(./docs/reference/**)",
        "Write(./docs/reference/**)",
      ]),
    );
  });

  it("пишущие или неограниченные по методу команды не разрешены заранее (Р-1322)", () => {
    expect(allow.filter((r) => NOT_ALLOWED.test(r))).toEqual([]);
  });

  it("слияние PR заранее не разрешено: правило только в deny (CLAUDE.md — слияние и теги только владелец)", () => {
    expect(allow.filter((r) => r.startsWith("Bash(gh pr merge"))).toEqual([]);
  });

  it("PreToolUse: страж guard.py первым, журнал РП82 вторым — для Bash, Write, Edit, MultiEdit, Read", () => {
    const matcher = "Write|Edit|MultiEdit|Bash|Read";
    expect(matcher.split("|").sort()).toEqual(["Bash", "Edit", "MultiEdit", "Read", "Write"]);
    const commands = hookCommands("PreToolUse", matcher);
    expect(commands).toHaveLength(2);
    expect(commands[0]).toContain(".claude/hooks/guard.py");
    expect(commands[1]).toContain(".claude/hooks/rp82_audit.py pre");
  });

  it("PostToolUse: log_tool.py и журнал РП82 post — для Bash, Write, Edit, MultiEdit", () => {
    const commands = hookCommands("PostToolUse", "Write|Edit|MultiEdit|Bash");
    expect(commands).toHaveLength(2);
    expect(commands[0]).toContain(".claude/hooks/log_tool.py");
    expect(commands[1]).toContain(".claude/hooks/rp82_audit.py post");
  });

  it("Stop: session_summary.py на месте", () => {
    expect(hookCommands("Stop", "").some((c) => c.includes(".claude/hooks/session_summary.py"))).toBe(true);
  });
});
