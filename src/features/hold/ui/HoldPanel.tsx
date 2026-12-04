import { useMemo, useState } from "react";
import {
  GripVertical,
  Hand,
  Check,
  X,
  Play,
  ChevronDown,
  Activity,
  TriangleAlert,
} from "lucide-react";
import type { HoldSnapshot } from "../../../shared/types";
import {
  runGestureChecks,
  type GestureCheck,
} from "../model/gestures";
import { SIDE_LABEL, describeSnapshot } from "../model/session";

function StatusDot({ tone }: { tone: "ok" | "warn" | "idle" }) {
  return <i className={`hold-dot hold-dot-${tone}`} />;
}

export function HoldHud({ hold }: { hold: HoldSnapshot }) {
  const clampText = hold.clamp.constrained
    ? "夹具受夹"
    : hold.clamp.reason === "touching"
      ? "边缘接触"
      : "夹具自由";
  const slip = hold.grips
    .filter((g) => g.state === "sliding")
    .map((g) => `${SIDE_LABEL[g.side]}滑移${Math.round(g.slipMag)}`);
  return (
    <div className="hold-hud" aria-live="polite">
      <span className="hold-hud-title">
        <Hand size={13} /> 双触持片
      </span>
      <span className={hold.gripCount === 2 ? "hold-hud-strong" : ""}>
        {hold.gripCount === 0 ? "未触片" : `${hold.gripCount} 指接触`}
      </span>
      <span className={hold.clamp.constrained ? "hold-hud-warn" : ""}>
        <GripVertical size={12} /> {clampText}
      </span>
      {slip.length > 0 && <span className="hold-hud-warn">{slip.join(" · ")}</span>}
      {!hold.legal && <span className="hold-hud-bad">接触非法·禁止采证</span>}
    </div>
  );
}

function GripRow({ grip }: { grip: HoldSnapshot["grips"][number] }) {
  const sliding = grip.state === "sliding";
  return (
    <li className={`grip-row ${sliding ? "is-slip" : "is-grip"}`}>
      <div className="grip-head">
        <span className="grip-side">{SIDE_LABEL[grip.side]}</span>
        <span className={`grip-state ${sliding ? "state-slip" : "state-grip"}`}>
          {sliding ? <TriangleAlert size={12} /> : <Check size={12} />}
          {sliding ? `滑移 ${Math.round(grip.slipMag)}` : "咬住材料点"}
        </span>
      </div>
      <div className="grip-meta">
        材料点 ({grip.local.x.toFixed(0)}, {grip.local.y.toFixed(0)}) · 指位 (
        {grip.target.x.toFixed(0)}, {grip.target.y.toFixed(0)}) · 实跟 (
        {grip.world.x.toFixed(0)}, {grip.world.y.toFixed(0)})
      </div>
      <div className="slip-bar">
        <i style={{ width: `${Math.min(100, (grip.slipMag / 60) * 100)}%` }} />
      </div>
    </li>
  );
}

function GestureReport({ check }: { check: GestureCheck }) {
  return (
    <details className={`gesture-check ${check.passed ? "is-pass" : "is-fail"}`}>
      <summary>
        <span className="gesture-name">
          {check.passed ? <Check size={14} /> : <X size={14} />}
          {check.name}
        </span>
        <ChevronDown size={14} className="gesture-chevron" />
      </summary>
      <p className="gesture-brief">{check.brief}</p>
      <ul className="assert-list">
        {check.assertions.map((a) => (
          <li key={a.label} className={a.ok ? "assert-ok" : "assert-fail"}>
            <span className="assert-mark">{a.ok ? <Check size={13} /> : <X size={13} />}</span>
            <div>
              <strong>{a.label}</strong>
              <small>{a.detail}</small>
            </div>
          </li>
        ))}
      </ul>
      <details className="trace-details">
        <summary>结算轨迹（{check.steps.length} 步 · 按实际顺序）</summary>
        <ol className="step-log">
          {check.steps.map((s) => (
            <li key={s.seq} className={`step-row step-${s.kind}`}>
              <span className="step-seq">#{s.seq}</span>
              <span className="step-title">{s.title}</span>
              <span className="step-meta">
                {s.clampReason === "clamped" && <em className="tag-clamp">受夹</em>}
                {s.clampReason === "touching" && <em className="tag-touch">接触</em>}
                {s.slips.map((x) => (
                  <em key={x.id} className={x.mag > 3 ? "tag-slip" : "tag-grip"}>
                    {SIDE_LABEL[x.side]}
                    {x.mag > 3 ? `滑${x.mag}` : "咬"}
                  </em>
                ))}
              </span>
            </li>
          ))}
        </ol>
      </details>
    </details>
  );
}

