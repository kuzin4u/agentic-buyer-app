// Д16, К3: полоса участников на карточке доски «Ход» и в заголовке колонки стадии.
//
// Проверяется показ, а не замысел: что полоса берётся у последней ключевой записи, что действующий участник выделен
// ровно один и он есть среди участников, и что там, где маршрута нет, полосы нет — а не пустая.
import { describe, expect, it } from "vitest";
import type { Interpretation, Role, TxIds } from "../../src/dashboards/interpret.js";
import { boardView, BOARD_COLUMNS, COLUMN_PARTIES } from "../../src/pult/board.js";
import { PARTY_CODES } from "../../src/dashboards/parties.js";
import { buildTxModel } from "../../src/pult/tx.js";

let seq = 0;
const at = (n: number) => new Date(Date.UTC(2026, 11, 23, 12, 0, n)).toISOString();
function rec(stream: Interpretation["stream"], ref: string, ids: TxIds, o: Partial<Pick<Interpretation, "stage" | "level" | "source" | "actor">> = {}): Interpretation {
  const n = ++seq;
  return {
    seq: n,
    at: at(n),
    stream,
    ref,
    level: o.level ?? "key",
    stage: o.stage ?? "payment",
    actor: o.actor ?? ("agent" as Role),
    emulated: false,
    kind: "norm",
    phrase: { ru: `ру ${ref}`, en: `en ${ref}` },
    ...(Object.keys(ids).length > 0 && { ids }),
    ...(o.source !== undefined && { source: o.source }),
  };
}
const view = (items: Interpretation[]) => boardView(buildTxModel(items), items);

describe("полоса участников на доске «Ход» (Д16, К3)", () => {
  it("карточка несёт участников последней ключевой записи, действующий — один и из их числа", () => {
    const ids: TxIds = { mandate_id: "mdt-1", order_id: "ord-1" };
    const cards = view([
      rec("monitor", "POST /pao/v1/mandates", { mandate_id: "mdt-1" }, { stage: "mandate" }),
      rec("monitor", "POST /v1/shops/{shop_id}/orders/{order_id}/payment", ids, { stage: "payment" }),
    ]).cards;
    const card = cards.find((c) => c.parties !== undefined);
    expect(card, "хотя бы одна карточка с полосой").toBeDefined();
    // последняя ключевая запись — оплата у торговца: АГ → ТР → ЭК
    expect(card!.parties!.parties).toEqual(["АГ", "ТР", "ЭК"]);
    expect(card!.parties!.acting).toBe("АГ");
    expect(card!.parties!.signedBy).toEqual(["АГ"]);
    expect(card!.parties!.checkedBy).toEqual(["ТР"]);
  });

  it("действующий участник всегда среди участников шага, и роль записи с ним согласована", () => {
    // Стадия берётся та же, что у маршрута в `CALLS`: карточка доски строится по модели транзакций, и запись о мандате со
    // стадией оплаты модель бы в карточку не сложила — проверялась бы сборка модели, а не полоса участников.
    const cases: readonly { ref: string; actor: Role; acting: string; stage: Interpretation["stage"] }[] = [
      { ref: "POST /pao/v1/mandates", actor: "agent", acting: "АГ", stage: "mandate" },
      { ref: "POST /participants/v1/mandates/{mandate_id}/sign", actor: "client", acting: "КЛ", stage: "mandate" },
      { ref: "PUT /participants/v1/principals/{principal_ref}/limits", actor: "bank", acting: "ЭМ", stage: "payment" },
      { ref: "POST /participants/v1/merchants/{merchant_id}/payments", actor: "merchant", acting: "ЭК", stage: "payment" },
      { ref: "POST /adp/v1/decide", actor: "platform", acting: "ПС", stage: "payment" },
    ];
    for (const c of cases) {
      // Шаг `intent.*` обязателен: без него поручение в модель транзакций не попадает (`isIntentStep`, tx.ts), и мерилась
      // бы сборка модели, а не полоса участников. Маршрут идёт следом, поэтому он и есть последняя ключевая запись.
      const cards = view([
        rec("scenario", "intent.created", { mandate_id: `m-${c.acting}` }, { stage: "mandate" }),
        rec("monitor", c.ref, { mandate_id: `m-${c.acting}` }, { actor: c.actor, stage: c.stage }),
      ]).cards;
      const band = cards.find((x) => x.parties !== undefined)?.parties;
      expect(band, c.ref).toBeDefined();
      expect(band!.acting, c.ref).toBe(c.acting);
      expect(band!.parties, c.ref).toContain(band!.acting);
    }
  });

  it("действующий — первый по ходу операции, а не первый в списке кодов роли (дефект К3, найден прогоном)", () => {
    // На этом маршруте обращение делает эквайрер: участники `ЭК → ПС`, торговец третий. Прежняя редакция шла по списку
    // кодов `LEGACY_ROLE_HINT.merchant` = [ТР, ЭК] и выделяла ТР — то есть зависела от того, как они перечислены.
    const cards = view([
      rec("scenario", "intent.created", { mandate_id: "m-ord" }, { stage: "mandate" }),
      rec("monitor", "POST /participants/v1/merchants/{merchant_id}/payments", { mandate_id: "m-ord" }, { actor: "merchant" }),
    ]).cards;
    const band = cards.find((c) => c.parties !== undefined)!.parties!;
    expect(band.parties).toEqual(["ЭК", "ПС", "ТР"]);
    expect(band.acting).toBe("ЭК");
    expect(band.parties.indexOf(band.acting!)).toBe(0);
  });

  it("у записи без маршрута полосы нет — пустую не рисуем", () => {
    const cards = view([rec("scenario", "step.buy", { mandate_id: "mdt-2" })]).cards;
    for (const c of cards) expect(c.parties).toBeUndefined();
  });

  it("заголовок колонки стадии несёт участников всех её маршрутов, порядок — как в модели ролей", () => {
    for (const col of BOARD_COLUMNS) {
      const codes = COLUMN_PARTIES[col];
      expect(codes, col).toBeDefined();
      // порядок — подпоследовательность общего порядка ролей: заголовки не переставляют роли между собой
      expect([...codes], col).toEqual(PARTY_CODES.filter((c) => codes.includes(c)));
      for (const c of codes) expect(PARTY_CODES, `${col}: ${c}`).toContain(c);
    }
    // «Поручение» — мандат: агент, Платформа, реестродержатель, клиент и эмитент (подпись клиента в приложении банка)
    expect(COLUMN_PARTIES.mandate).toEqual(["РД", "КЛ", "АГ", "ПС", "ЭМ"]);
    // «Оплата» — самая людная колонка: тут и торговец, и оба банка
    for (const c of ["АГ", "ПС", "ЭМ", "ЭК", "ТР"]) expect(COLUMN_PARTIES.pay, "pay").toContain(c);
    // «После операции» и «Завершены» на стенде пусты (Р-1426): пустой список, а не отсутствие ключа
    expect(COLUMN_PARTIES.post).toEqual([]);
    expect(COLUMN_PARTIES.done).toEqual([]);
  });

  it("ИЗ не появляется ни в одной колонке: в нынешних маршрутах он не участвует", () => {
    for (const col of BOARD_COLUMNS) expect(COLUMN_PARTIES[col], col).not.toContain("ИЗ");
  });
});
