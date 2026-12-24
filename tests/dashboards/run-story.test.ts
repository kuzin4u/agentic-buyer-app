// Д15, К8: режим рассказа — любой прогон как связная история.
//
// Проверяется отбор и форма: что слова берутся у ленты, что служебные записи и метка прогона в рассказ не идут, что
// главы не переставляют события во времени и что прогон без паспорта рассказывается, но заявленного итога не получает.
import { describe, expect, it } from "vitest";
import type { Interpretation } from "../../src/dashboards/interpret.js";
import type { Run } from "../../src/dashboards/control.js";
import { chaptersOf, runStories, runStory, RUN_STORY_LABELS, runStoryLabels } from "../../src/dashboards/run-story.js";
import { PASSPORTS } from "../../src/dashboards/passports.js";
import { HOLD_STEP, STOP_RECORD, STOPPED_STATE, UNCONFIRMED_CODE } from "../../src/dashboards/story.js";

let seq = 0;
const at = (n: number) => new Date(Date.UTC(2026, 11, 24, 9, 0, n)).toISOString();
function rec(
  stream: Interpretation["stream"],
  ref: string,
  o: Partial<Pick<Interpretation, "stage" | "level" | "kind" | "source" | "who" | "ids" | "actor" | "emulated">> = {},
): Interpretation {
  const n = ++seq;
  return {
    seq: n,
    at: at(n),
    stream,
    ref,
    level: o.level ?? "key",
    stage: o.stage ?? "payment",
    actor: o.actor ?? "agent",
    emulated: o.emulated ?? false,
    kind: o.kind ?? "norm",
    phrase: { ru: `ру ${ref}`, en: `en ${ref}` },
    ...(o.ids && { ids: o.ids }),
    ...(o.source !== undefined && { source: o.source }),
    ...(o.who && { who: o.who }),
  };
}

const run = (items: readonly Interpretation[], passport?: Run["passport"], clientAuto = false): Run => ({
  name: passport?.name ?? "неизвестный",
  ...(passport && { passport }),
  startSeq: items[0]?.seq ?? 0,
  startedAt: new Date(items[0]?.at ?? at(0)),
  items,
  clientAuto,
});

