"use client";

import { useEffect, useState } from "react";

// عداد حي للوقت من بداية المؤقت
export function Elapsed({ since }: { since: string }) {
  const start = new Date(since).getTime();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - start) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return <b className="num" suppressHydrationWarning>{h ? `${h}:` : ""}{p(m)}:{p(sec)}</b>;
}
