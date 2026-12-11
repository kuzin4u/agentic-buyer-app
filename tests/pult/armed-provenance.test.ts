// Г5.1б (П26, решение владельца 08.12.2026, 15:23 «да, делать в этой задаче»): пометка **«кто взвёл»** в каждой строке
// таблицы тестов и акта ACC-1. Путь проверяется целиком и на настоящих звеньях, а не по частям: линия шины
// (`parseWireItem`) → интерпретация (`interpret`, поле `by`) → строка таблицы (`testTable`, поле `armed`) → строка акта
// (`acc1Rows`, слова) → выгрузки `md` и `csv` → ответ экрана «Отчёт» (`reportResponse`). Разрыв в любом звене виден
// красным именно здесь: до Г5.1б признак доходил только до **текста фразы** монитора, и вынуть его для строки акта
// было нечем.
//
// Три состояния пометки, и они различимы (иначе пометка бесполезна):
//   взвёл человек / прогон показа — словами словаря `BY_WORDS`;
//   взвод был, пометки «кто» нет — названный пробел `BY_UNKNOWN`, **не** «человеком»;
//   взвода у теста строки не было вовсе — `ARMED_NOT_APPLICABLE`, и это не то же самое, что пробел.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ARM_STEP_ROUTE, ARM_STEPS, interpret, LOCAL_STAND_EMULATED, type Interpretation, type InterpretEnv } from "../../src/dashboards/interpret.js";
import { BY_UNKNOWN, BY_WORDS, PHRASES } from "../../src/dashboards/phrases.js";
import { STAND_TEST_KIND_LABEL } from "../../src/dashboards/stand-tests.js";
import { parseWireItem } from "../../src/dashboards/wire.js";
import { buildDiagSnapshot } from "../../src/demo/diag.js";
import { REACTION_BY } from "../../src/demo/pult-act.js";
import { reportResponse } from "../../src/demo/pult-report.js";
import { acc1Csv, acc1CsvExcel, acc1Markdown, acc1MdCell, acc1Rows, ARMED_BY_PREFIX, ARMED_NOT_APPLICABLE } from "../../src/pult/acc1.js";
import { TEST_CODES, testTable, type TestCode, type TestTable, type TestTableInput } from "../../src/pult/testtable.js";

const ENV: InterpretEnv = { snapshot: buildDiagSnapshot(), emulated: LOCAL_STAND_EMULATED };
const T0 = Date.UTC(2026, 11, 8, 12, 0, 0);
const at = (sec: number) => new Date(T0 + sec * 1000).toISOString();
const NOW = at(600);

/** Шаг сюжета — через настоящий разбор линии шины: ключ, отброшенный разбором, здесь и покраснеет (Х5 № 1). */
function step(seq: number, sec: number, name: string, params: Record<string, string> = {}): Interpretation {
  const w = parseWireItem({ stream: "scenario", line: { seq, at: at(sec), step: name, params } });
  if (w === undefined) throw new Error(`шаг ${name} не прошёл разбор линии`);
  const kept = w.stream === "scenario" ? w.line.params : {};
  for (const k of Object.keys(params)) if (!(k in kept)) throw new Error(`шаг ${name}: ключ ${k} отброшен разбором линии`);
  return interpret(w, ENV);
}
const table = (o: Partial<TestTableInput> & Pick<TestTableInput, "items">): TestTable =>
  testTable({ model: { mandates: [], txs: [], unattached: [] }, verdicts: [], now: NOW, ...o });
const rowOf = (t: TestTable, c: TestCode) => t.rows.find((r) => r.test === c)!;
const actRow = (t: TestTable, c: TestCode) => acc1Rows(t).find((r) => r.test === c)!;

