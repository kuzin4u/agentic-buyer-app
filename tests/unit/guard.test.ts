// Хук PreToolUse .claude/hooks/guard.py — копия стража Платформы (П3, К4.1; передача #6; образец —
// kuzin4u/agentic-ps-platform tests/unit/guard.test.ts @ 80f5389, свои 21 случай К2.1 — в первом блоке).
// Push только в ветки task/*. Текст внутри heredoc — данные, а не команда: описание PR или комментарий с
// «git push origin main» не блокируется. Тело heredoc с незакавыченным ограничителем, где есть подстановка команды $(…)
// или `…`, исполняется оболочкой — его хук проверяет как команду.
// С1: полный прогон — только при нагрузке < 10 и без чужого vitest; нагрузку и pgrep тест подменяет переменными
// GUARD_TEST_LOADAVG и GUARD_TEST_VITEST. GUARD_PATH — путь к проверяемой копии стража (поломки).
// С2: >>, tee -a, sed -i, perl -i по файлам репозитория и памяти Claude Code — блок; память — под HOME теста.
// С3: snap / verify и порядок поломок — во временном каталоге проекта (CLAUDE_PROJECT_DIR теста).
// п. 8: git с глобальными опциями перед подкомандой из ask — блок; набор подкоманд совпадает с ask settings.json.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// Строку, похожую на номер карты, собирает генератор **во время прогона**: в файлы проекта такой номер не пишется
// даже тестовым (CLAUDE.md, «Секреты»).
import { cardLikeNumber } from "../support/card-like.js";

const GUARD = process.env.GUARD_PATH ?? join(process.cwd(), ".claude/hooks/guard.py");

function guard(
  command: string,
  env: Record<string, string> = {},
  cwd?: string,
): { status: number | null; stderr: string; stdout: string } {
  const r = spawnSync("python3", [GUARD], {
    input: JSON.stringify({ tool_name: "Bash", tool_input: { command }, ...(cwd ? { cwd } : {}) }),
    encoding: "utf8",
    env: { ...process.env, CLAUDE_PROJECT_DIR: process.cwd(), ...env },
  });
  return { status: r.status, stderr: r.stderr, stdout: r.stdout };
}

const ALLOWED: [string, string][] = [
  ["тело heredoc в кавычках", "cat > /tmp/pr.md <<'EOF'\nСлияние: git push origin main — владелец.\nEOF"],
  ["тело heredoc без кавычек", "cat > /tmp/pr.md <<EOF\ngit push origin main\nEOF"],
  ["ограничитель в двойных кавычках", 'cat > /tmp/pr.md <<"END"\ngit push --force origin main\nEND'],
  ["heredoc с <<- и табуляцией", "cat > /tmp/pr.md <<-EOF\n\tgit push origin HEAD:main\n\tEOF"],
  ["тело комментария PR", "gh pr comment 24 --body-file - <<'EOF'\nClaude Code: push в main блокирует guard.py (git push origin main).\nEOF"],
  ["сообщение коммита через $(cat <<'EOF')", "git commit -m \"$(cat <<'EOF'\nК2.1: push в main (git push origin main) — владелец\nEOF\n)\""],
  ["упоминание в сообщении коммита", 'git commit -m "guard: git push origin main блокируется"'],
  ["два heredoc подряд", "cat > /tmp/a.md <<'A'\ngit push origin main\nA\ncat > /tmp/b.md <<'B'\ngit push --tags\nB"],
  ["push в task/* после heredoc", "cat > /tmp/pr.md <<'EOF'\ngit push origin main\nEOF\ngit push origin task/service-1410"],
  ["обычный push в task/*", "git push origin task/service-1410"],
];

