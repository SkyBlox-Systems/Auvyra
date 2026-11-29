"use client";

import { useEffect, useState } from "react";

/** Minutes until the top of the hour, when the demo resets. */
const minutesLeft = () => Math.max(1, 60 - new Date().getUTCMinutes());

/** On every page of the demo: what it is, and when it goes back to how it started. */
export function DemoBanner() {
  const [minutes, setMinutes] = useState(minutesLeft);
  useEffect(() => {
    const timer = setInterval(() => setMinutes(minutesLeft()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <p role="status" className="border-b border-primary/40 bg-primary/15 px-4 py-2 text-center text-sm font-medium text-foreground">
      This is the Auvyra demo. Anything you change goes back to how it was in{" "}
      <span suppressHydrationWarning>{minutes === 1 ? "1 minute" : `${minutes} minutes`}</span>.
    </p>
  );
}
