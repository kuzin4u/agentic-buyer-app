// К2.2 DEMO-2: контролёр — сверка прогона сюжета с паспортом на синтетических интерпретациях (Р-1384 п. 3, Р-1386).
// До срока итог — «ждёт» или «не принято», «принято» — только после срока; срок — от начала прогона и последней записи по
// часам процесса (события Платформы — по её часам — в отсчёт не входят); уже видимое нарушение — «не принято» сразу.
// Синтетика строится из признаков паспорта — так проверяется логика состояний; само сопоставление проверяют
// passports.test.ts и живая сверка пяти сюжетов (tests/demo/interpret-live.test.ts).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { control, ControlInputError, DEFAULT_WAIT_MS, runDeadline, splitRuns } from "../../src/dashboards/control.js";
import type { Interpretation } from "../../src/dashboards/interpret.js";
import { PASSPORTS, type Match, type Passport } from "../../src/dashboards/passports.js";
import { EXPIRY_SEC } from "../../src/demo/scenarios.js";

const T0 = Date.parse("2026-11-09T12:00:00.000Z");
const W = 5000;

/** Интерпретация с признаками ожидания (первое из перечисленных). Без stream — запись журнала агента, как у живых A5. */
function rec(seq: number, m: Match, atMs = T0 + seq): Interpretation {
  const code = m.code === undefined ? undefined : typeof m.code === "string" ? m.code : m.code[0]!;
  const who =
    code !== undefined || m.verdict !== undefined || m.side !== undefined
      ? { who: { code: code ?? "X", status: "found" as const, side: m.side ?? [], verdict: m.verdict ?? "expected", ...(m.codeDetail && { codeDetail: m.codeDetail }) } }
      : {};
  return {
    seq,
    at: new Date(atMs).toISOString(),
    stream: m.stream ?? "console",
    ref: m.ref ?? "x",
    ...(m.status !== undefined && { status: m.status }),
    ...(m.source !== undefined && { source: m.source[0]! }),
    level: "key",
    stage: "mandate",
    actor: m.actor ?? "agent",
    emulated: false,
    kind: m.kind ?? "norm",
    phrase: { ru: "—", en: "—" },
    ...who,
    ...(m.situation !== undefined && { situation: m.situation }),
    ...(m.training === true && { training: true as const }),
  };
}

/** Прогон по паспорту: каждое ожидание — нужное число раз, в порядке паспорта. */
const full = (p: Passport) => p.expect.flatMap((e, i) => Array.from({ length: e.times ?? 1 }, (_, k) => rec(10 * i + k + 1, e.match)));
const P1 = PASSPORTS[0]!;
const P2 = PASSPORTS[1]!;
const started = new Date(T0);
const end = (list: readonly Interpretation[]) => Math.max(...list.filter((r) => r.source !== "pao_event").map((r) => Date.parse(r.at)));
const run = (p: Passport, list: readonly Interpretation[], nowMs: number) => control(p, list, { now: new Date(nowMs), startedAt: started, waitMs: W });
const item = (r: ReturnType<typeof control>, id: string) => r.items.find((i) => i.id === id)!;

