// Г5.2а: страницы для человека — перечнем одного места (`VIEWER_PAGES`). Поводом был свой же пропуск: экран «Контроль»
// существовал, на нём зритель читает рассказ о случае, а `npm run demo` его адрес не печатал — показ, которого не найти,
// показом не является.
//
// Тест держит обе стороны и обе — измерением, а не словами:
//   каждая страница перечня **отдаётся сервером** (`case "<путь>":` в разборе адресов) и **названа в выводе** (вывод
//   строится перебором этого же перечня, а не руками);
//   у каждой подписи есть слова на двух языках в словаре вывода;
//   страницы для человека, которую сервер отдаёт, а перечень не знает, быть не должно — обратная сторона.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LANGS, MESSAGES } from "../../src/demo/i18n.js";
import { VIEWER_PAGES } from "../../src/demo/server.js";

const SERVER = readFileSync("src/demo/server.ts", "utf8");
const MAIN = readFileSync("src/demo/main.ts", "utf8");

describe("Г5.2а: страницы для человека — перечнем одного места", () => {
  it("перечень не пуст и несёт экран «Контроль» — тот, на котором читают рассказ", () => {
    expect(VIEWER_PAGES.length).toBeGreaterThan(3);
    expect(VIEWER_PAGES.map((p) => p.path)).toContain("/dash/control");
  });

  it("каждая страница перечня отдаётся сервером", () => {
    for (const p of VIEWER_PAGES) expect(SERVER, p.path).toContain(`case "${p.path}":`);
  });

  it("вывод `npm run demo` строится перебором перечня, а не рукописными строками", () => {
    expect(MAIN).toContain("VIEWER_PAGES.map(");
    // Рукописной строки страницы в выводе не осталось ни одной: иначе забытая страница снова не покраснела бы.
    for (const p of VIEWER_PAGES) expect(MAIN, p.path).not.toContain(`row("${p.label}"`);
  });

  it("у каждой подписи есть слова на двух языках", () => {
    // Языки — перечнем источника, а не парой строк здесь: появится третий, и проверка пойдёт по нему сама.
    for (const p of VIEWER_PAGES) {
      for (const lang of LANGS) {
        const words = MESSAGES[lang][p.label];
        expect(words, `${p.label} / ${lang}`).toBeDefined();
        expect(words, `${p.label} / ${lang}`).not.toBe("");
      }
    }
  });

  it("страницы для человека, которую сервер отдаёт, а перечень не знает, нет", () => {
    // Страницы человека — те, что сервер отдаёт как HTML; служебные пути (`.js`, `.css`, `/events`, выгрузки) не они.
    const served = [...SERVER.matchAll(/case "([^"]+)":\s*\n\s*return send\(res, 200, "text\/html/g)].map((m) => m[1]!);
    expect(served.length).toBeGreaterThan(0);
    const known = new Set(VIEWER_PAGES.map((p) => p.path));
    for (const path of served) expect(known, `страница ${path} вне перечня VIEWER_PAGES`).toContain(path);
  });
});