describe("режим рассказа: любой прогон как история (Д15, К8)", () => {
  it("слова шагов берутся у ленты, своего текста рассказ не пишет", () => {
    const items = [rec("scenario", "cart.created", { stage: "cart" }), rec("monitor", "POST /pao/v1/mandates", { stage: "mandate" })];
    const s = runStory(run(items));
    expect(s.steps.map((x) => x.phrase)).toEqual([
      { ru: "ру cart.created", en: "en cart.created" },
      { ru: "ру POST /pao/v1/mandates", en: "en POST /pao/v1/mandates" },
    ]);
  });

  it("служебные записи и метка прогона в рассказ не идут, но счёт всех записей виден", () => {
    const items = [
      rec("scenario", "run.П01", { stage: "mandate" }),
      rec("monitor", "GET /v1/shops", { stage: "search", level: "detail" }),
      rec("scenario", "cart.created", { stage: "cart" }),
    ];
    const s = runStory(run(items));
    expect(s.steps.map((x) => x.phrase.ru)).toEqual(["ру cart.created"]);
    // в рассказе один шаг из трёх записей — и это сказано числом, а не умолчанием
    expect(s.recordsTotal).toBe(3);
  });

  it("П-1: участники шага — по маршруту целиком, а без маршрута хотя бы действующий по актору записи", () => {
    // Прежняя редакция случая требовала «у шага сюжета маршрута нет — участников тоже» и держала ровно то поведение, которое
    // репетиция показа на Mac 24.12.2026 (`П-1`) замерила как пустоту на экране: без вывода по актору колонка участников пуста
    // у большинства шагов рассказа — 18 из 26 в сюжете 2, 27 из 42 в сюжете 4. Для `Д16` обещано «видны участники», поэтому
    // поведение изменено нарочно, а не тест подогнан под код: по маршруту называются все стороны шага, по актору — только
    // действующий, без домыслов о второй стороне.
    const items = [rec("monitor", "POST /v1/shops/{shop_id}/orders/{order_id}/payment"), rec("scenario", "cart.created", { stage: "cart" })];
    const s = runStory(run(items));
    expect(s.steps[0]!.parties).toEqual(["АГ", "ТР", "ЭК"]);
    expect(s.steps[1]!.parties).toEqual(["АГ"]);
    // Актор, которого нет в подсказке ролей, участников не выдумывает: пусто остаётся пустым.
    const outside = runStory(run([rec("scenario", "cart.created", { stage: "cart", actor: "network" })]));
    expect(outside.steps[0]!.parties).toBeUndefined();
  });

  it("код отказа берётся из разбора интерпретатора, своего разбора кодов в рассказе нет", () => {
    const items = [
      rec("monitor", "POST /pao/v1/credentials", {
        kind: "error",
        who: { code: "MANDATE_EXHAUSTED", status: "found", side: ["platform"], verdict: "expected" },
      }),
    ];
    const s = runStory(run(items));
    expect(s.steps[0]!.code).toBe("MANDATE_EXHAUSTED");
    expect(s.steps[0]!.kind).toBe("error");
  });

  it("заголовок и заявленный итог — из паспорта; без паспорта рассказ идёт, но итога не заявляет", () => {
    const p = PASSPORTS[0]!;
    const known = runStory(run([rec("scenario", "cart.created", { stage: "cart" })], p));
    expect(known.known).toBe(true);
    expect(known.title).toEqual(p.title);
    expect(known.expected).toEqual(p.outcome.text);

    const unknown = runStory(run([rec("scenario", "cart.created", { stage: "cart" })]));
    expect(unknown.known).toBe(false);
    expect(unknown.expected).toBeUndefined();
    // имя метки показывается на обоих языках: выдумывать название нечем, а прятать прогон нельзя — он был
    expect(unknown.title).toEqual({ ru: "неизвестный", en: "неизвестный" });
  });

  it("главы идут по стадиям и не переставляют события: возврат в прежнюю стадию даёт вторую главу, а не склейку", () => {
    const items = [
      rec("scenario", "cart.created", { stage: "cart" }),
      rec("monitor", "POST /v1/shops/{shop_id}/orders/{order_id}/payment", { stage: "payment" }),
      rec("monitor", "POST /pao/v1/mandates/{mandate_id}/relinquish", { stage: "cart" }),
    ];
    const ch = chaptersOf(runStory(run(items)));
    expect(ch.map((c) => c.stage)).toEqual(["cart", "payment", "cart"]);
    expect(ch.map((c) => c.steps.length)).toEqual([1, 1, 1]);
  });

  it("пометка «Авто» переносится в рассказ: зритель должен знать, что за человека отвечала машина", () => {
    const items = [rec("scenario", "cart.created", { stage: "cart" })];
    expect(runStory(run(items, undefined, true)).clientAuto).toBe(true);
    expect(runStory(run(items)).clientAuto).toBe(false);
  });

  it("рассказы всех прогонов идут в порядке прогонов", () => {
    const a = run([rec("scenario", "cart.created", { stage: "cart" })], PASSPORTS[0]!);
    const b = run([rec("scenario", "cart.created", { stage: "cart" })], PASSPORTS[1]!);
    expect(runStories([a, b]).map((s) => s.name)).toEqual([a.name, b.name]);
  });

  it("подписи рассказа есть в словаре на обоих языках — экран своих не придумывает", () => {
    const labels = runStoryLabels();
    for (const k of RUN_STORY_LABELS) {
      expect(labels[k], k).toBeDefined();
      expect(labels[k].ru, k).not.toBe("");
      expect(labels[k].en, k).not.toBe("");
    }
  });

  // Находка 1 ревью `8027215481`: поле `special` — то самое место, которым особый случай входит в общий рассказ, и ради
  // него вариант (а) отличается от (б). Без этих двух случаев вызов `storyOf` из `runStory` можно было убрать, и ничего
  // бы не покраснело.
  it("особый случай ядра входит в рассказ полем special: существенный момент на месте", () => {
    const own = "mdt-special";
    const items = [
      // 1) оплата начата — до неё повисать нечему
      rec("scenario", HOLD_STEP, { stage: "payment", ids: { intent_id: own } }),
      // 2) слово самого ядра: покупка остановлена, итог оплаты ему неизвестен
      rec("console", STOP_RECORD, {
        stage: "outcome",
        ids: { mandate_id: own },
        who: { code: UNCONFIRMED_CODE, status: "found", side: ["agent"], verdict: "owner" },
      }),
    ];
    // `purchaseState` ставит ядро; у фикстуры он задаётся прямо, потому что `isCoreWord` смотрит именно его
    const withState = items.map((x) => (x.ref === STOP_RECORD ? { ...x, purchaseState: STOPPED_STATE } : x)) as Interpretation[];
    const s = runStory(run(withState));
    expect(s.special, "особый случай опознан ядром и попал в рассказ").toBeDefined();
    expect(s.special!.case).toBe("reserve_hanging");
    expect(s.special!.moment.ru, "существенный момент — не пустая строка").not.toBe("");
    expect(s.special!.moment.en).not.toBe("");
  });

  it("на обычном прогоне special нет: приложение не объявляет случай, о котором ядро не говорило", () => {
    const items = [rec("scenario", "cart.created", { stage: "cart", ids: { intent_id: "mdt-ok" } }), rec("monitor", "POST /pao/v1/mandates", { stage: "mandate" })];
    expect(runStory(run(items)).special).toBeUndefined();
  });

  it("прогон без ключевых записей даёт пустой рассказ, а не отсутствие рассказа: прогон был", () => {
    const s = runStory(run([rec("monitor", "GET /v1/shops", { level: "detail" })]));
    expect(s.steps).toEqual([]);
    expect(s.recordsTotal).toBe(1);
    expect(chaptersOf(s)).toEqual([]);
  });

  it("П-1: кухня стенда в рассказ не идёт, но считается; содержательное изображение и служебный шаг остаются", () => {
    // Репетиция показа на Mac 24.12.2026 (`П-1`) замерила строки «Эмулятор клиента: подписал поручение …» и «Эмулятор банка
    // поставил клиенту лимит 75,00 ₽» прямо в рассказе зрителю. Отбор нарочно узкий — и признак изображения, и служебная
    // стадия, — потому что по отдельности каждый неверен, и оба случая ниже это меряют, а не предполагают.
    const items = [
      rec("scenario", "client.signed", { stage: "service", actor: "client", emulated: true }), // кухня: уходит
      rec("monitor", "POST /v1/shops/{shop_id}/orders/{order_id}/payment", { emulated: true }), // изображение, но по делу: остаётся
      rec("scenario", "agent.suspended", { stage: "service", actor: "platform" }), // служебная стадия, не изображение: остаётся
    ];
    const s = runStory(run(items));
    expect(s.steps.map((x) => x.seq)).toEqual([items[1]!.seq, items[2]!.seq]);
    // Невошедшее не пропадает молча: общее число записей прогона прежнее, и показ называет разницу.
    expect(s.recordsTotal).toBe(3);
    expect(s.steps).toHaveLength(2);
  });
});
