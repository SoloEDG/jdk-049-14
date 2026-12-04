/* 双触持片 + 夹具结算 的无头核对脚本。
 * 运行：npm run verify （由 esbuild 打包后用 node 执行，避免 TS 扩展名解析问题）。
 * 退出码非 0 表示有断言失败。 */
import {
  runGestureChecks,
  runLegalityGateCheck,
  runRigidNoScaleCheck,
  runTieOrderCheck,
} from "../src/features/hold/model/gestures";
import { viewport, toWorld } from "../src/shared/space";

let failures = 0;
let passes = 0;

function reportAssertion(label: string, ok: boolean, detail: string, indent = "  ") {
  if (ok) passes += 1;
  else failures += 1;
  console.log(`${indent}${ok ? "PASS" : "FAIL"}  ${label}`);
  console.log(`${indent}       ${detail}`);
}

console.log("============================================================");
console.log(" 双触持片 · 夹具接触/滑移 · 快速手势顺序结算核对");
console.log("============================================================");

const checks = runGestureChecks();
for (const check of checks) {
  console.log(`\n■ ${check.name}`);
  console.log(`  ${check.brief}`);
  for (const a of check.assertions) reportAssertion(a.label, a.ok, a.detail);
  console.log(`  --- 结算轨迹（${check.steps.length} 步，按实际发生顺序）---`);
  for (const s of check.steps) {
    const slip = s.slips.length ? s.slips.map((x) => `${x.side}=${x.mag}`).join(" ") : "-";
    console.log(
      `  #${String(s.seq).padStart(2)} t=${String(s.t).padStart(3)} ${s.kind.padEnd(4)} ` +
        `ord=${s.order}${s.reordered ? "!" : " "} pose=(${s.pose.x.toFixed(0)},${s.pose.y.toFixed(0)},${s.pose.angle.toFixed(1)}°) ` +
        `g=${s.gripCount} clamp=${s.clampReason.padEnd(7)} slip=[${slip}] legal=${s.legal}`,
    );
  }
  console.log(`  终态姿态: (${check.finalPose.x.toFixed(1)}, ${check.finalPose.y.toFixed(1)}, ${check.finalPose.angle.toFixed(1)}°)  => ${check.passed ? "手势核对通过" : "手势核对失败"}`);
}

console.log("\n■ 同刻重叠排序规则（独立微核对）");
const tie = runTieOrderCheck();
reportAssertion(tie.label, tie.ok, tie.detail);

console.log("\n■ 刚性不变量（相对指距不得缩放玻璃）");
const rigid = runRigidNoScaleCheck();
reportAssertion(rigid.label, rigid.ok, rigid.detail);

console.log("\n■ 合法接触采证门");
const gate = runLegalityGateCheck();
reportAssertion(gate.label, gate.ok, gate.detail);

console.log("\n■ 缩放锚点（围绕真实持片位置）");
{
  const focus = { x: 700, y: 360 };
  const view = viewport(900, 600, 2, focus);
  const atCenter = toWorld({ x: 450, y: 300 }, view);
  const ok = Math.hypot(atCenter.x - focus.x, atCenter.y - focus.y) < 1e-6;
  reportAssertion(
    "zoom=2 时画布中心对应真实持片点",
    ok,
    `焦点 ${focus} → 画布中心反算世界点 (${atCenter.x.toFixed(3)}, ${atCenter.y.toFixed(3)})，scale=${view.scale.toFixed(3)}`,
  );
  const fit = viewport(900, 600, 1);
  const centerWorld = toWorld({ x: 450, y: 300 }, fit);
  const fitOk = Math.abs(centerWorld.x - 480) < 1e-6 && Math.abs(centerWorld.y - 300) < 1e-6;
  reportAssertion("zoom=1 保持整幅世界居中装框", fitOk, `装框中心反算 (${centerWorld.x.toFixed(1)}, ${centerWorld.y.toFixed(1)})`);
  if (!ok) failures += 1;
  if (!fitOk) failures += 1;
}

console.log("\n============================================================");
console.log(` 结果：${passes} 项通过，${failures} 项失败`);
console.log("============================================================");
process.exit(failures === 0 ? 0 : 1);