const BLOCKED: [string, string][] = [
  ["push в main", "git push origin main"],
  ["push HEAD:main", "git push origin HEAD:main"],
  ["push в main после heredoc", "cat > /tmp/pr.md <<'EOF'\nтекст\nEOF\ngit push origin main"],
  ["push в main в строке heredoc", "cat > /tmp/pr.md <<'EOF' && git push origin main\nтекст\nEOF"],
  ["push в main, читающий heredoc", "git push origin main <<'EOF'\nтекст\nEOF"],
  ["push в main через && после heredoc", "cat > /tmp/pr.md <<'EOF'\nтекст\nEOF\ntrue && git push origin main"],
  ["$(…) в теле heredoc без кавычек", "cat > /tmp/pr.md <<EOF\n$(git push origin main)\nEOF"],
  ["`…` в теле heredoc без кавычек", "cat > /tmp/pr.md <<EOF\n`git push origin main`\nEOF"],
  ["$(…) без heredoc", 'x="$(git push origin main)"'],
  ["незакрытый heredoc", "cat > /tmp/pr.md <<'EOF'\ngit push origin main"],
  ["принудительный push в task/*", "git push --force origin task/service-1410"],
];

describe("guard.py: push только в task/*, heredoc — данные", () => {
  it.each(ALLOWED)("пропускает: %s", (_name, command) => {
    const r = guard(command);
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
  });

  it.each(BLOCKED)("блокирует: %s", (_name, command) => {
    const r = guard(command);
    expect(r.stderr).toContain("БЛОК guard.py");
    expect(r.status).toBe(2);
  });
});

const CALM = { GUARD_TEST_LOADAVG: "2.5", GUARD_TEST_VITEST: "0" };
const BUSY = { GUARD_TEST_LOADAVG: "17.3", GUARD_TEST_VITEST: "0" };

const FULL_RUNS: [string, string][] = [
  ["npm test", "npm test"],
  ["npm run test", "npm run test"],
  ["npm t", "npm t"],
  ["npm test с флагом", "npm test -- --reporter=dot"],
  ["npm test с выводом в файл", "npm test > /tmp/test.log 2>&1"],
  ["npx vitest run", "npx vitest run"],
  ["npx vitest без run", "npx vitest"],
  ["vitest из node_modules/.bin", "node_modules/.bin/vitest run"],
  ["с присваиванием перед командой", "CI=1 npm test"],
  ["после &&", "uptime && npm test"],
  ["в подстановке $(…)", 'x="$(npm test)"'],
  ["фильтр по имени, а не путь", "npx vitest run guard"],
];

const FILE_RUNS: [string, string][] = [
  ["npx vitest run файл", "npx vitest run tests/unit/guard.test.ts"],
  ["npm test -- файл", "npm test -- tests/unit/guard.test.ts"],
  ["каталог", "npx vitest run tests/unit/"],
  ["другой скрипт npm", "npm run test:install -- --pack"],
  ["упоминание в сообщении коммита", 'git commit -m "К1.1: npm test зелёный"'],
  ["в теле heredoc", "cat > /tmp/pr.md <<'EOF'\nnpm test\nEOF"],
];

