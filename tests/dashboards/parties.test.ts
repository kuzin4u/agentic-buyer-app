// Участники операции (Д16): полнота таблицы и её согласие с маршрутами монитора.
//
// Этот набор проверяет **полноту и форму**, а не замысел: что у каждого маршрута и события есть строка участников, что
// коды ролей — из девяти, что действующий участник шага в этой строке присутствует. Сверку с тем, как стенд ведёт себя
// **на самом деле**, делает отдельный кирпич: таблица — замысел, пульт показывает факт (постановка Д16, конец раздела 2).
import { describe, expect, it } from "vitest";
import { CALLS, EVENTS, ROLES } from "../../src/dashboards/interpret.js";
import { CALL_PARTIES, EVENT_PARTIES, LEGACY_ROLE_HINT, PARTIES, PARTY_CODES, partiesOf, partyDef } from "../../src/dashboards/parties.js";

describe("девять ролей и участники операции (Д16)", () => {
  it("ролей ровно девять, коды и порядок — как в модели v1.3; ИЗ помечен как не участвующий в этом прогоне", () => {
    expect(PARTIES).toHaveLength(9);
    expect(PARTIES.map((p) => p.code)).toEqual([...PARTY_CODES]);
    expect(PARTIES.map((p) => p.code)).toEqual(["РД", "ИЗ", "КЛ", "АГ", "ПС", "ЭМ", "ЭК", "ТР", "УП"]);
    // у каждой роли есть название на обоих языках и цвет; пустых строк нет
    for (const p of PARTIES) {
      expect(p.title.ru, p.code).not.toBe("");
      expect(p.title.en, p.code).not.toBe("");
      expect(p.color, p.code).not.toBe("");
    }
    // единственная роль вне нынешних маршрутов — ИЗ, и это записано признаком, а не комментарием
    expect(PARTIES.filter((p) => p.absent === true).map((p) => p.code)).toEqual(["ИЗ"]);
  });

  it("полнота: у каждого маршрута CALLS и каждого события EVENTS есть строка участников, и лишних строк нет", () => {
    expect(Object.keys(CALL_PARTIES).sort()).toEqual(Object.keys(CALLS).sort());
    expect(Object.keys(EVENT_PARTIES).sort()).toEqual(Object.keys(EVENTS).sort());
    // Счёт — измерением, чтобы рост таблиц был виден: 20 обращений и 14 событий на эту голову. В постановке Д16 строк
    // таблицы участников 21, потому что `GET …/mandates/{id}`, `…/verify` и `…/relinquish` сведены там в одну строку, а
    // в `CALLS` это три ключа, зато `/adp/v1/decide` и `/adp/v1/events` — одна строка постановки и два ключа. Счёт взят
    // по коду, а не по постановке: расходится — значит прав код, а число в тесте называет то, что есть.
    expect(Object.keys(CALLS)).toHaveLength(20);
    expect(Object.keys(EVENTS)).toHaveLength(14);
  });

  it("каждая строка участников ссылается только на девять ролей и не пуста", () => {
    for (const [what, r] of [...Object.entries(CALL_PARTIES), ...Object.entries(EVENT_PARTIES)]) {
      expect(r.parties.length, what).toBeGreaterThan(0);
      for (const c of [...r.parties, ...(r.signedBy ?? []), ...(r.checkedBy ?? [])]) {
        expect(PARTY_CODES, `${what}: ${c}`).toContain(c);
      }
      // подписавший и проверяющий обязаны быть среди участников шага: иначе на экране появится роль, которой в полосе нет
      for (const c of [...(r.signedBy ?? []), ...(r.checkedBy ?? [])]) expect(r.parties, `${what}: ${c}`).toContain(c);
    }
  });

  it("действующий участник маршрута (actor монитора) есть среди участников шага", () => {
    const mismatches: string[] = [];
    for (const [what, rule] of [...Object.entries(CALLS), ...Object.entries(EVENTS)]) {
      const parties = partiesOf(what, Object.hasOwn(EVENTS, what))!.parties;
      const expectedCodes = LEGACY_ROLE_HINT[rule.actor] ?? [];
      // прежняя роль `platform` разделяется на ПС и РД, `bank` — на ЭМ и ЭК, `merchant` — на ТР и ЭК: достаточно, чтобы
      // в полосе был хотя бы один из кодов, на которые она разделяется
      if (!expectedCodes.some((c) => parties.includes(c))) mismatches.push(`${what}: actor=${rule.actor}, участники=${parties.join(",")}`);
    }
    expect(mismatches).toEqual([]);
  });

  it("`network` ролью не считается — это пометка «посторонний отправитель», и среди девяти её нет", () => {
    expect(ROLES).toContain("network");
    expect(Object.hasOwn(LEGACY_ROLE_HINT, "network")).toBe(false);
    expect(PARTIES.some((p) => (p.code as string) === "network")).toBe(false);
  });

  it("неизвестный шаг даёт null, а не пустую полосу: «участники неизвестны» и «участников нет» на экране различимы", () => {
    expect(partiesOf("GET /нет/такого/маршрута", false)).toBeNull();
    expect(partiesOf("нет.такого.события", true)).toBeNull();
    expect(partyDef("ЫЫ")).toBeNull();
    expect(partyDef("АГ")?.title.ru).toBe("агент");
  });

  it("маршруты канала процессинга показаны без подписи обращения — это факт стенда, а не пропуск в таблице", () => {
    for (const what of ["POST /adp/v1/decide", "POST /adp/v1/events"]) {
      const r = CALL_PARTIES[what]!;
      expect(r.signedBy, what).toBeNull();
      expect(r.note?.ru, what).toMatch(/mTLS/);
    }
    // чтение витрин — тоже без подписи, и проверять там нечего
    for (const what of ["GET /v1/shops", "GET /v1/shops/{shop_id}/catalog"]) {
      expect(CALL_PARTIES[what]!.signedBy, what).toBeNull();
      expect(CALL_PARTIES[what]!.checkedBy, what).toBeNull();
    }
  });
});
