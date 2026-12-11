// Г3.1а (находка подъёма тега стенда до v0.51.0): форма ссылки клиента — из источника (Р-1723), и она привязана к стенду
// **измерением**, а не объявлением (Р-1730). С Платформы v0.50.0 (переход п. 3) ПИ-8 принимает только
// `bank:<код участника банка>:prn_…`; прежняя форма `pr_demo` отвергается 400 `REQUEST_INVALID` ещё до записи лимитов —
// именно на ней и встали 17 проверок драйвера нарушителя и сюжеты 3 и 5.
//
// Красная фикстура остаётся в тестах: случай «прежняя форма» показывает, что проверка настоящая, а не зелёная по
// построению. Код участника банка ни в одной строке файла не написан — он берётся у стенда.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { demoPrincipal, DEMO_PRINCIPAL_PART } from "../../src/demo/stand.js";
import { startDemo, type Demo } from "../../src/demo/run.js";

// Набор лимитов — той же формы, что ставит сюжет 3 (`#setLimits`): сумма минимальными единицами и валюта рядом.
const LIMITS = { per_operation: 100_000, currency: "RUB" };

// Версии записи лимитов здесь свои и начинаются не с 1: счётчик сюжета 3 (`DemoScenarios.#limitsVersion`) стартует с 0,
// и если в этот файл когда-нибудь добавят сюжет, его первая запись с версией 1 была бы отвергнута как устаревшая.
// Проверка станет красной, а не молча «пройдёт» — но лучше не наступать: ревью Г3.1а № 8.
const V1 = 101;
const V2 = 102;

describe("ссылка клиента банка стенда — форма из источника (Г3.1а)", () => {
  let demo: Demo;
  beforeAll(async () => {
    demo = await startDemo();
  }, 60_000);
  afterAll(async () => {
    await demo?.close();
  });

  it("ссылка сюжетов собрана по коду участника **этого** стенда, а не литералом", () => {
    const code = demo.stand.stand.issuer.participant_code;
    expect(code).not.toBe("");
    expect(demo.scenarios.principalRef).toBe(demoPrincipal(code));
    // Формулу ссылки руками здесь не повторяем (иначе сверка была бы двух рукописей между собой): ссылка **разбирается**
    // так же, как разбирает Платформа, — код банка берётся до **последнего** `:prn_`, и он равен коду стенда.
    const i = demo.scenarios.principalRef.lastIndexOf(":prn_");
    expect(demo.scenarios.principalRef.slice(0, i)).toBe(`bank:${code}`);
    expect(demo.scenarios.principalRef.slice(i + 1)).toBe(DEMO_PRINCIPAL_PART);
  });

  it("ПИ-8 принимает собранную ссылку и отдаёт по ней запись лимитов", async () => {
    const ref = demo.scenarios.principalRef;
    const put = await demo.stand.stand.issuer.setLimits(ref, LIMITS, V1);
    expect(put.statusCode).toBe(200);
    const got = await demo.stand.stand.issuer.getLimits(ref);
    expect(got.statusCode).toBe(200);
    expect(JSON.stringify(got.body)).toContain("per_operation");
    // Прибраться: лимит клиента дальше по прогону не нужен.
    expect((await demo.stand.stand.issuer.setLimits(ref, {}, V2)).statusCode).toBe(200);
  });

  it("прежняя форма ссылки (`prn_` без кода банка) отвергается ПИ-8 — проверка настоящая", async () => {
    const r = await demo.stand.stand.issuer.setLimits("pr_demo", LIMITS, V1);
    expect(r.statusCode).toBe(400);
    expect(r.body).toMatchObject({ code: "REQUEST_INVALID" });
  });
});