describe("guard.py: похожее на номер карты — блок, в том числе из одинаковых цифр (К6а, Р-1699)", () => {
  /** Запись файла с этим содержимым: хук смотрит `content` у `Write` и `new_string` у `Edit`. */
  const write = (content: string): { status: number | null; stderr: string } => {
    const r = spawnSync("python3", [GUARD], {
      input: JSON.stringify({ tool_name: "Write", tool_input: { file_path: join(process.cwd(), "tests/tmp-card.ts"), content } }),
      encoding: "utf8",
      env: { ...process.env, CLAUDE_PROJECT_DIR: process.cwd() },
    });
    return { status: r.status, stderr: r.stderr };
  };

  it("номер из **одинаковых** цифр останавливает запись", () => {
    // Оговорка `len(set(n)) > 1` стояла, чтобы пропускать заглушки вида «0000…», а пропустила настоящее нарушение:
    // шестнадцать девяток уехали в фикстуру теста К6, и запрет CLAUDE.md удержался только потому, что его никто не
    // проверял. Снята владельцем (Р-1699) — и вот проверка, которая это держит.
    //
    // Сам номер в файл **не пишется**: строка собирается во время прогона (`cardLikeNumber`), как и всюду в проекте.
    const blocked = write(`const fixture = { card_number: "${cardLikeNumber("9")}" };\n`);
    expect(blocked.status).toBe(2);
    expect(blocked.stderr).toContain("похоже на номер карты");
  });

  it("номер из разных цифр останавливает запись — прежнее поведение не потерялось", () => {
    const blocked = write(`const fixture = { pan: "${cardLikeNumber("4")}" };\n`);
    expect(blocked.status).toBe(2);
  });

  it("на чистой строке хук молчит", () => {
    // Вторая половина пары: проверка, которая падает всегда, не проверяет ничего. Здесь — законные идентификаторы
    // инварианта 1 и число, не проходящее Луна.
    const clean = write('const ok = { instrument_token: "tok_71", order_id: "ord_14", sum: 1234567890123456 };\n');
    expect(clean.status, clean.stderr).toBe(0);
  });

  it("длинное число, не проходящее проверку Луна, записи не мешает", () => {
    // Шестнадцать единиц Луна не проходят: иначе хук блокировал бы любое длинное число.
    const clean = write("const n = 1111111111111111;\n");
    expect(clean.status, clean.stderr).toBe(0);
  });
});

describe("guard.py С1: полный прогон — нагрузка < 10 и без чужого vitest", () => {
  it.each(FULL_RUNS)("пропускает при нагрузке < 10: %s", (_name, command) => {
    const r = guard(command, CALM);
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
  });

  it.each(FULL_RUNS)("блокирует при нагрузке ≥ 10: %s", (_name, command) => {
    const r = guard(command, BUSY);
    expect(r.stderr).toContain("БЛОК guard.py");
    expect(r.stderr).toContain("по файлам");
    expect(r.status).toBe(2);
  });

  it.each(FILE_RUNS)("не ограничивает прогон по файлам: %s", (_name, command) => {
    const r = guard(command, { GUARD_TEST_LOADAVG: "17.3", GUARD_TEST_VITEST: "1" });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
  });

  it("нагрузка ровно 10 — блок", () => {
    const r = guard("npm test", { GUARD_TEST_LOADAVG: "10", GUARD_TEST_VITEST: "0" });
    expect(r.status).toBe(2);
  });

  it("чужой vitest при малой нагрузке — блок", () => {
    const r = guard("npm test", { GUARD_TEST_LOADAVG: "2.5", GUARD_TEST_VITEST: "1" });
    expect(r.stderr).toContain("vitest/vitest.mjs");
    expect(r.status).toBe(2);
  });

  it("сбой проверки — блок (fail-closed)", () => {
    expect(guard("npm test", { GUARD_TEST_LOADAVG: "2.5", GUARD_TEST_VITEST: "error" }).status).toBe(2);
    expect(guard("npm test", { GUARD_TEST_LOADAVG: "нет", GUARD_TEST_VITEST: "0" }).status).toBe(2);
  });
});

const HOME = mkdtempSync(join(tmpdir(), "guard-home-"));
const MEMORY = join(HOME, ".claude/projects/-Users-x-repos-p/memory");
const REPO = process.cwd();