export function HoldPanel({ hold }: { hold: HoldSnapshot }) {
  const [reports, setReports] = useState<GestureCheck[]>(() => runGestureChecks());
  const [running, setRunning] = useState(false);
  const summary = useMemo(() => describeSnapshot(hold), [hold]);
  const run = () => {
    setRunning(true);
    // 让按钮状态先渲染，再执行纯函数核对（脚本很小，同步即可）。
    window.setTimeout(() => {
      setReports(runGestureChecks());
      setRunning(false);
    }, 30);
  };
  const allPass = reports.every((r) => r.passed);
  return (
    <section className="control-section hold-panel">
      <div className="section-heading">
        <h2>
          <Hand size={17} /> 双触持片
        </h2>
        <span className={hold.legal ? "hold-legal" : "hold-illegal"}>
          <StatusDot tone={hold.legal ? "ok" : "warn"} />
          {hold.legal ? "接触合法" : "接触非法"}
        </span>
      </div>

      <p className="hold-summary" aria-live="polite">
        <Activity size={13} /> {summary}
      </p>

      <ul className="grip-list">
        {hold.grips.length === 0 && (
          <li className="grip-empty">在滤片上按下一指拖动；第二指落下即双触，可边转边移。</li>
        )}
        {hold.grips.map((g) => (
          <GripRow key={g.id} grip={g} />
        ))}
      </ul>

      <div className={`clamp-status clamp-${hold.clamp.reason}`}>
        <GripVertical size={15} />
        <div>
          <strong>
            边缘夹具：
            {hold.clamp.constrained ? "实际受夹（约束沿边滑移）" : hold.clamp.reason === "touching" ? "规定边缘接触" : "未接触·不约束"}
          </strong>
          <small>{hold.clamp.note}</small>
          {hold.clamp.point && (
            <small className="clamp-coord">
              接触点 ({hold.clamp.point.x.toFixed(0)}, {hold.clamp.point.y.toFixed(0)}) · 穿透{" "}
              {hold.clamp.penetration.toFixed(1)}
            </small>
          )}
        </div>
      </div>

      {hold.log.length > 0 && (
        <details className="live-log" open>
          <summary>连续结算反馈（最近 {hold.log.length} 条）</summary>
          <ol className="step-log live">
            {hold.log.slice(0, 8).map((s) => (
              <li key={`${s.seq}-${s.t}`} className={`step-row step-${s.kind}`}>
                <span className="step-seq">#{s.seq}</span>
                <span className="step-title">{s.note}</span>
              </li>
            ))}
          </ol>
        </details>
      )}

      <div className="gesture-run">
        <button type="button" className="gesture-run-button" onClick={run} disabled={running}>
          <Play size={14} /> {running ? "结算中…" : "核对两种快速手势"}
        </button>
        <span className={allPass ? "gesture-all-pass" : "gesture-all-fail"}>
          {allPass ? "两种手势顺序结算均通过" : "存在未通过断言"}
        </span>
      </div>
      <div className="gesture-reports">
        {reports.map((r) => (
          <GestureReport key={r.id} check={r} />
        ))}
      </div>
      <p className="verify-note">
        同一套结算引擎由 <code>npm run verify</code> 无头复跑：先松左指 / 先压近夹具，同刻重叠先解除抬起指。
      </p>
    </section>
  );
}
