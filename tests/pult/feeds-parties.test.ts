// Д16, К4: участники шага в хронике пульта — «кто → кому», «подписал», «проверил».
import { describe, expect, it } from "vitest";
import { plainParties } from "../../src/pult/feeds.js";
import { CALL_PARTIES, EVENT_PARTIES } from "../../src/dashboards/parties.js";

describe("участники шага в хронике (Д16, К4)", () => {
  it("«кто → кому» — первые два участника по ходу операции, остальные остаются отдельно", () => {
    const p = plainParties("POST /v1/shops/{shop_id}/orders/{order_id}/payment")!;
    expect(p.from).toBe("АГ");
    expect(p.to).toBe("ТР");
    expect(p.rest).toEqual(["ЭК"]);
    expect(p.signedBy).toEqual(["АГ"]);
    expect(p.checkedBy).toEqual(["ТР"]);
    expect(p.note?.ru).toBe("агент подписал пакет агентской оплаты");
  });

  it("цепочка из четырёх: в стрелку идут только два звена, прочие участники не склеиваются в передачу", () => {
    // КЛ → ЭМ → ПС → АГ по таблице; стрелка показывает КЛ → ЭМ, остальные — участники, а не звенья передачи
    const p = plainParties("POST /participants/v1/mandates/{mandate_id}/revoke")!;
    expect(p.from).toBe("КЛ");
    expect(p.to).toBe("ЭМ");
    expect(p.rest).toEqual(["ПС", "АГ"]);
    expect(p.signedBy).toEqual(["ЭМ"]);
  });

  it("событие ленты: Платформа → агент, подписала Платформа, проверил агент", () => {
    const p = plainParties("operation.settled")!;
    expect(p.from).toBe("ПС");
    expect(p.to).toBe("АГ");
    expect(p.rest).toEqual(["ЭМ", "ЭК", "ТР"]);
    expect(p.signedBy).toEqual(["ПС"]);
    expect(p.checkedBy).toEqual(["АГ"]);
  });

  it("маршрут без подписи показывает пустые списки, а не отсутствие полей: «подписи нет» — это факт стенда", () => {
    for (const what of ["GET /v1/shops", "GET /v1/shops/{shop_id}/catalog"]) {
      const p = plainParties(what)!;
      expect(p.signedBy, what).toEqual([]);
      expect(p.checkedBy, what).toEqual([]);
    }
    const adp = plainParties("POST /adp/v1/decide")!;
    expect(adp.signedBy).toEqual([]);
    expect(adp.checkedBy).toEqual(["ПС"]);
    expect(adp.note?.ru).toMatch(/mTLS/);
  });

  it("запись без маршрута участников не даёт: шаг сюжета и строка журнала агента", () => {
    expect(plainParties("intent.created")).toBeUndefined();
    expect(plainParties("decision.allow")).toBeUndefined();
  });

  it("у каждого маршрута и события хроника собирается: отправитель есть всегда", () => {
    for (const what of [...Object.keys(CALL_PARTIES), ...Object.keys(EVENT_PARTIES)]) {
      const p = plainParties(what);
      expect(p, what).toBeDefined();
      expect(p!.from, what).not.toBe(undefined);
      // подписавший и проверивший — подмножество участников шага (вместе со стрелкой)
      const all = [p!.from, ...(p!.to === undefined ? [] : [p!.to]), ...p!.rest];
      for (const c of [...p!.signedBy, ...p!.checkedBy]) expect(all, `${what}: ${c}`).toContain(c);
    }
  });
});
