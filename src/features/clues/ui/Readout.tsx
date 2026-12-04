import { CircleHelp, Crosshair, Check, TriangleAlert } from "lucide-react";
import type { Room } from "@/shared/types";
import { hintFor } from "../lib/hints";
interface Props {
  room: Room;
  hints: number;
  ready: boolean;
  collected: boolean;
  quality: number;
  holdLegal: boolean;
  onScan: () => void;
  onHint: () => void;
}
export function Readout({
  room,
  hints,
  ready,
  collected,
  quality,
  holdLegal,
  onScan,
  onHint,
}: Props) {
  const hint = hintFor(room, hints);
  const canScan = ready && holdLegal;
  const status = collected
    ? "已收录"
    : !ready
      ? "未校合"
      : holdLegal
        ? "可辨识"
        : "接触非法";
  return (
    <section className="control-section readout">
      <div className="section-heading">
        <h2>
          <Crosshair size={17} /> 隐藏信息
        </h2>
        <span className={!collected && ready && !holdLegal ? "readout-warn" : ""}>{status}</span>
      </div>
      <div className="meter">
        <meter min="0" max="100" value={quality} aria-label="校合度" />
        <output>{quality}%</output>
      </div>
      {ready && !holdLegal && !collected && (
        <p className="contact-blocked" role="alert">
          <TriangleAlert size={14} /> 滤片当前姿态穿入夹具或接触不合法，先松开/调整到合法接触状态再采证。
        </p>
      )}
      <div className="scan-actions">
        <button
          className="scan-button"
          onClick={onScan}
          disabled={collected || !canScan}
          title={!holdLegal && ready ? "接触状态不合法，无法采证" : undefined}
        >
          {collected ? <Check size={16} /> : <Crosshair size={16} />}{" "}
          {collected ? "采证完成" : "采集印记"}
        </button>
        <button
          className="icon-button"
          onClick={onHint}
          title="查看提示"
          aria-label="查看提示"
          disabled={hints >= 3}
        >
          <CircleHelp size={20} />
        </button>
      </div>
      {hint && (
        <p className="hint" role="status">
          {hint}
        </p>
      )}
    </section>
  );
}
