import { Bookmark, Check, GripVertical, Hand } from "lucide-react";
import type { Finding } from "@/shared/types";
import { getRoom, rooms } from "../model/rooms";
export function Archive({ findings }: { findings: Finding[] }) {
  return (
    <section className="archive" aria-label="线索档案">
      <div className="section-heading">
        <h2>
          <Bookmark size={16} /> 线索档案
        </h2>
        {findings.length === rooms.length && <span>已通关</span>}
      </div>
      {findings.length === 0 ? (
        <p>尚未收录印记</p>
      ) : (
        <ul>
          {findings.map((f) => (
            <li key={f.roomId} className="archive-item">
              <Check size={14} />
              <div className="archive-text">
                <strong>{f.token}</strong>
                <span>{getRoom(f.roomId).name}</span>
                {f.hold && (
                  <small className="archive-hold" title="采证时留存的夹持姿态">
                    {f.hold.grips.length > 0 && (
                      <Hand size={11} />
                    )}
                    {f.hold.clamp.constrained ? (
                      <>
                        <GripVertical size={11} /> 受夹姿态已留存
                      </>
                    ) : (
                      <>夹持姿态已留存 · 夹具自由</>
                    )}
                  </small>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