describe("П26: провенанс взвода — от линии шины до строки акта", () => {
  it("интерпретация несёт `by` структурно, и **только** у шагов `stand_fault.*`", () => {
    expect(step(1, 0, "stand_fault.armed", { test: "Н-12", by: "test" }).by).toBe("test");
    expect(step(2, 0, "stand_fault.disarmed", { test: "Н-12", by: "operator" }).by).toBe("operator");
    // Шага взвода без признака быть не должно, но если он пришёл — поля нет, а не пустая строка: пустое значение
    // показалось бы «кто-то», и названный пробел в показе не сработал бы.
    expect(step(3, 0, "stand_fault.armed", { test: "Н-12" }).by).toBeUndefined();
    expect(step(4, 0, "stand_fault.armed", { test: "Н-12", by: "" }).by).toBeUndefined();
    // Чужой шаг с тем же ключом признака не помечается: пометка строки чужим `by` — ровно та подмена, против которой
    // провенанс и введён. Ключ `by` разбор линии пропускает (он в перечне), поэтому проверка не бездействует.
    const alien = step(5, 0, "cart.created", { by: "test" });
    expect(alien.by).toBeUndefined();
    const kept = parseWireItem({ stream: "scenario", line: { seq: 6, at: at(0), step: "cart.created", params: { by: "test" } } });
    expect(kept !== undefined && kept.stream === "scenario" ? kept.line.params.by : undefined).toBe("test");
  });

  it("значения признака — из источника маршрута (`REACTION_BY`), и у каждого есть слово в словаре", () => {
    expect([...REACTION_BY].sort()).toEqual(Object.keys(BY_WORDS).sort());
    for (const by of REACTION_BY) {
      expect(step(10, 0, "stand_fault.armed", { test: "Н-12", by }).by, by).toBe(by);
      for (const lang of ["ru", "en"] as const) expect(BY_WORDS[by]![lang], `${by} / ${lang}`).not.toBe("");
    }
  });

  it("перечень шагов взвода — оба взводящих, и он привязан к источникам, а не объявлен", () => {
    // Каждое имя обязано быть в словаре шагов сюжета: шаг, которого словарь не знает, человеку не показался бы.
    for (const s of ARM_STEPS) expect(Object.keys(PHRASES.scenario), s).toContain(s);
    expect(ARM_STEPS.has(ARM_STEP_ROUTE)).toBe(true);
    // Шаги взвода **драйвера** — ровно те, что он ставит на шину: измеряется по его файлу, а не по памяти. Если драйвер
    // переименует шаг, перечень разойдётся с ним и здесь покраснеет (блокер ревью подагента № 1 — перечень из одного
    // шага пропускал взвод драйвера молча).
    const faulty = readFileSync("src/demo/faulty.ts", "utf8");
    const driverSteps = [...ARM_STEPS].filter((s) => s !== ARM_STEP_ROUTE);
    expect(driverSteps.length).toBeGreaterThan(0);
    for (const s of driverSteps) expect(faulty, s).toContain(`this.#step("${s}"`);
    // И наоборот: шага взвода, который драйвер ставит, а перечень не знает, быть не должно.
    const inFaulty = [...faulty.matchAll(/this\.#step\("(fault\.note\.armed[a-z_]*)"/g)].map((m) => m[1]!);
    expect(new Set(inFaulty)).toEqual(new Set(driverSteps));
  });

  it("строка таблицы получает взвод; строка акта — слова: «взвёл: прогоном показа»", () => {
    const items = [step(1, 0, "stand_fault.armed", { test: "Н-12", by: "test" }), step(2, 1, "cart.created")];
    const t = table({ items });
    expect(rowOf(t, "Н-12").armed).toEqual({ kind: "route", by: "test" });
    expect(actRow(t, "Н-12").armedBy.ru).toBe(`${ARMED_BY_PREFIX.ru} ${BY_WORDS.test!.ru}`);
    expect(actRow(t, "Н-12").armedBy.en).toBe(`${ARMED_BY_PREFIX.en} ${BY_WORDS.test!.en}`);
    // Другой тест взвода не получает — пометка не растекается по строкам.
    expect(rowOf(t, "Н-11").armed).toBeUndefined();
    expect(actRow(t, "Н-11").armedBy).toEqual(ARMED_NOT_APPLICABLE);
  });

  it("взвод без пометки «кто» — названный пробел, а не «человеком»", () => {
    const t = table({ items: [step(1, 0, "stand_fault.armed", { test: "Н-11" }), step(2, 1, "cart.created")] });
    expect(rowOf(t, "Н-11").armed).toEqual({ kind: "route" });
    const r = actRow(t, "Н-11");
    expect(r.armedBy.ru).toBe(`${ARMED_BY_PREFIX.ru} ${BY_UNKNOWN.ru}`);
    expect(r.armedBy.ru).not.toContain(BY_WORDS.operator!.ru);
    // И не путается с «взвод к строке не относится»: это два разных сообщения читателю акта.
    expect(r.armedBy).not.toEqual(ARMED_NOT_APPLICABLE);
  });

  it("взвёл **драйвер** (его собственный шаг, как в прогоне): пометка есть, и она не «взвода не было»", () => {
    // Так это и выглядит на настоящем прогоне: драйвер зовёт `standDemo.arm` сам и ставит свой шаг взвода. Шага
    // `stand_fault.armed` здесь нет вовсе — ровно случай, на котором перечень из одного шага молчал.
    const items = [
      step(1, 0, "run.fault", { test: "Н-05" }),
      step(2, 1, "fault.note.armed", { test: "Н-05", shop_id: "shop_violator" }),
      step(3, 2, "fault.marked", { test: "Н-05" }),
      step(4, 3, "cart.created"),
    ];
    const t = table({ items });
    expect(rowOf(t, "Н-05").run).toBe("run.fault Н-05");
    expect(rowOf(t, "Н-05").armed).toEqual({ kind: "driver" });
    for (const lang of ["ru", "en"] as const) {
      expect(actRow(t, "Н-05").armedBy[lang]).toBe(`${ARMED_BY_PREFIX[lang]} ${STAND_TEST_KIND_LABEL.violator[lang]}`);
      expect(actRow(t, "Н-05").armedBy[lang]).not.toBe(ARMED_NOT_APPLICABLE[lang]);
    }
  });

  it("строку судит прогон драйвера, а взвод человека её накрывает — помечен человек, и только пока окно взвода держится", () => {
    // Ветка «драйвер идёт по взводу человека» (П-11.2г): взвод раньше прогона, его окно накрывает начало прогона.
    const covering = [
      step(1, 0, "stand_fault.armed", { test: "Н-02", by: "operator" }),
      step(2, 1, "run.fault", { test: "Н-02" }),
      step(3, 2, "fault.marked", { test: "Н-02" }),
      step(4, 3, "cart.created"),
    ];
    const t = table({ items: covering });
    expect(rowOf(t, "Н-02").run).toBe("run.fault Н-02");
    expect(rowOf(t, "Н-02").armed).toEqual({ kind: "route", by: "operator" });

    // А снятый до прогона взвод к строке **не** относится: иначе взвод из чужого прогона переносился бы на эту строку
    // и акт писал бы «взвёл: человеком» там, где человек не взводил (блокер ревью подагента № 3).
    const closed = [
      step(1, 0, "stand_fault.armed", { test: "Н-02", by: "operator" }),
      step(2, 1, "stand_fault.disarmed", { test: "Н-02", by: "operator" }),
      step(3, 2, "run.fault", { test: "Н-02" }),
      step(4, 3, "fault.marked", { test: "Н-02" }),
      step(5, 4, "cart.created"),
    ];
    const t2 = table({ items: closed });
    expect(rowOf(t2, "Н-02").run).toBe("run.fault Н-02");
    expect(rowOf(t2, "Н-02").armed).toBeUndefined();
    expect(actRow(t2, "Н-02").armedBy).toEqual(ARMED_NOT_APPLICABLE);
  });

  it("строка П-xx со взведённым в её окне сбоем: пометка не утверждает «взвода не было» — акт себе не противоречит", () => {
    // Прогон сюжета, в окне которого взведён сбой «П», строку не судит (задание, колонка D) — поэтому взвода, **по
    // которому строка судится**, нет, и пометка говорит ровно это. Прежняя формулировка «взвода сбоя не было» стояла бы
    // в одной строке с замечанием «все прогоны — со взведённым сбоем стенда» (находка ревью подагента № 4).
    const t = table({
      items: [step(1, 0, "run.purchase"), step(2, 1, "stand_fault.armed", { test: "Н-11", by: "operator" }), step(3, 2, "cart.created")],
    });
    const r = rowOf(t, "П-01");
    expect(r.agree).toBe("unchecked");
    expect(r.armed).toBeUndefined();
    for (const lang of ["ru", "en"] as const) {
      expect(actRow(t, "П-01").armedBy[lang]).toBe(ARMED_NOT_APPLICABLE[lang]);
      // Слова не утверждают факта о мире, которого код не измерял.
      expect(ARMED_NOT_APPLICABLE.ru).not.toContain("не было");
      expect(ARMED_NOT_APPLICABLE.en).not.toContain("no stand fault");
    }
    // А у строки самого Н-11 взвод тот же и помечен человеком — то есть взвод в ленте есть, и акт его не теряет.
    expect(rowOf(t, "Н-11").armed).toEqual({ kind: "route", by: "operator" });
  });

  it("пометка стоит у **каждой** строки акта, во всех трёх выгрузках и в ответе экрана «Отчёт»", () => {
    const t = table({ items: [step(1, 0, "stand_fault.armed", { test: "Н-12", by: "test" }), step(2, 1, "cart.created")] });
    const rows = acc1Rows(t);
    // Число строк — у источника (`TEST_CODES`), а не числом в тесте (Р-1730).
    expect(rows).toHaveLength(TEST_CODES.length);
    for (const r of rows) for (const lang of ["ru", "en"] as const) expect(r.armedBy[lang], `${r.test} / ${lang}`).not.toBe("");
    for (const lang of ["ru", "en"] as const) {
      const md = acc1Markdown(t, lang).split("\n");
      // Строка каждого теста ищется по **перечню источника**, а не по форме кода регулярным выражением (Р-1723).
      for (const code of TEST_CODES) {
        const l = md.find((x) => x.startsWith(`| ${code} `));
        expect(l, `${code} / ${lang}`).toBeDefined();
        const expected = code === "Н-12" ? BY_WORDS.test![lang] : ARMED_NOT_APPLICABLE[lang];
        expect(l!, `${code} / ${lang}`).toContain(acc1MdCell(expected));
      }
      // Все три формата выгрузки, а не два: `csv_excel` идёт тем же сборщиком, но «каждая строка» обязана держаться и там.
      for (const body of [acc1Csv(t, lang), acc1CsvExcel(t, lang)]) {
        expect(body).toContain(BY_WORDS.test![lang]);
        expect(body).toContain(ARMED_NOT_APPLICABLE[lang]);
      }
    }
    const json = JSON.parse(reportResponse({ no: 1, table: t, records: [], builtAt: at(0) }, "json", "ru").body) as {
      rows: { test: string; armedBy: { ru: string; en: string } }[];
    };
    expect(json.rows).toHaveLength(TEST_CODES.length);
    expect(json.rows.find((r) => r.test === "Н-12")!.armedBy.ru).toBe(`${ARMED_BY_PREFIX.ru} ${BY_WORDS.test!.ru}`);
    for (const r of json.rows) for (const lang of ["ru", "en"] as const) expect(r.armedBy[lang], r.test).not.toBe("");
  });
});
