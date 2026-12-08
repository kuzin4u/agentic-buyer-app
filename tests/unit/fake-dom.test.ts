// П-2.1а (ревью № 4): подменённый DOM не даёт ложно-зелёных тестов — неподдержанный селектор даёт ошибку, событие со
// снятого с дерева узла до document не всплывает; поддержанные селекторы находят то, что надо.
import { describe, expect, it } from "vitest";
import { FakeEvent, fromHtml } from "../support/fake-dom.js";

const doc = () =>
  fromHtml(`<!doctype html><html><body><div id="a" class="x y" data-card="C1"><span class="cur" aria-current="location">t</span><input type="text"></div></body></html>`);

describe("подменённый DOM (tests/support/fake-dom.ts)", () => {
  it("неподдержанный селектор — ошибка безусловная, а не совпадение: левое звено может не найтись", () => {
    const d = doc();
    // `tr + tr` и `a + b` — разобранный случай 08.12 (ревью #issuecomment-7511600563): слева `tr` и `a` в этой
    // разметке нет вовсе. Пока части проверялись «по ходу» поиска, `flatMap` на опустевшем наборе дальше никого не
    // звал, и `+` не проверялся — селектор молча давал `null`, то есть тест с ним не краснел бы никогда.
    for (const bad of ["div > span", "a + b", "a ~ b", "tr + tr", "div + span", "input:checked", ""]) {
      expect(() => d.querySelector(bad), bad).toThrow(/селектор не поддержан/);
      expect(() => d.querySelectorAll(bad), bad).toThrow(/селектор не поддержан/);
    }
    // Пробел в `matches` — ошибка и дальше: принадлежность предку по одному узлу не проверяется.
    expect(() => d.getElementById("a")!.matches("div span")).toThrow(/селектор не поддержан/);
    expect(() => d.getElementById("a")!.closest("div span")).toThrow(/селектор не поддержан/);
  });

  it("поддержанный потомок и `#id`: `#a` — тот же узел, что getElementById; `div span` — SPAN", () => {
    const d = doc();
    const a = d.getElementById("a")!;
    expect(d.querySelector("#a")).toBe(a);
    expect(d.querySelectorAll("#a")).toEqual([a]);
    expect(d.querySelector("div span")!.tagName).toBe("SPAN");
    expect(d.querySelectorAll("div span").map((x) => x.tagName)).toEqual(["SPAN"]);
    expect(d.querySelectorAll("div span.cur")).toEqual([d.querySelector("span")]);
    // Левое звено не нашлось — пустой набор, а не ошибка: поддержанные части, нечего искать.
    expect(d.querySelectorAll("table tr")).toEqual([]);
  });

  it("поддержанные: тег, класс, атрибут, атрибут со значением, :not, список; getElementById; dataset", () => {
    const d = doc();
    const a = d.getElementById("a")!;
    expect(a.tagName).toBe("DIV");
    expect(d.querySelector(".x.y")).toBe(a);
    expect(d.querySelector("[data-card='C1']")).toBe(a);
    expect(d.querySelector("span[aria-current='location']")!.textContent).toBe("t");
    expect(d.querySelectorAll("input, span").map((x) => x.tagName)).toEqual(["SPAN", "INPUT"]);
    expect(d.querySelector("div:not(.z)")).toBe(a);
    expect(d.querySelector("div:not(.x)")).toBeNull();
    expect(a.dataset.card).toBe("C1");
    expect(d.querySelector("input")!.closest("[data-card]")).toBe(a);
  });

  it("select.value — только из списка option (вне списка — пусто, как в браузере); без выбора — первый option (ревью П-2.3 № 10)", () => {
    const d = fromHtml(`<!doctype html><html><body><select id="s"><option value="">все</option><option value="M1">M1</option></select></body></html>`);
    const s = d.getElementById("s")!;
    expect(s.value).toBe("");
    s.value = "M1";
    expect(s.value).toBe("M1");
    s.value = "НЕТ-ТАКОГО";
    expect(s.value).toBe("");
  });

  it("событие со снятого узла до document не всплывает; с узла в документе — всплывает", () => {
    const d = doc();
    let atDoc = 0;
    d.addEventListener("click", () => atDoc++);
    const span = d.querySelector("span")!;
    span.click();
    expect(atDoc).toBe(1);
    span.parentNode!.removeChild(span);
    span.dispatchEvent(new FakeEvent("click", { bubbles: true }));
    expect(atDoc).toBe(1);
  });
});
