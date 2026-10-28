import { test, expect } from "@playwright/test";
import path from "node:path";
import { goToPage, tapWord } from "./helpers";

test.beforeEach(async ({ page }) => { await page.route("**/api/books**", route => route.fulfill({ status: 503, json: { configured: false } })); });

test("PDF word lookup, themes, vertical progress and offline reopening work without a vocabulary notebook", async ({ page, context }) => {
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  await page.goto("/"); await expect(page.locator("html")).toHaveAttribute("data-offline-ready", "true", { timeout: 90000 });
  await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  const popup = await tapWord(page, "universally"); await expect(popup).toContainText("By everyone or in all cases");
  await expect(popup.getByRole("group", { name: "Word actions" }).getByRole("button")).toHaveCount(1);
  await expect(popup.getByRole("button", { name: "Save word", exact: true })).toHaveCount(0); await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Reading settings" }).click();
  await page.getByRole("button", { name: "Nightfall", exact: true }).click(); await page.keyboard.press("Escape");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await goToPage(page, 2); await expect(page.locator(".page-location>span")).toHaveText("2 / 3");
  await context.setOffline(true); await page.reload(); await expect(page.locator(".page-location>span")).toHaveText("2 / 3");
  const definition = await tapWord(page, "Single"); await expect(definition).toContainText("WordNet"); await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Reading settings" }).click(); await page.getByRole("button", { name: "Clear all local data" }).click(); await page.getByRole("button", { name: "Clear all data", exact: true }).click();
  await expect(page.getByRole("heading", { name: "A space for your next favorite." })).toBeVisible(); expect(errors).toEqual([]);
});

test("online meanings are explicit, stay in the popup and reopen offline", async ({ page, context }) => {
  let calls = 0;
  await page.route("https://api.dictionaryapi.dev/**", route => { calls++; return route.fulfill({ json: [{ word: "doomscrolling", sourceUrls: ["https://en.wiktionary.org/wiki/doomscrolling"], meanings: [{ partOfSpeech: "noun", definitions: [{ definition: "Continually reading distressing news online." }] }] }] }); });
  await page.goto("/"); await expect(page.locator("html")).toHaveAttribute("data-offline-ready", "true", { timeout: 90000 });
  await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  await page.getByRole("button", { name: "Reading settings", exact: true }).click(); await page.getByLabel("Look up a word").fill("doomscrolling"); await page.getByRole("button", { name: "Find meaning" }).click();
  let popup=page.getByRole("dialog", { name: "Meaning of doomscrolling", exact: true }); await expect(popup).toContainText("Meaning not available offline"); expect(calls).toBe(0);
  await popup.getByRole("button", { name: "Search online", exact: true }).click(); await expect(popup).toContainText("Continually reading distressing news"); expect(calls).toBe(1); await page.keyboard.press("Escape");
  await context.setOffline(true); await page.reload();
  await page.getByRole("button", { name: "Reading settings", exact: true }).click(); await page.getByLabel("Look up a word").fill("doomscrolling"); await page.getByRole("button", { name: "Find meaning" }).click();
  popup=page.getByRole("dialog", { name: "Meaning of doomscrolling", exact: true }); await expect(popup).toContainText("Continually reading distressing news"); expect(calls).toBe(1);
});

test("dictionary upgrades preserve the PDF and restore missing offline words", async ({ page, context }) => {
  await page.goto("/"); await expect(page.locator("html")).toHaveAttribute("data-offline-ready", "true", { timeout: 90000 });
  await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  await expect(page.locator('[data-book-page="1"] .pdf-page-stage')).toHaveAttribute("data-rendered", "true");
  const id = await page.evaluate(async () => {
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open("novelnest");r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    const id=await new Promise<string>(resolve=>{const r=db.transaction("state").objectStore("state").get("active-book");r.onsuccess=()=>resolve(r.result);});
    await new Promise<void>((resolve,reject)=>{const tx=db.transaction(["state","dictionary"],"readwrite");tx.objectStore("state").put({version:"old-dictionary",count:1},"dictionary-ready");for(const key of ["b","c","e","_forms"]){tx.objectStore("dictionary").delete(key);tx.objectStore("state").put("old","shard-"+key);}tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});db.close();return id;
  });
  await page.reload(); await page.getByRole("button", { name: "Reading settings" }).click();
  await expect(page.getByText("199,817 offline dictionary entries")).toBeVisible({ timeout:90000 }); await page.keyboard.press("Escape"); await context.setOffline(true);
  for(const word of ["babbling","transmitted","commanded","economy","went","children","constructor"]){await page.getByRole("button", { name: "Reading settings", exact: true }).click(); await page.getByLabel("Look up a word").fill(word);await page.getByRole("button",{name:"Find meaning"}).click();await expect(page.getByRole("dialog")).toContainText("WordNet");await page.keyboard.press("Escape");}
  const saved=await page.evaluate(async()=>{const db=await new Promise<IDBDatabase>(resolve=>{const r=indexedDB.open("novelnest");r.onsuccess=()=>resolve(r.result);});const id=await new Promise<string>(resolve=>{const r=db.transaction("state").objectStore("state").get("active-book");r.onsuccess=()=>resolve(r.result);});db.close();return id;});expect(saved).toBe(id);
});
