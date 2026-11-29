"use client";

import { Skeleton } from "@auvyra/ui";
import dynamic from "next/dynamic";

/** Client-only: TipTap needs the DOM, and dates display in the browser's time zone. */
export const ContentFormLoader = dynamic(() => import("./content-form").then((module) => module.ContentForm), {
  ssr: false,
  loading: () => <Skeleton className="h-96 rounded-lg" />,
});
