import { test, expect, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { readFile } from "node:fs/promises";
import path from "node:path";

async function wordPoint(page: Page, word: string) {
  const paragraph = page.locator(".reading-content p").filter({ hasText: word }).first();
  await paragraph.scrollIntoViewIfNeeded();
  return paragraph.evaluate((el, target) => {
    const node = el.firstChild!; const start = node.textContent!.indexOf(target);
    const range = document.createRange(); range.setStart(node, start); range.setEnd(node, start + target.length);
    const rect = range.getClientRects()[0]; return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, word);
}
async function tapWord(page: Page, word: string) {
  const point = await wordPoint(page, word);
  await page.mouse.click(point.x, point.y);
  return page.getByRole("dialog", { name: `Meaning of ${word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "")}`, exact: true });
}

test("a PDF, word meanings, custom vocabulary, progress, and offline reopening work together", async ({ page, context }) => {
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "My library." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Ready for offline" })).toBeVisible({ timeout: 90000 });
  await page.screenshot({ path: "artifacts/library-desktop.png", fullPage: true });
  await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  await expect(page).toHaveURL(/\/reader\/$/);
  await expect(page.locator(".reading-content")).toContainText("universally acknowledged");
  let popup = await tapWord(page, "universally");
  await expect(popup).toContainText("By everyone or in all cases.");
  await expect(popup).toContainText("ROMAN URDU");
  const anchorBounds = await page.locator(".reading-content p").first().boundingBox();
  const popupBounds = await popup.boundingBox();
  expect(popupBounds!.x).toBeGreaterThanOrEqual(0); expect(popupBounds!.x + popupBounds!.width).toBeLessThanOrEqual(1440);
  expect(popupBounds!.y).toBeLessThan(anchorBounds!.y + anchorBounds!.height);
  await popup.getByRole("button", { name: "Save word", exact: true }).click();
  await expect(popup.getByRole("button", { name: "Word saved" })).toBeDisabled();
  await page.screenshot({ path: "artifacts/reader-definition.png", fullPage: false });
  await page.keyboard.press("Escape"); await expect(popup).not.toBeVisible();
  popup = await tapWord(page, "universally"); await expect(popup).toContainText("By everyone"); await page.keyboard.press("Escape");
  popup = await tapWord(page, "acknowledged,"); await expect(popup.getByRole("heading")).toHaveText("acknowledged"); await page.keyboard.press("Escape");
  // A word outside the curated examples confirms the full dataset was imported.
  popup = await tapWord(page, "possession"); await expect(popup).toContainText("WordNet"); await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Reading settings" }).click();
  await page.getByRole("button", { name: "Nightfall" }).click();
  await page.getByLabel("Text size").fill("24");
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator(".reading-content")).toHaveCSS("font-size", "24px");
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.locator(".page-location>span")).toHaveText("2 / 3");
  await page.reload(); await expect(page.locator(".page-location>span")).toHaveText("2 / 3");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  // No network is available for the remaining reading, lookup, and route changes.
  await context.setOffline(true); await page.reload();
  await expect(page.locator(".reading-content")).toContainText("Michaelmas");
  await page.getByLabel("Look up a word").fill("quizzlenestword"); await page.getByRole("button", { name: "Find meaning" }).click();
  popup = page.getByRole("dialog", { name: "Meaning of quizzlenestword" });
  await expect(popup).toContainText("Meaning not available offline");
  await popup.getByRole("button", { name: "Add your meaning" }).click();
  await page.getByLabel("English definition").fill("A made-up word for a cozy reading corner.");
  await page.getByLabel("Roman Urdu meaning").fill("Parhne ka pur-sukoon kona.");
  await page.getByLabel("Personal note").fill("My first custom entry.");
  await page.getByRole("button", { name: "Save meaning & word" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Find meaning" }).click();
  popup = page.getByRole("dialog", { name: "Meaning of quizzlenestword" });
  await expect(popup).toContainText("Parhne ka pur-sukoon kona.");
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Open vocabulary" }).click();
  await expect(page.getByRole("heading", { name: "quizzlenestword", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit quizzlenestword" }).click();
  await page.getByLabel("Personal note").fill("Edited offline."); await page.getByRole("button", { name: "Save meaning & word" }).click();
  await expect(page.getByText("Edited offline.", { exact: true })).toBeVisible();
  await page.getByLabel("Search vocabulary").fill("universally"); await expect(page.locator(".word-card")).toHaveCount(1);
  await page.getByLabel("Search vocabulary").fill("");
  const downloadEvent = page.waitForEvent("download"); await page.getByRole("button", { name: "Export JSON" }).click();
  const download = await downloadEvent; const file = await download.path(); const exported = JSON.parse(await readFile(file!, "utf8")); expect(exported.words).toHaveLength(2);
  await page.locator(".sidebar").getByRole("link", { name: "My library" }).click();
  await expect(page.getByRole("button", { name: "Reading offline" })).toBeVisible();
  await page.getByRole("link", { name: "Continue reading" }).click();
  await expect(page.locator(".page-location>span")).toHaveText("2 / 3");
  await context.setOffline(false);
  // Corrupted and scanned replacements leave the existing novel untouched.
  await page.getByRole("link", { name: "Back to library" }).click();
  await page.getByLabel("Choose a novel PDF").setInputFiles({ name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 broken") });
  await page.getByRole("button", { name: "Replace novel", exact: true }).last().click();
  await expect(page.getByRole("heading", { name: "We couldn’t open that novel" })).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(page.locator(".book-details").getByRole("heading", { name: "Pride and Prejudice", exact: true })).toBeVisible();
  const scan = await PDFDocument.create(); scan.addPage();
  await page.getByLabel("Choose a novel PDF").setInputFiles({ name: "scan.pdf", mimeType: "application/pdf", buffer: Buffer.from(await scan.save()) });
  await page.getByRole("button", { name: "Replace novel", exact: true }).last().click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("scanned PDF"); await page.getByRole("button", { name: "Close dialog" }).click();
  await page.locator(".sidebar").getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Clear all local data" }).click(); await page.getByRole("button", { name: "Clear all data", exact: true }).click();
  await expect(page.getByRole("heading", { name: "A space for your next favorite." })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(errors).toEqual([]);
});

test.describe("a phone reading corner", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  test("holding and repeated taps use the definition popup without native selection, while swipes scroll", async ({ page, context }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Ready for offline" })).toBeVisible({ timeout: 90000 });
    await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
    const point = await wordPoint(page, "universally");
    const session = await context.newCDPSession(page);
    const popup = page.getByRole("dialog", { name: "Meaning of universally", exact: true });
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    // The definition must open while the finger is still down, before any click.
    await expect(popup).toContainText("By everyone");
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(popup).toContainText("By everyone");
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("");
    expect(await page.evaluate(() => CSS.highlights.has("reader-word"))).toBe(true);
    await page.screenshot({ path: "artifacts/reader-mobile-hold.png" });
    await page.keyboard.press("Escape");
    for (let i = 0; i < 3; i++) {
      await page.touchscreen.tap(point.x, point.y);
      await expect(popup).toContainText("By everyone");
    }
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("");
    await page.keyboard.press("Escape");
    await page.mouse.dblclick(point.x, point.y);
    await expect(popup).toContainText("By everyone");
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("");
    await page.keyboard.press("Escape");
    const prevented = await page.locator(".reading-content").evaluate((el, p) => {
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y });
      el.dispatchEvent(event); return event.defaultPrevented;
    }, point);
    expect(prevented).toBe(true);
    await expect(popup).toContainText("By everyone");
    await page.keyboard.press("Escape");
    expect(await page.evaluate(() => CSS.highlights.has("reader-word"))).toBe(false);
    const scrollBefore = await page.evaluate(() => window.scrollY);
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    for (let i = 1; i <= 6; i++) {
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: point.x, y: point.y - i * 18 }] });
    }
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrollBefore + 30);
    // Waiting beyond the hold delay catches a stale timer after pointercancel.
    await page.waitForTimeout(600);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("");
    await session.detach();
  });
  test("mobile layout and an edge-positioned definition stay within the screen", async ({ page }) => {
    await page.goto("/"); await expect(page.getByRole("button", { name: "Ready for offline" })).toBeVisible({ timeout:90000 });
    await expect(page.getByRole("button", { name: "Upload your novel", exact:true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await page.screenshot({ path:"artifacts/library-mobile.png", fullPage:true });
    await page.getByRole("button", { name:"Try a little reading first" }).click();
    await expect(page.locator(".reading-content")).toContainText("universally acknowledged");
    const popup=await tapWord(page,"universally"); await expect(popup).toContainText("By everyone");
    const bounds=await popup.boundingBox(); expect(bounds!.x).toBeGreaterThanOrEqual(0);expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(390);expect(bounds!.y).toBeGreaterThanOrEqual(0);expect(bounds!.y+bounds!.height).toBeLessThanOrEqual(844);
    await page.screenshot({path:"artifacts/reader-mobile.png",fullPage:false});
    await page.keyboard.press("Escape");
    await page.getByRole("button",{name:"Reading settings"}).click();await page.getByRole("button",{name:"Baby pink",exact:true}).click();
    await expect(page.getByRole("button",{name:"Baby pink",exact:true})).toHaveAttribute("aria-pressed","true");
    await page.screenshot({path:"artifacts/settings-baby-pink-mobile.png"});
    await page.getByRole("button",{name:"Close dialog"}).click();await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme","pink");
    await expect(page.locator(".reading-paper")).toHaveCSS("background-color","rgb(255, 255, 255)");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await tapWord(page,"universally");await page.screenshot({path:"artifacts/reader-baby-pink-mobile.png"});await page.keyboard.press("Escape");
    await page.getByRole("button",{name:"Reading settings"}).click();await page.getByRole("button",{name:"Warm paper"}).click();await page.getByRole("button",{name:"Close dialog"}).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme","sepia");
    await page.getByRole("button",{name:"Go to page"}).click();await page.getByRole("spinbutton").fill("3");await page.getByRole("button",{name:"Go",exact:true}).click();
    await expect(page.locator(".page-location>span")).toHaveText("3 / 3");await expect(page.getByRole("button",{name:"Next page"})).toBeDisabled();
  });
});

test("dictionary upgrades preserve reading data and resolve the reported words offline", async ({ page, context }) => {
  let externalRequests=0;
  page.on("request",r=>{if(r.url().startsWith("https://api.dictionaryapi.dev/")||r.url().includes("/api/meaning"))externalRequests++;});
  await page.goto("/");await expect(page.getByRole("button",{name:"Ready for offline"})).toBeVisible({timeout:90000});
  await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  const popup=await tapWord(page,"universally");await popup.getByRole("button",{name:"Save word",exact:true}).click();await page.keyboard.press("Escape");
  await page.getByRole("button",{name:"Next page"}).click();await expect(page.locator(".page-location>span")).toHaveText("2 / 3");
  // Simulate a previously installed dictionary with the known gaps, keeping the
  // real PDF, reading position, and vocabulary created through the UI.
  const bookId=await page.evaluate(async()=>{
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open("novelnest",1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    const book=await new Promise<{id:string}>((resolve,reject)=>{const r=db.transaction("state").objectStore("state").get("novel");r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    await new Promise<void>((resolve,reject)=>{const tx=db.transaction(["state","dictionary"],"readwrite");tx.objectStore("state").put({version:"webster-418eaa909665",count:85948},"dictionary-ready");for(const letter of ["b","c","e","t","_forms"]){tx.objectStore("dictionary").delete(letter);tx.objectStore("state").put("legacy",`shard-${letter}`);}tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});db.close();return book.id;
  });
  await page.reload();await expect(page.locator(".page-location>span")).toHaveText("2 / 3");
  await page.getByRole("button",{name:"Reading settings"}).click();await expect(page.getByText("199,817 offline dictionary entries")).toBeVisible({timeout:90000});await page.getByRole("button",{name:"Close dialog"}).click();
  await context.setOffline(true);
  for(const word of ["babbling","transmitted","commanded","economy","Babbling!","cried","went","children","constructor"]){
    await page.getByLabel("Look up a word").fill(word);await page.getByRole("button",{name:"Find meaning"}).click();
    const definition=page.getByRole("dialog");await expect(definition).toContainText("WordNet");await expect(definition).not.toContainText("Meaning not available");
    if(word==="went")await expect(definition).toContainText("From “go”");await page.keyboard.press("Escape");
  }
  expect(externalRequests).toBe(0);
  const persistedId=await page.evaluate(async()=>{const db=await new Promise<IDBDatabase>(resolve=>{const r=indexedDB.open("novelnest",1);r.onsuccess=()=>resolve(r.result);});return new Promise<string>(resolve=>{const r=db.transaction("state").objectStore("state").get("novel");r.onsuccess=()=>{db.close();resolve(r.result.id);};});});expect(persistedId).toBe(bookId);
  await page.getByRole("link",{name:"Open vocabulary"}).click();await expect(page.getByRole("heading",{name:"universally",exact:true})).toBeVisible();
});

test("Search online stays in the popup, runs only on request, and caches results offline", async ({ page, context })=>{
  const calls:string[]=[];
  await page.route("https://api.dictionaryapi.dev/**",async route=>{
    const word=decodeURIComponent(new URL(route.request().url()).pathname.split("/").at(-1)!);calls.push(`dictionary:${word}`);
    if(word==="doomscrolling")return route.fulfill({json:[{word,license:{name:"CC BY-SA 3.0",url:"https://creativecommons.org/licenses/by-sa/3.0/"},sourceUrls:["https://en.wiktionary.org/wiki/doomscrolling"],meanings:[{partOfSpeech:"noun",definitions:[{definition:"Continually reading distressing news online."}]}]}]});
    return route.fulfill({status:404,json:{title:"No Definitions Found"}});
  });
  await page.route("**/api/meaning",async route=>{
    const {word}=route.request().postDataJSON();calls.push(`gemini:${word}`);
    if(word==="novelnestlimitword")return route.fulfill({status:429,json:{error:"Gemini’s usage limit has been reached. Try later or add your own meaning."}});
    return route.fulfill({json:{found:true,word,definition:"A quiet imaginary reading corner.",romanUrdu:"Parhne ka pur-sukoon kona.",source:"Gemini AI"}});
  });
  await page.goto("/");await expect(page.getByRole("button",{name:"Ready for offline"})).toBeVisible({timeout:90000});
  await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  const lookup=async(word:string)=>{await page.getByLabel("Look up a word").fill(word);await page.getByRole("button",{name:"Find meaning"}).click();return page.getByRole("dialog");};
  let popup=await lookup("doomscrolling");await expect(popup).toContainText("Meaning not available offline");await expect(popup.getByRole("button",{name:"Search online",exact:true})).toBeEnabled();expect(calls).toEqual([]);
  await page.screenshot({path:"artifacts/search-online-button.png"});
  const readerUrl=page.url();await popup.getByRole("button",{name:"Search online",exact:true}).click();await expect(popup).toContainText("Continually reading distressing news online.");await expect(popup.getByRole("link",{name:"CC BY-SA 3.0"})).toBeVisible();expect(page.url()).toBe(readerUrl);expect(context.pages()).toHaveLength(1);await page.keyboard.press("Escape");expect(calls).toEqual(["dictionary:doomscrolling"]);
  await page.setViewportSize({width:390,height:844});
  popup=await lookup("novelnestaiword");await expect(popup).toContainText("Meaning not available offline");expect(calls).toHaveLength(1);await popup.getByRole("button",{name:"Search online",exact:true}).click();await expect(popup).toContainText("Parhne ka pur-sukoon kona.");await expect(popup).toContainText("AI explanation");
  const bounds=await popup.boundingBox();expect(bounds!.x).toBeGreaterThanOrEqual(0);expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(390);expect(bounds!.y+bounds!.height).toBeLessThanOrEqual(844);await page.screenshot({path:"artifacts/search-online-result-mobile.png"});expect(page.url()).toBe(readerUrl);expect(context.pages()).toHaveLength(1);
  await page.keyboard.press("Escape");expect(calls).toEqual(["dictionary:doomscrolling","dictionary:novelnestaiword","gemini:novelnestaiword"]);
  await context.setOffline(true);await page.reload();
  popup=await lookup("novelnestaiword");await expect(popup).toContainText("Parhne ka pur-sukoon kona.");await expect(popup).toContainText("saved for offline");await page.keyboard.press("Escape");
  popup=await lookup("doomscrolling");await expect(popup).toContainText("Continually reading distressing news online.");await page.keyboard.press("Escape");expect(calls).toHaveLength(3);
  await context.setOffline(false);
  await page.getByRole("button",{name:"Reading settings"}).click();await page.getByRole("checkbox",{name:"Online dictionary fallback"}).uncheck();await page.getByRole("button",{name:"Close dialog"}).click();
  popup=await lookup("novelnestdisabledword");await expect(popup).toContainText("Meaning not available offline");await expect(popup.getByRole("button",{name:"Search online",exact:true})).toBeDisabled();await page.keyboard.press("Escape");expect(calls).toHaveLength(3);
  await page.getByRole("button",{name:"Reading settings"}).click();await page.getByRole("checkbox",{name:"Online dictionary fallback"}).check();await page.getByRole("button",{name:"Close dialog"}).click();
  popup=await lookup("novelnestlimitword");await popup.getByRole("button",{name:"Search online",exact:true}).click();await expect(popup).toContainText("Gemini’s usage limit");await expect(popup.getByRole("button",{name:"Add your meaning"})).toBeEnabled();await expect(popup.getByRole("button",{name:"Search online",exact:true})).toBeEnabled();await page.keyboard.press("Escape");
});
