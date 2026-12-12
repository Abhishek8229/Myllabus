import type { ReactNode } from "react";

/** Browser chrome from the Stageshow kit (kit/window.tsx): grey lights and a centred address pill. */
export function BrowserWindow({
  url,
  children,
}: {
  url: string;
  children: ReactNode;
}) {
  return (
    <div className="ss-window">
      <div className="ss-window__bar">
        <span className="ss-window__lights">
          <span className="ss-window__dot" />
          <span className="ss-window__dot" />
          <span className="ss-window__dot" />
        </span>
        <span className="ss-window__url">{url}</span>
        <span />
      </div>
      <div className="ss-window__body">{children}</div>
    </div>
  );
}
