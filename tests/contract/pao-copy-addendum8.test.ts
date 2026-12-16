// Г3.3а: три условия **дополнения 8 к П2** (`docs/core/DECISIONS.md`) проверяются кодом, а не словами решения.
//
// До этого кирпича их не проверяло ничто. Дополнение 8 допускает разницу отпечатка копии ПАО у ядра агента и у стенда
// Платформы при трёх условиях разом; сами отпечатки лежали в репозитории только внутри текста решения, а страж
// Платформы молчит — расхождение № 33 в `STATUS.md`: `paoSpecMatches` объявлена в `dist/shared/selfcheck.js` и её
// никто не зовёт, потому что `dist/main.*` в пакет не входит. Значит сверять отпечатки обязан потребитель стенда,
// то есть это приложение, и здесь это и делается.
//
// Откуда берутся величины (Р-1730 — измерением, не объявлением): обе стороны читаются у своих источников, ни одна
// не написана в тесте руками. Сторона стенда достаётся по абсолютному пути от корня пакета, а не глубоким ввозом по
// имени: в `exports` пакета Платформы открыты только `./stand`, `./fixtures` и `./package.json`, и правило «только
// через порт» обходить незачем — здесь не работа со стендом, а измерение его поставки.
//
// Чего этот тест не делает и почему (названный предел условия 3): стенд **не поставляет** копию `agent-protocol.yaml`
// (в `files` только `dist` и конфигурация), поэтому снять diff двух копий на машине нельзя — его снимали выгрузкой по
// сети, кирпич Г0б. Условие 3 держится здесь парой отпечатков: смена любой из сторон краснит тест и требует нового
// измерения diff, а не повторения прежнего вывода словами.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { PAO_SPEC_SHA256 as CORE_SHA256, PAO_VERSION as CORE_VERSION } from "@kuzin4u/agentic-core/pao";

const require_ = createRequire(import.meta.url);
/** Корень пакета по любому его **открытому** входу: вверх до `package.json` с этим именем. Так root не зависит от того,
 *  открыт ли в `exports` сам `./package.json` (у ядра он закрыт, у Платформы открыт). */
function root(pkg: string, entry: string): string {
  let dir = dirname(require_.resolve(entry));
  for (;;) {
    const p = join(dir, "package.json");
    if (existsSync(p) && (JSON.parse(readFileSync(p, "utf8")) as { name?: string }).name === pkg) return dir;
    const up = dirname(dir);
    if (up === dir) throw new Error(`корень пакета ${pkg} не найден от ${entry}`);
    dir = up;
  }
}
const CORE_ROOT = root("@kuzin4u/agentic-core", "@kuzin4u/agentic-core/pao");
const STAND_ROOT = root("agentic-ps-platform", "agentic-ps-platform/stand");
const standFile = (p: string) => join(STAND_ROOT, p);
const standModule = async (p: string) => (await import(pathToFileURL(standFile(p)).href)) as Record<string, unknown>;

const generated = await standModule("dist/shared/pao-errors.generated.js");
const selfcheck = await standModule("dist/shared/selfcheck.js");
const STAND_SHA256 = generated.PAO_SPEC_SHA256 as string;
const STAND_VERSION = generated.PAO_SPEC_VERSION as string;
const paoSpecMatches = selfcheck.paoSpecMatches as () => boolean;

const DECISIONS = readFileSync("docs/core/DECISIONS.md", "utf8");

