"use client";

import { cn } from "@auvyra/ui";
import { useEffect, useRef } from "react";
import { usePlayer } from "./player-provider";

const LOWEST_HZ = 40;
const HIGHEST_HZ = 14_000;
/** Music has far less energy in the treble, so the right-hand bars get a boost. */
const TREBLE_BOOST = 0.35;
/** Levels arrive in decibels, so a curve is what separates the beat from the rest. */
const CONTRAST = 2.2;
const FLOOR = 0.03;

/**
 * Fixed values rather than random ones, so the server and browser render the same
 * bars. The negative delays start each bar partway through its cycle.
 */
const BARS = Array.from({ length: 72 }, (_, index) => ({
  id: index,
  height: `${Math.round(30 + Math.abs(Math.sin(index * 0.7) * Math.cos(index * 0.23)) * 70)}%`,
  delay: -((index * 37) % 130) / 100,
  seconds: 0.9 + ((index * 13) % 7) / 10,
}));

/** Splits the spectrum evenly by pitch, which is how we hear it, into a bin range per bar. */
function frequencyBands(analyser: AnalyserNode, count: number): [number, number][] {
  const hzPerBin = analyser.context.sampleRate / analyser.fftSize;
  const step = (HIGHEST_HZ / LOWEST_HZ) ** (1 / count);
  return Array.from({ length: count }, (_, index) => {
    const start = Math.floor((LOWEST_HZ * step ** index) / hzPerBin);
    return [start, Math.max(start + 1, Math.floor((LOWEST_HZ * step ** (index + 1)) / hzPerBin))];
  });
}

/**
 * Follows the music when the stream can be analysed. Otherwise, as on phones, the
 * bars run a looping animation while on air, and stay still when off air.
 */
export function AudioBars({ className }: { className?: string }) {
  const { view, status, analyser, bars: look } = usePlayer();
  const container = useRef<HTMLDivElement>(null);
  const listening = status === "playing";
  const live = listening && analyser !== null;
  const onAir = view?.state === "ok" && view.isOnline;

  useEffect(() => {
    if (!live || !analyser || !container.current) return;
    const bars = [...container.current.children] as HTMLElement[];
    const bands = frequencyBands(analyser, bars.length);
    const levels = new Uint8Array(analyser.frequencyBinCount);
    let frame = 0;

    const draw = () => {
      analyser.getByteFrequencyData(levels);
      bars.forEach((bar, index) => {
        const [start, end] = bands[index] ?? [0, 1];
        const peak = Math.max(...levels.subarray(start, end)) / 255;
        const boosted = peak * (1 + (index / bars.length) * TREBLE_BOOST);
        bar.style.transform = `scaleY(${Math.max(FLOOR, Math.min(1, boosted ** CONTRAST)).toFixed(3)})`;
      });
      frame = requestAnimationFrame(draw);
    };
    draw();

    return () => {
      cancelAnimationFrame(frame);
      for (const bar of bars) bar.style.transform = "";
    };
  }, [live, analyser]);

  return (
    <div ref={container} aria-hidden="true" data-testid="audio-bars" data-mode={live ? "live" : onAir ? "looping" : "still"} className={cn("flex gap-[3px] px-1", look.style === "mirror" ? "items-center" : "items-end", look.style === "thin" && "gap-2", className)}>
      {BARS.map((bar) => (
        <span
          key={bar.id}
          className={cn(
            "min-w-0 flex-1 max-sm:even:hidden",
            look.style === "mirror" ? "rounded-sm" : "rounded-t-sm",
            look.style === "thin" && "max-w-0.5",
            look.color === "accent" ? "bg-secondary" : look.color === "gradient" ? "bg-linear-to-t from-primary to-secondary" : "bg-primary",
            live ? "origin-bottom" : onAir ? "signal-bar" : "origin-bottom scale-y-[0.35]",
            look.style === "mirror" && "origin-center!",
          )}
          style={
            live
              ? { height: "100%" }
              : {
                  height: bar.height,
                  animationDelay: `${bar.delay}s`,
                  // Slower when nobody is listening, so an idle page stays calm.
                  animationDuration: `${listening ? bar.seconds : bar.seconds * 2.2}s`,
                }
          }
        />
      ))}
    </div>
  );
}
