"use client";

import dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import type { Desk as DeskComponent } from "./desk";

// The desk is all microphones, files and saved settings: things only a browser has. It is drawn there
// and nowhere else, so it can read what the presenter set up last time before its first frame.
const Desk = dynamic(() => import("./desk").then((module) => module.Desk), {
  ssr: false,
  loading: () => <p className="grid min-h-dvh place-items-center bg-background text-sm text-muted">Getting the desk ready…</p>,
});

export function DeskLoader(props: ComponentProps<typeof DeskComponent>) {
  return <Desk {...props} />;
}