describe("дополнение 8 к П2: разница отпечатка копии ПАО — три условия, измерением", () => {
  it("величины сняты у источников, а не написаны руками", () => {
    for (const [what, sha] of [
      ["ядро агента", CORE_SHA256],
      ["стенд Платформы", STAND_SHA256],
    ] as const) {
      expect(sha, what).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(CORE_VERSION, "версия ПАО у ядра").toMatch(/^\d+\.\d+\.\d+$/);
    expect(STAND_VERSION, "версия ПАО у стенда").toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("условие 1: версия ПАО (`info.version`) у обеих копий одна и та же", () => {
    // Невыполнение возвращает прежний порядок дополнения 4: теги выравниваются передачей агенту **до** слияния PR.
    expect(STAND_VERSION, "версия ПАО стенда против версии ПАО ядра").toBe(CORE_VERSION);
  });

  it("копия ПАО ядра сходится со своим объявленным отпечатком — эта сторона измерена целиком", () => {
    const spec = join(CORE_ROOT, "spec/agent-protocol.yaml");
    expect(existsSync(spec), spec).toBe(true);
    expect(createHash("sha256").update(readFileSync(spec)).digest("hex")).toBe(CORE_SHA256);
  });

  it("дополнение 8 больше не применяется: отпечатки сошлись, и страж Платформы на этом дереве говорит «да»", () => {
    // **Это обратная сторона прежней проверки, и смена произошла ровно так, как она предсказывала.** До 16.12.2026
    // здесь стояло `not.toBe` с пояснением: «красный означает не поломку, а что отпечатки сошлись — тогда дополнение 8
    // перестаёт применяться и запись правится, а не тест». При переходе на стенд `#v0.54.0` и ядро `v0.14.1` копии ПАО
    // стали одной (`96db487c…5d0d72`, версия 1.5.0), проверка покраснела, и правилась **запись** (DECISIONS,
    // «Состояние на 16.12.2026»), а не правило.
    //
    // Теперь тест сторожит обратное: расхождение копий. Разойдутся — покраснеет здесь, и это будет значить, что
    // дополнение 8 снова применяется, то есть к решению опять нужен diff, снятый измерением, а не пересказ CHANGELOG.
    expect(CORE_SHA256, "копии ПАО ядра и стенда разошлись — дополнение 8 снова применяется, нужен diff измерением").toBe(STAND_SHA256);
    // Та самая сверка, которую Платформа объявила: на выровненном дереве она true.
    expect(paoSpecMatches()).toBe(true);
  });

  it("расхождение № 33 измерено, а не описано: звать стража нечему — `dist/main.*` в поставке нет", () => {
    const pkg = JSON.parse(readFileSync(standFile("package.json"), "utf8")) as { files?: readonly string[] };
    expect(pkg.files, "`files` пакета Платформы").toContain("!dist/main.*");
    for (const f of ["dist/main.js", "dist/main.mjs", "dist/main.cjs", "dist/main.d.ts"]) {
      expect(existsSync(standFile(f)), f).toBe(false);
    }
    // Сама сверка в поставке есть — молчит именно вызов, а не объявление.
    expect(typeof paoSpecMatches, "paoSpecMatches в поставке стенда").toBe("function");
  });

  it("условие 2: та пара отпечатков, под которую принято решение, — ровно та, что в дереве", () => {
    // Полные значения обязаны стоять в записи: иначе «diff снят измерением» не к чему привязать, и смена любой из
    // сторон прошла бы молча.
    expect(DECISIONS, "полный отпечаток копии ПАО ядра в записи").toContain(CORE_SHA256);
    expect(DECISIONS, "полный отпечаток копии ПАО стенда в записи").toContain(STAND_SHA256);
  });

  it("условие 2: сокращения отпечатков в записи сходятся с измеренными — обе стороны сверки не написаны руками", () => {
    // Сокращение вида `48bd3397…1ad9da` читается человеком и потому расходится незаметно: голова и хвост берутся у
    // измеренного значения, а не у прежнего текста. Так нашлась правка этого кирпича — шесть сокращений несли хвост
    // `9ad9da` при измеренном `1ad9da`.
    for (const sha of [CORE_SHA256, STAND_SHA256]) {
      const head = sha.slice(0, 8);
      const tails = [...DECISIONS.matchAll(new RegExp(`${head}…([0-9a-f]{6})`, "g"))].map((m) => m[1]!);
      expect(tails.length, `сокращений «${head}…» в DECISIONS.md`).toBeGreaterThan(0);
      for (const tail of new Set(tails)) expect(`${head}…${tail}`).toBe(`${head}…${sha.slice(-6)}`);
    }
  });

  it("условие 3: названный предел — копии ПАО стенд не поставляет, местный diff невозможен", () => {
    for (const p of ["docs/core/agent-protocol.yaml", "spec/agent-protocol.yaml", "dist/spec/agent-protocol.yaml"]) {
      expect(existsSync(standFile(p)), p).toBe(false);
    }
    const pkg = JSON.parse(readFileSync(standFile("package.json"), "utf8")) as { files?: readonly string[] };
    expect(pkg.files?.some((f) => f.includes("spec") || f.includes("docs")), "`files` Платформы без спецификации").toBeFalsy();
  });
});
