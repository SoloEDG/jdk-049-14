/* 浏览器冒烟：vite dev（http://localhost:5173）下校验面板核对结果、
 * 真实鼠标拖拽（拖拽中采样）与合成双指事件的连续反馈，并截图。 */
import { chromium } from "playwright";

const BASE = process.env.BASE ?? "http://localhost:5173";
const pageErrors = [];
const badResponses = [];
const browser = await chromium.launch({
  headless: true,
  executablePath: chromium.executablePath(),
  args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", (err) => pageErrors.push(err.message));
page.on("response", (res) => {
  if (res.status() >= 400 && !res.url().includes("favicon")) {
    badResponses.push(`${res.status()} ${res.url()}`);
  }
});

let failures = 0;
const check = (label, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
};

await page.goto(BASE, { waitUntil: "networkidle" });
await page.waitForSelector("canvas", { timeout: 10000 });
await page.waitForFunction(
  () => document.body.innerText.includes("两种手势顺序结算均通过"),
  { timeout: 10000 },
);
const passCards = await page.locator(".gesture-check.is-pass").count();
const failCards = await page.locator(".gesture-check.is-fail").count();
const assertOk = await page.locator(".assert-ok").count();
const assertFail = await page.locator(".assert-fail").count();
check("两种手势核对卡片全部通过", passCards === 2 && failCards === 0, `pass=${passCards} fail=${failCards}`);
check("10 条断言全部 OK", assertOk === 10 && assertFail === 0, `ok=${assertOk} bad=${assertFail}`);

await page.click(".gesture-run-button");
await page.waitForTimeout(150);
check("点击核对按钮后仍全部通过", (await page.locator(".gesture-check.is-pass").count()) === 2);

await page.screenshot({ path: "/tmp/app-initial.png", fullPage: true });
await page.locator(".stage").screenshot({ path: "/tmp/stage-initial.png" });

// ---- 真实鼠标单指拖拽（在抬起前采样连续反馈）----
const box = await page.locator("canvas").boundingBox();
const scale = box.width / 960;
const sx = (wx) => box.x + wx * scale;
const sy = (wy) => box.y + wy * scale;
await page.mouse.move(sx(560), sy(260));
await page.mouse.down();
for (let i = 1; i <= 10; i += 1) {
  await page.mouse.move(sx(560 + ((470 - 560) * i) / 10), sy(260 + ((300 - 260) * i) / 10), { steps: 2 });
  await page.waitForTimeout(16);
}
await page.waitForTimeout(120);
const hudMid = await page.locator(".hold-hud").innerText();
const gripRowsMid = await page.locator(".grip-row").count();
await page.locator(".stage").screenshot({ path: "/tmp/stage-mouse-drag.png" });
check(
  "鼠标拖拽中产生持片反馈",
  /1 指接触/.test(hudMid) || gripRowsMid >= 1,
  `rows=${gripRowsMid} hud=${hudMid.replace(/\s+/g, " ").trim()}`,
);
await page.mouse.up();
await page.waitForTimeout(150);
const hudAfterUp = await page.locator(".hold-hud").innerText();
check("鼠标抬起后接触解除", /未触片/.test(hudAfterUp), hudAfterUp.replace(/\s+/g, " ").trim());

// ---- 合成双触（两个 PointerEvent），房间 0 初始姿态 (575,252,12°) ----
await page.reload({ waitUntil: "networkidle" });
await page.waitForSelector("canvas");
await page.waitForTimeout(400);
const dispatch = (pid, type, wx, wy, buttons = 1) =>
  page.evaluate(
    ({ pid, type, wx, wy, buttons }) => {
      const c = document.querySelector("canvas");
      const r = c.getBoundingClientRect();
      const s = r.width / 960;
      c.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: pid,
          pointerType: "touch",
          clientX: r.left + wx * s,
          clientY: r.top + wy * s,
          button: 0,
          buttons: type === "pointerup" ? 0 : buttons,
          isPrimary: pid === 11,
        }),
      );
    },
    { pid, type, wx, wy, buttons },
  );
const P0 = { x: 575, y: 252, a: 12 };
const fwd = (lx, ly) => {
  const r = (P0.a * Math.PI) / 180;
  const c = Math.cos(r), s = Math.sin(r);
  return { x: P0.x + c * lx - s * ly, y: P0.y + s * lx + c * ly };
};
const L0 = fwd(-150, -40);
const R0 = fwd(150, 60);
await dispatch(11, "pointerdown", L0.x, L0.y);
await dispatch(12, "pointerdown", R0.x, R0.y);
await page.waitForTimeout(150);
check("双指按下出现两条接触记录", (await page.locator(".grip-row").count()) === 2);

// 双指协调施压（朝夹具方向的小步快速移动），产生滑移/受夹反馈。
for (let i = 1; i <= 8; i += 1) {
  await dispatch(11, "pointermove", L0.x - 14 * i, L0.y + 6 * i);
  await dispatch(12, "pointermove", R0.x + 10 * i, R0.y - 4 * i);
  await page.waitForTimeout(20);
}
await page.waitForTimeout(200);
const hud3 = await page.locator(".hold-hud").innerText();
const slipRows = await page.locator(".grip-row.is-slip").count();
check(
  "双指运动给出滑移或夹具反馈",
  slipRows >= 1 || /夹具受夹|边缘接触/.test(hud3),
  `slipRows=${slipRows} hud=${hud3.replace(/\s+/g, " ").trim()}`,
);
await page.locator(".stage").screenshot({ path: "/tmp/stage-dual.png" });
await page.screenshot({ path: "/tmp/app-dual.png", fullPage: true });

// 抬起左指：右指继续抓住同一材料点并重新结算。
await dispatch(11, "pointerup", L0.x - 120, L0.y + 60, 0);
await page.waitForTimeout(250);
const gripRows3 = await page.locator(".grip-row").count();
const hud4 = await page.locator(".hold-hud").innerText();
check("松左后仅剩右指接触", gripRows3 === 1 && /1 指接触/.test(hud4), `rows=${gripRows3} hud=${hud4.replace(/\s+/g, " ").trim()}`);
await page.locator(".stage").screenshot({ path: "/tmp/stage-after-release.png" });
await dispatch(12, "pointerup", R0.x + 80, R0.y - 40, 0);
await page.waitForTimeout(200);
check("双指抬起后回到未触片", /未触片/.test(await page.locator(".hold-hud").innerText()));

check("浏览器无页面错误/异常响应", pageErrors.length === 0 && badResponses.length === 0,
  [...pageErrors, ...badResponses].slice(0, 5).join(" | ") || "clean");
await browser.close();
console.log(failures === 0 ? "BROWSER SMOKE OK" : `BROWSER SMOKE FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