describe("контролёр (К2.2)", () => {
  it("всё по паспорту: до срока — «ждёт» (выполнено N из N), после срока — «принято N из N»", () => {
    const list = full(P1);
    const before = run(P1, list, end(list) + W - 1);
    expect(before).toMatchObject({ state: "waiting", accepted: 0, met: before.total });
    const after = run(P1, list, end(list) + W);
    expect(after.state).toBe("accepted");
    expect(after.accepted).toBe(after.total);
    expect(after.total).toBe(P1.expect.length + P1.forbid.length);
  });

  it("запрет после «всё выполнено», до срока — «не принято»: принято до срока не выдаётся (ревью № 2)", () => {
    const list = full(P1);
    expect(run(P1, list, end(list) + 1).state).toBe("waiting");
    const bad = [...list, rec(500, { stream: "monitor", ref: "POST /participants/v1/mandates/{mandate_id}/sign", source: ["agent_platform"] }, end(list) + 2)];
    const r = run(P1, bad, end(list) + 3);
    expect(r.state).toBe("rejected");
    expect(item(r, "client-sign-only")).toMatchObject({ type: "forbid", state: "rejected", reasons: ["forbidden"], seqs: [500] });
  });

  it("второе «оплачено» до срока — «не принято» сразу (too_many)", () => {
    const list = full(P2);
    const twice = [...list, rec(999, P2.expect.find((e) => e.id === "paid")!.match)];
    const r = run(P2, twice, end(twice) + 1);
    expect(r.state).toBe("rejected");
    expect(item(r, "paid")).toMatchObject({ state: "rejected", reasons: ["too_many"], count: 2, times: 1 });
  });

  it("нет события Платформы: до срока — «ждёт» (missing), после — «не принято»; опоздавшее событие — «принято»", () => {
    const list = full(P1).filter((r) => r.ref !== "mandate.signed");
    expect(item(run(P1, list, end(list) + W - 1), "signed-event")).toMatchObject({ state: "waiting", reasons: ["missing"], met: false });
    expect(item(run(P1, list, end(list) + W), "signed-event")).toMatchObject({ state: "rejected", reasons: ["missing"] });
    const arrived = [...list, rec(99, P1.expect.find((e) => e.id === "signed-event")!.match, end(list) + 3000)];
    expect(run(P1, arrived, end(list) + W).state).toBe("accepted");
  });

  it("часы разошлись: событие Платформы «из будущего» срок не отодвигает; срок — по часам процесса (ревью № 3)", () => {
    const list = full(P1).map((r) => (r.ref === "mandate.signed" ? { ...r, at: new Date(T0 + 3_600_000).toISOString() } : r));
    const r = run(P1, list, end(list) + W);
    expect(r.state).toBe("accepted");
    expect(r.deadline).toBe(new Date(end(list) + W).toISOString());
  });

  it("пустой прогон: срок — от начала прогона, не от «сейчас» — после срока «не принято» (ревью № 1)", () => {
    expect(run(P1, [], T0 + W - 1).state).toBe("waiting");
    const late = run(P1, [], T0 + 3_600_000);
    expect(late.state).toBe("rejected");
    expect(late.deadline).toBe(new Date(T0 + W).toISOString());
    expect(item(late, "created")).toMatchObject({ state: "rejected", reasons: ["missing"] });
  });

  it("опоздал ранний шаг сюжета — «не принято» (order), исходная причина не теряется (ревью № 6, № 7)", () => {
    const list = full(P1).map((r) => (r.ref === "intent.created" ? { ...r, seq: 1000 } : r));
    const r = run(P1, list, end(list) + W);
    expect(r.state).toBe("rejected");
    expect(r.items.some((i) => i.reasons.includes("order"))).toBe(true);
    // Две причины у одного пункта (повторное ревью № 3): шаг «б» нужен дважды, пришёл один раз и раньше шага «а» —
    // «порядок» и «мало», обе; «слишком много» тоже не теряется за «порядком».
    const ab: Passport = {
      ...P1,
      expect: [
        { id: "a", what: P1.title, match: { stream: "scenario", ref: "a" } },
        { id: "b", what: P1.title, match: { stream: "scenario", ref: "b" }, times: 2 },
      ],
      forbid: [],
    };
    const few = [rec(2, { stream: "scenario", ref: "a" }), rec(1, { stream: "scenario", ref: "b" })];
    expect(item(run(ab, few, end(few) + 1), "b")).toMatchObject({ state: "rejected", reasons: ["order", "too_few"] });
    const many = [rec(5, { stream: "scenario", ref: "a" }), ...[1, 2, 3].map((s) => rec(s, { stream: "scenario", ref: "b" }))];
    expect(item(run(ab, many, end(many) + 1), "b").reasons).toEqual(["too_many", "order"]);
  });

  it("П-4.3 (Р-1386 п. 2, ревью К2.2 № 4): «порядок» — только у опоздавшего шага (вне наибольшей возрастающей подпоследовательности), правильные — без причины", () => {
    const abcd: Passport = {
      ...P1,
      expect: (["a", "b", "c", "d"] as const).map((id) => ({ id, what: P1.title, match: { stream: "scenario" as const, ref: id } })),
      forbid: [],
    };
    const at = (seqs: Record<"a" | "b" | "c" | "d", number>) => Object.entries(seqs).map(([ref, s]) => rec(s, { stream: "scenario", ref }));
    const orderOf = (list: Interpretation[]) => run(abcd, list, end(list) + W).items.filter((i) => i.reasons.includes("order")).map((i) => i.id);
    // Опоздал ранний шаг «a»: виноват он один, а не b, c, d (жадная проверка винила бы три правильных).
    expect(orderOf(at({ a: 40, b: 10, c: 20, d: 30 }))).toEqual(["a"]);
    // Опоздал средний «b».
    expect(orderOf(at({ a: 10, b: 40, c: 20, d: 30 }))).toEqual(["b"]);
    // Два соседа перепутаны (пришли a, c, b, d): из равных по длине (a, b, d и a, c, d) — с наименьшими номерами пунктов
    // паспорта, a, b, d; виноват «c», пришедший раньше «b».
    expect(orderOf(at({ a: 10, b: 30, c: 20, d: 40 }))).toEqual(["c"]);
    // Правильный порядок — без причин; вердикт при нарушении — «не принято».
    expect(orderOf(at({ a: 10, b: 20, c: 30, d: 40 }))).toEqual([]);
    expect(run(abcd, at({ a: 40, b: 10, c: 20, d: 30 }), T0 + 10_000).state).toBe("rejected");
  });

  it("итог сюжета раньше события Платформы «оплачено» — «не принято» по отношению «после», а не по порядку шагов (инвариант 6, ревью № 5)", () => {
    // Итог — на своём месте среди шагов сюжета; событие «оплачено» пришло позже итога (seq больше).
    const list = full(P2).map((r) => (r.ref === "operation.authorized" ? { ...r, seq: 10_000 } : r));
    const r = run(P2, list, end(list) + W);
    expect(r.state).toBe("rejected");
    expect(item(r, "outcome").reasons).toEqual(["order"]);
    expect(r.items.filter((i) => i.reasons.includes("order")).map((i) => i.id)).toEqual(["outcome"]);
    // Итог есть, а события «оплачено» нет — тоже нарушение порядка, не «ждёт».
    const none = full(P2).filter((x) => x.ref !== "operation.authorized");
    expect(item(run(P2, none, end(none) + 1), "outcome")).toMatchObject({ state: "rejected" });
  });

  it("ошибки входа: нечитаемое время записи, начала, «сейчас»; срок не число или меньше нуля (ревью № 8)", () => {
    const list = full(P1);
    expect(() => control(P1, [{ ...list[0]!, at: "вчера" }], { now: new Date(T0), startedAt: started, waitMs: W })).toThrow(ControlInputError);
    expect(() => control(P1, list, { now: new Date(T0), startedAt: new Date(NaN), waitMs: W })).toThrow(ControlInputError);
    expect(() => control(P1, list, { now: new Date(NaN), startedAt: started, waitMs: W })).toThrow(ControlInputError);
    expect(() => control(P1, list, { now: new Date(T0), startedAt: started, waitMs: NaN })).toThrow(ControlInputError);
    expect(() => control(P1, list, { now: new Date(T0), startedAt: started, waitMs: -1 })).toThrow(ControlInputError);
  });

  it("нарезка по меткам (К2.3а): от метки до следующей; до первой метки — вне прогонов; метка неизвестного сюжета — прогон без паспорта", () => {
    const m = (seq: number, name: string) => rec(seq, { stream: "scenario", ref: `run.${name}` });
    const x = (seq: number) => rec(seq, { stream: "monitor", ref: "GET /v1/shops" });
    const runs = splitRuns([x(5), m(10, "intent"), x(11), m(20, "purchase"), x(25), x(21), m(30, "unknown"), x(31), m(40, "revoke"), x(41), x(1)]);
    expect(runs.map((r) => [r.name, r.passport?.no ?? null, r.startSeq, r.items.map((i) => i.seq)])).toEqual([
      ["intent", 1, 10, [10, 11]],
      ["purchase", 2, 20, [20, 21, 25]],
      ["unknown", null, 30, [30, 31]],
      ["revoke", 5, 40, [40, 41]],
    ]);
    expect(runs[0]!.startedAt.toISOString()).toBe(new Date(T0 + 10).toISOString());
    expect(splitRuns([x(1), x(2)])).toEqual([]);
    // Метка — только шаг сюжета: обращение с ref «run.*» прогон не начинает.
    expect(splitRuns([rec(1, { stream: "monitor", ref: "run.intent" })])).toEqual([]);
  });

  it("П-4.3 (Р-1507): шаги client.auto_* — вне прогонов, срок не сдвигают; режим «Авто» — по последнему такому шагу до метки", () => {
    const m = (seq: number, name: string) => rec(seq, { stream: "scenario", ref: `run.${name}` });
    const x = (seq: number) => rec(seq, { stream: "monitor", ref: "GET /v1/shops" });
    const auto = (seq: number, on: boolean) => rec(seq, { stream: "scenario", ref: on ? "client.auto_on" : "client.auto_off" });
    const runs = splitRuns([auto(1, true), m(10, "intent"), x(11), auto(50, false), m(60, "purchase"), x(61), auto(70, true), auto(71, false), m(80, "revoke")]);
    // «purchase» начат при выключенном режиме, но внутри него включали (70) и выключали (71) — помечен (дополнение 13.11).
    expect(runs.map((r) => [r.name, r.clientAuto, r.items.map((i) => i.seq)])).toEqual([
      ["intent", true, [10, 11]],
      ["purchase", true, [60, 61]],
      ["revoke", false, [80]],
    ]);
    // Шаг client.auto_off в конце прогона его срок не сдвигает.
    expect(runDeadline(runs[0]!.items, runs[0]!.startedAt, W)).toBe(T0 + 11 + W);
    expect(splitRuns([m(1, "intent")])[0]!.clientAuto).toBe(false);
    // Дополнение к Р-1507 (13.11, вариант (а)): «Авто» включили внутри прогона — прогон помечен; включили и выключили внутри
    // одного прогона — тоже помечен (эмулятор работал); следующий прогон после выключения — без пометки.
    const mid = splitRuns([m(10, "intent"), x(11), auto(12, true), x(13), m(20, "purchase"), auto(21, true), x(22), auto(23, false), x(24), m(30, "revoke")]);
    expect(mid.map((r) => [r.name, r.clientAuto])).toEqual([
      ["intent", true],
      ["purchase", true],
      ["revoke", false],
    ]);
  });

  it("П-4.3, ревью № 7: runDeadline — ошибки входа те же, что у контролёра (нечитаемое время, срок не по форме); пустой прогон — от начала", () => {
    const x = rec(5, { stream: "monitor", ref: "GET /v1/shops" });
    expect(runDeadline([], started, W)).toBe(T0 + W);
    expect(runDeadline([x], started, W)).toBe(T0 + 5 + W);
    expect(() => runDeadline([{ ...x, at: "вчера" }], started, W)).toThrow(ControlInputError);
    expect(() => runDeadline([x], new Date(NaN), W)).toThrow(ControlInputError);
    expect(() => runDeadline([x], started, -1)).toThrow(ControlInputError);
    expect(() => runDeadline([x], started, NaN)).toThrow(ControlInputError);
  });

  it("срок по умолчанию — не меньше окна перестановки событий Платформы (event_reorder_window_ms, Н-12) с запасом (Р-1386 п. 4)", () => {
    // Окно — из параметров установленного стенда, не литералом (как версия Платформы, З8): читаются только данные.
    const params = JSON.parse(readFileSync(new URL("../../node_modules/agentic-ps-platform/config/params.stand.json", import.meta.url), "utf8")) as { event_reorder_window_ms: number };
    const window = params.event_reorder_window_ms;
    expect(Number.isInteger(window) && window > 0).toBe(true);
    expect(DEFAULT_WAIT_MS).toBeGreaterThanOrEqual(2 * window);
    const list = full(P1);
    expect(control(P1, list, { now: new Date(end(list) + window), startedAt: started }).state).toBe("waiting");
  });

  it("П-1: сюжет, который нарочно молчит дольше умолчания, не краснеет посреди правильного прогона — срок берётся из паспорта", () => {
    // Найдено репетицией показа на Mac 24.12.2026, замером живого стенда, а не рассуждением: сюжет 10 ждёт конца срока
    // поручения (EXPIRY_SEC = 180 с) без единой записи, и при умолчании в 15 с экран «Контроль» с 15-й по 180-ю секунду
    // показывал зрителю rejected 19/21 — «не сошлось» двумя красными пунктами, — хотя прогон шёл правильно и дал в конце 21/21.
    const p10 = PASSPORTS.find((p) => p.no === 10)!;
    // Паспорт называет только запись, которая паузу НАЧИНАЕТ; величину срока задаёт стенд (`expirySec`: 180 с на показе, 6 с в
    // живом тесте). Две прежние редакции были неверны, и обе ошибки названы: число 240 000 мс в паспорте уронило живой тест
    // сюжета 10 в CI (`А-10`), а признак «сюжет ждёт» продлевал срок и после последней записи, из-за чего зритель не увидел бы
    // зелёного в конце (ревью чата 17:17, `А-5`) — обе ниже измерены, а не упомянуты.
    expect(p10.expiryPause).toEqual({ from: "expiry.wait", until: "expiry.attempt" });
    expect(PASSPORTS.filter((p) => p.expiryPause !== undefined).map((p) => p.no)).toEqual([10]);

    const expiryWaitMs = EXPIRY_SEC * 1000; // как его передаёт стенд
    const half = Math.max(1, Math.ceil(p10.expect.length / 2));
    const before = p10.expect.slice(0, half).flatMap((e, i) => Array.from({ length: e.times ?? 1 }, (_, k) => rec(10 * i + k + 1, e.match)));
    // Пауза идёт: запись о её начале есть, записи о конце ещё нет. Нарочно добавлено служебное чтение мандата ПОСЛЕ записи о
    // начале — ровно то, из-за чего первая редакция правки не работала вживую (она требовала, чтобы начало было последним).
    const pausing = [...before, rec(900, { stream: "scenario", ref: "expiry.wait" }), rec(901, { stream: "monitor", ref: "GET /pao/v1/mandates/{mandate_id}" })];
    const quiet = end(pausing) + DEFAULT_WAIT_MS + 1000; // тишина дольше умолчания, но короче срока сюжета

    // (1) В середине паузы — «ждёт», ни один пункт не назван непринятым.
    const mid = control(p10, pausing, { now: new Date(quiet), startedAt: started, expiryWaitMs });
    expect(mid.state).toBe("waiting");
    expect(mid.items.every((i) => i.state !== "rejected")).toBe(true);

    // (2) Тот же миг без срока от стенда (как было до правки) назывался «не сошлось»: случай меряет причину, а не совпадение.
    expect(control(p10, pausing, { now: new Date(quiet), startedAt: started, waitMs: DEFAULT_WAIT_MS }).state).toBe("rejected");

    // (3) Попытка после срока пришла — пауза кончилась, и зелёное наступает через обычные 15 с, а не через срок стенда.
    // Это ровно то, что продлённый на весь прогон срок сломал бы: зритель не увидел бы зелёного ещё минуты.
    // Полный прогон по паспорту (каждый пункт нужное число раз, в порядке паспорта), а пауза — записью посередине: дублировать
    // пункты нельзя, иначе сработает «слишком много» и случай покраснел бы не по той причине.
    // Пауза закрыта записью `until` — той самой, которой сюжет её и закрывает вживую.
    const done = [...full(p10), rec(900, { stream: "scenario", ref: "expiry.wait" }), rec(2000, { stream: "scenario", ref: "expiry.attempt" })];
    const after = control(p10, done, { now: new Date(end(done) + DEFAULT_WAIT_MS + 1), startedAt: started, expiryWaitMs });
    expect(after.state).toBe("accepted");
    expect(after.items.filter((i) => i.state !== "accepted")).toEqual([]);

    // (4) Попытка после срока так и не пришла — прогон закрывается отказом, а не ждёт вечно.
    const never = control(p10, pausing, { now: new Date(end(pausing) + expiryWaitMs + 1), startedAt: started, expiryWaitMs });
    expect(never.state).toBe("rejected");

    // (5) Срок от стенда не продлевает прочие сюжеты: у них названной паузы нет.
    const one = full(P1).slice(0, 1);
    expect(control(P1, one, { now: new Date(end(one) + DEFAULT_WAIT_MS + 1000), startedAt: started, expiryWaitMs }).state).toBe("rejected");
  });
});