const APPEND_BLOCKED: [string, string][] = [
  ["printf >> в файл репозитория", "printf 'x\\n' >> tests/unit/a.test.ts"],
  ["cat >> с heredoc", "cat >> docs/core/STATUS.md <<'EOF'\nтекст\nEOF"],
  ["echo >>файл слитно", "echo x >>README.md"],
  ["echo x>>файл без пробелов", "echo x>>README.md"],
  ["2>> в файл репозитория", "ls 2>> err.log"],
  ["&>> в файл репозитория", "ls &>> out.log"],
  ["абсолютный путь в репозитории", `echo x >> ${REPO}/src/a.ts`],
  ["после &&", "true && printf x >> src/a.ts"],
  ["tee -a", "echo x | tee -a src/a.ts"],
  ["tee --append", "echo x | tee --append src/a.ts > /dev/null"],
  ["sed -i GNU", "sed -i 's/a/b/' src/a.ts"],
  ["sed -i '' BSD", "sed -i '' 's/a/b/' src/a.ts"],
  ["sed -i.bak -e", "sed -i.bak -e 's/a/b/' src/a.ts"],
  ["sed -E -i с абсолютным путём", `sed -E -i 's/a/b/' ${REPO}/src/a.ts`],
  ["perl -pi -e", "perl -pi -e 's/a/b/' src/a.ts"],
  ["память: >> через ~", "echo x >> ~/.claude/projects/-Users-x-repos-p/memory/MEMORY.md"],
  ["память: абсолютный путь", `printf x >> ${MEMORY}/note.md`],
  ["память: sed -i", `sed -i '' 's/a/b/' ${MEMORY}/MEMORY.md`],
  ["цель через переменную", 'echo x >> "$F"'],
  ["цель через $HOME", "sed -i 's/a/b/' $HOME/notes.md"],
  ["цель через подстановку", "echo x >> $(pwd)/a.md"],
  ["cd в каталог репозитория", "cd docs && echo x >> core/STATUS.md"],
  ["cd на переменную", 'cd "$D" && echo x >> f.md'],
  [">> без цели", "echo x >>"],
];

const APPEND_ALLOWED: [string, string][] = [
  [">> во временный каталог", "echo x >> /tmp/guard-test.log"],
  ["cd /tmp и относительный путь", "cd /tmp && echo x >> a.log"],
  ["tee -a во временный каталог", "echo x | tee -a /tmp/x.log"],
  ["sed -i '' во временном каталоге", "sed -i '' 's/a/b/' /tmp/x.txt"],
  ["sed без -i", "sed -n 's/a/b/p' src/a.ts"],
  ["перезапись > (не дописывание)", "echo x > /tmp/a.txt"],
  ["2>&1 и >> во временный каталог", "ls 2>&1 >> /tmp/a.log"],
  ["прогон с выводом в файл", "npx vitest run tests/unit/guard.test.ts > /tmp/a.log 2>&1"],
  [">> в кавычках — данные", 'git commit -m "К1.2: echo x >> README.md — блок"'],
  ["в теле heredoc — данные", "cat > /tmp/pr.md <<'EOF'\nprintf x >> src/a.ts\nEOF"],
  ["домашний каталог вне памяти", "echo x >> ~/notes.txt"],
  ["каталог проекта Claude вне memory", "echo x >> ~/.claude/projects/-Users-x-repos-p/other.md"],
];

describe("guard.py С2: >>, tee -a, sed -i, perl -i по репозиторию и памяти — блок", () => {
  it.each(APPEND_BLOCKED)("блокирует: %s", (_name, command) => {
    const r = guard(command, { HOME });
    expect(r.stderr).toContain("БЛОК guard.py");
    expect(r.status).toBe(2);
  });

  it.each(APPEND_ALLOWED)("пропускает: %s", (_name, command) => {
    const r = guard(command, { HOME });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
  });

  it("каталог из входа хука: из /tmp относительный путь пропускается, после cd на переменную — блок", () => {
    expect(guard("echo x >> f.md", { HOME }, "/tmp").status).toBe(0);
    expect(guard('cd "$D" && echo x >> f.md', { HOME }, "/tmp").status).toBe(2);
  });

  it("подсказка: репозиторий — инструментом Edit, переменная — путь буквально", () => {
    expect(guard("printf x >> src/a.ts", { HOME }).stderr).toContain("инструментом Edit");
    expect(guard('echo x >> "$F"', { HOME }).stderr).toContain("путь не вычислить");
  });
});

// #99 Платформы, Р-1300: разделители оболочки внутри кавычек сегмент не режут — строка в кавычках — данные.
const QUOTED_ALLOWED: [string, string][] = [
  ["; в сообщении коммита", 'git commit -m "П0; true >> README.md — блок С2"'],
  ["| в сообщении коммита", 'git commit -m "a | true >> README.md"'],
  ["&& в сообщении коммита", 'git commit -m "a && b >> README.md"'],
  ["|| в одинарных кавычках", "git commit -m 'a || tee -a README.md'"],
  ["перевод строки в кавычках", 'git commit -m "строка 1\nprintf x >> src/a.ts"'],
  ["экранированная кавычка", 'git commit -m "say \\"x\\"; sed -i s/a/b/ src/a.ts"'],
  ["push в main внутри кавычек", 'git commit -m "x; git push origin main"'],
  ["полный прогон внутри кавычек", 'git commit -m "x && npm test"'],
];

const QUOTED_BLOCKED: [string, string][] = [
  [">> после строки в кавычках", 'git commit -m "x; y" && true >> README.md'],
  [">> после ; вне кавычек", 'echo "a;b" ; echo x >> README.md'],
  ["push в main после строки с ;", 'git commit -m "x; y" ; git push origin main'],
  ["$(…) в двойных кавычках — команда", 'echo "$(git push origin main)"'],
  ["после $(…) в кавычках — внешний сегмент", 'echo "$(date)" && printf x >> src/a.ts'],
  ["незакрытая кавычка — fail-closed", 'echo "a; printf x >> src/a.ts'],
];

describe("guard.py: сегменты по разделителям вне кавычек (#99, Р-1300)", () => {
  it.each(QUOTED_ALLOWED)("пропускает: %s", (_name, command) => {
    const r = guard(command, { HOME, ...BUSY });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
  });

  it.each(QUOTED_BLOCKED)("блокирует: %s", (_name, command) => {
    const r = guard(command, { HOME });
    expect(r.stderr).toContain("БЛОК guard.py");
    expect(r.status).toBe(2);
  });

  it("полный прогон после строки с ; при нагрузке ≥ 10 — блок", () => {
    expect(guard('git commit -m "x; y" && npm test', BUSY).status).toBe(2);
  });

  it("коммит с ; в сообщении при открытом снимке — блок С3", () => {
    const dir = mkdtempSync(join(tmpdir(), "guard-seg-"));
    mkdirSync(join(dir, ".git"));
    writeFileSync(join(dir, "a.ts"), "x\n");
    const env = { ...process.env, CLAUDE_PROJECT_DIR: dir };
    expect(spawnSync("python3", [GUARD, "snap", join(dir, "a.ts")], { encoding: "utf8", env }).status).toBe(0);
    const r = spawnSync("python3", [GUARD], {
      input: JSON.stringify({ tool_name: "Bash", tool_input: { command: 'git commit -m "a; b"' } }),
      encoding: "utf8",
      env,
    });
    expect(r.status).toBe(2);
  });
});

// Р-1020, Р-1300 п. 3 Платформы: правила ask (Bash(git commit:*) и др.) сравнивают начало текста — глобальные опции git
// их обходят. Ответ "ask" хука Claude Code не применил — блок с подсказкой.
const GIT_BLOCKED: [string, string][] = [
  ["git -C commit", "git -C /tmp/x commit -m y"],
  ["git --git-dir= push", "git --git-dir=.git push origin task/x"],
  ["git --work-tree checkout", "git --work-tree . checkout main"],
  ["git -c commit", "git -c user.name=x commit -F /tmp/m.txt"],
  ["git --no-pager pull", "git --no-pager pull"],
  ["путь к git и revert", "/usr/bin/git -C . revert HEAD"],
  ["после &&", "true && git -C . restore src/a.ts"],
  ["с присваиванием перед git", "GIT_DIR=.git git -C . reset HEAD~1"],
];

const GIT_NOT_BLOCKED: [string, string][] = [
  ["git -C rev-parse", "git -C ../agentic-buyer-ref rev-parse HEAD"],
  ["git -C log", "git -C . log --oneline -5"],
  ["git -C status", "git -C /tmp/x status -sb"],
  ["git -c diff", "git -c color.ui=never diff"],
  ["git commit без опций — правило settings.json", "git commit -F /tmp/m.txt"],
  ["git -C commit в тексте сообщения", 'git commit -m "git -C . push — вопрос"'],
  ["в теле heredoc", "cat > /tmp/pr.md <<'EOF'\ngit -C . push origin task/x\nEOF"],
];

describe("guard.py: git с глобальными опциями перед подкомандой из ask — блок (Р-1020, Р-1300 п. 3)", () => {
  it.each(GIT_BLOCKED)("блокирует: %s", (_name, command) => {
    const r = guard(command);
    expect(r.stderr).toContain("БЛОК guard.py");
    expect(r.stderr).toContain("Р-1020");
    expect(r.stderr).toContain("без глобальных опций");
    expect(r.stdout).toBe("");
    expect(r.status).toBe(2);
  });

  it.each(GIT_NOT_BLOCKED)("без блока: %s", (_name, command) => {
    const r = guard(command);
    expect(r.stderr).toBe("");
    expect(r.stdout).toBe("");
    expect(r.status).toBe(0);
  });

  it("git -C reset --hard — своя причина: обход deny", () => {
    const r = guard("git -C . reset --hard HEAD");
    expect(r.stderr).toContain("БЛОК guard.py");
    expect(r.stderr).toContain("обход правила deny");
    expect(r.status).toBe(2);
  });

  it("причина push — первой: git -C push в main — блок push в task/*", () => {
    const r = guard("git -C . push origin main");
    expect(r.stderr).toContain("task/*");
    expect(r.status).toBe(2);
  });

  it("причина называет опции и путь", () => {
    expect(guard("git -C /tmp/x commit -m y").stderr).toContain("git -C /tmp/x commit");
  });

  // На скорости 5 (РП82, П39) прежний источник этой сверки умер: `ask` в настройках пуст, и сравнивать набор стража
  // стало не с чем. Сверка не снимается, а переставляется на источник, который есть, — и остаётся измерением (Р-1730,
  // Р-1723). Довод у стража тот же: префиксное правило `Bash(git <sub>…)` сравнивает начало текста команды, поэтому
  // `git -C <путь> <sub>` правило обходит. На скорости 4 обход падал в `ask` и владельца всё-таки спрашивали; на
  // скорости 5 он падает в `defaultMode: bypassPermissions` и проходит молча — то есть блок стража теперь не
  // дублирует вопрос, а единственный закрывает дыру.
  // Отсюда и состав набора: подкоманда попадает в него тогда, когда (а) у неё в настройках **есть** префиксное
  // правило — иначе обходить нечего, и (б) РП82 считает её изменяющей, то есть журналирует (`LOG_BASH` хука) —
  // иначе обход безвреден (`git -C <чужой репозиторий> log` ничего не портит). Пересечение двух источников и даёт
  // ровно набор стража; руками здесь не объявлено ничего.
  describe("набор GIT_ASK_SUBCOMMANDS стража (нюанс (в) РП68 дополнения 1, переставлен на скорость 5)", () => {
    const AUDIT = process.env.AUDIT_HOOK_PATH ?? join(process.cwd(), ".claude/hooks/rp82_audit.py");
    const AUDIT_BLANK = process.env.AUDIT_BLANK_PATH
      ?? join(process.cwd(), "docs/deploy/claude/2026-11-30-rp82_audit-app-v1.1.py");
    const SETTINGS = process.env.SETTINGS_PATH ?? join(process.cwd(), ".claude/settings.json");

    /** Подкоманды git из набора GIT_ASK_SUBCOMMANDS стража. */
    function guardSubcommands(): string[] {
      const set = /GIT_ASK_SUBCOMMANDS = \{([^}]*)\}/.exec(readFileSync(GUARD, "utf8"))?.[1];
      expect(set).toBeDefined();
      return [...set!.matchAll(/"([a-z-]+)"/g)].map((m) => m[1]!).sort();
    }

    /** Подкоманды git, у которых в настройках есть префиксное правило (любой список: allow, ask, deny). */
    function subcommandsWithRule(): string[] {
      const p = (JSON.parse(readFileSync(SETTINGS, "utf8")) as {
        permissions: { allow: string[]; ask: string[]; deny: string[] };
      }).permissions;
      const rules = [...p.allow, ...p.ask, ...p.deny];
      return [...new Set(rules.flatMap((r) => /^Bash\(git ([a-z-]+)[:) ]/.exec(r)?.[1] ?? []))].sort();
    }

    /** Подкоманды git, которые журнал РП82 считает изменяющими (перечень LOG_BASH хука). */
    function subcommandsLogged(path: string): string[] {
      const src = readFileSync(path, "utf8");
      const list = /LOG_BASH = \[(.*?)\n\]/s.exec(src)?.[1];
      expect(list).toBeDefined();
      return [...new Set([...list!.matchAll(/\\bgit\\s\+([a-z-]+)\\b/g)].map((m) => m[1]!))].sort();
    }

    it("установленный хук журнала побайтно равен заготовке v1.1 — источник пригоден (Р-1730)", () => {
      expect(readFileSync(AUDIT, "utf8")).toBe(readFileSync(AUDIT_BLANK, "utf8"));
    });

    it("набор стража = подкоманды git с префиксным правилом ∩ подкоманды git в журнале РП82", () => {
      const withRule = subcommandsWithRule();
      const logged = subcommandsLogged(AUDIT);
      expect(withRule.length).toBeGreaterThan(0);
      expect(logged.length).toBeGreaterThan(0);
      const expected = withRule.filter((s) => logged.includes(s));
      // Пересечение не должно совпасть ни с одним из множителей — иначе сверка вырождается в один источник.
      expect(expected.length).toBeLessThan(withRule.length);
      expect(expected.length).toBeLessThan(logged.length);
      expect(guardSubcommands()).toEqual(expected);
    });

    it("прежний источник сверки мёртв: `ask` пуст, сравнивать набор стража с ним больше не с чем", () => {
      const p = (JSON.parse(readFileSync(SETTINGS, "utf8")) as { permissions: { ask: string[] } }).permissions;
      expect(p.ask).toEqual([]);
      expect(guardSubcommands().length).toBeGreaterThan(0);
    });
  });
});

describe("guard.py С3: порядок поломок — снимок, поломка, прогон, откат, сверка", () => {
  function project() {
    const dir = mkdtempSync(join(tmpdir(), "guard-c3-"));
    mkdirSync(join(dir, ".git"));
    writeFileSync(join(dir, "a.ts"), "const a = 1;\n");
    writeFileSync(join(dir, "b.ts"), "const b = 2;\n");
    const env = { CLAUDE_PROJECT_DIR: dir };
    const cli = (cmd: string, file: string) =>
      spawnSync("python3", [GUARD, cmd, file], { encoding: "utf8", env: { ...process.env, ...env } });
    const tool = (tool_name: string, tool_input: Record<string, unknown>) => {
      const r = spawnSync("python3", [GUARD], {
        input: JSON.stringify({ tool_name, tool_input }),
        encoding: "utf8",
        env: { ...process.env, ...env },
      });
      return { status: r.status, stderr: r.stderr };
    };
    const edit = (file: string) => tool("Edit", { file_path: join(dir, file), old_string: "1", new_string: "3" });
    const bash = (command: string) => tool("Bash", { command });
    return { dir, state: join(dir, ".git/breakage.json"), cli, tool, edit, bash };
  }

  it("без снимка правки и коммит не ограничены", () => {
    const p = project();
    expect(p.edit("b.ts").status).toBe(0);
    expect(p.bash("git commit -F /tmp/msg.txt").status).toBe(0);
  });

  it("снимок открыт: другой файл и коммит — блок, снимаемый файл — правится", () => {
    const p = project();
    expect(p.cli("snap", join(p.dir, "a.ts")).status).toBe(0);
    expect(existsSync(p.state)).toBe(true);
    expect(p.edit("a.ts").status).toBe(0);
    const other = p.edit("b.ts");
    expect(other.status).toBe(2);
    expect(other.stderr).toContain("verify");
    expect(p.tool("Write", { file_path: join(p.dir, "c.ts"), content: "x" }).status).toBe(2);
    expect(p.tool("MultiEdit", { file_path: join(p.dir, "b.ts"), edits: [] }).status).toBe(2);
    expect(p.bash("git commit -F /tmp/msg.txt").stderr).toContain("коммит с непроверенным откатом");
    expect(p.bash("git add a.ts && git commit -F /tmp/msg.txt").status).toBe(2);
    expect(p.bash("git status -sb").status).toBe(0);
    expect(p.bash("cat > /tmp/pr.md <<'EOF'\ngit commit\nEOF").status).toBe(0);
    expect(p.tool("Read", { file_path: join(p.dir, "b.ts") }).status).toBe(0);
  });

  it("второй снимок — отказ, пока первый не сверен", () => {
    const p = project();
    expect(p.cli("snap", join(p.dir, "a.ts")).status).toBe(0);
    const again = p.cli("snap", join(p.dir, "b.ts"));
    expect(again.status).toBe(1);
    expect(again.stderr).toContain("снимок уже открыт");
  });

  it("откат не точный — снимок остаётся, точный — закрывается, правки снова открыты", () => {
    const p = project();
    const a = join(p.dir, "a.ts");
    expect(p.cli("snap", a).status).toBe(0);
    writeFileSync(a, "const a = 0; // поломка\n");
    const bad = p.cli("verify", a);
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain("откат не точный");
    expect(existsSync(p.state)).toBe(true);
    expect(p.edit("b.ts").status).toBe(2);
    writeFileSync(a, "const a = 1;\n");
    expect(p.cli("verify", join(p.dir, "b.ts")).status).toBe(1);
    const ok = p.cli("verify", a);
    expect(ok.status).toBe(0);
    expect(ok.stdout).toContain("откат точный");
    expect(existsSync(p.state)).toBe(false);
    expect(p.edit("b.ts").status).toBe(0);
    expect(p.bash("git commit -F /tmp/msg.txt").status).toBe(0);
  });

  it("verify без снимка — отказ", () => {
    const p = project();
    expect(p.cli("verify", join(p.dir, "a.ts")).status).toBe(1);
  });

  it("файл состояния не читается — правки, коммит и snap закрыты (fail-closed)", () => {
    const p = project();
    writeFileSync(p.state, "{не json");
    expect(p.edit("a.ts").status).toBe(2);
    expect(p.bash("git commit -F /tmp/msg.txt").status).toBe(2);
    expect(p.cli("snap", join(p.dir, "a.ts")).status).toBe(2);
  });

  it("файл состояния руками не меняется", () => {
    const p = project();
    expect(p.cli("snap", join(p.dir, "a.ts")).status).toBe(0);
    expect(p.bash(`rm ${p.state}`).status).toBe(2);
    expect(p.bash(`echo '{}' > ${p.state}`).status).toBe(2);
    const fresh = project();
    expect(fresh.tool("Write", { file_path: fresh.state, content: "{}" }).status).toBe(2);
  });
});
