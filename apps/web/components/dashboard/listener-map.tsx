import { geoNaturalEarth1, geoPath, type GeoPermissibleObjects } from "d3-geo";
import { feature } from "topojson-client";
import land from "world-atlas/land-110m.json";
import type { ListenerPlace } from "@/lib/listener-insights";

const WIDTH = 960;
const HEIGHT = 480;

type Atlas = Parameters<typeof feature>[0];
const topology = land as unknown as Atlas;
const outline = feature(topology, topology.objects.land as Atlas["objects"][string]) as unknown as GeoPermissibleObjects;
const projection = geoNaturalEarth1().fitSize([WIDTH, HEIGHT], outline);
// Drawn once: the land does not change between requests.
const landPath = geoPath(projection)(outline) ?? "";

/** A dot for each place people are listening from, sized by how many. Drawn on the server, so the browser gets a plain picture. */
export function ListenerMap({ places }: { places: ListenerPlace[] }) {
  const most = Math.max(1, ...places.map((place) => place.listeners));
  const dots = places.flatMap((place) => {
    const point = projection([place.lon, place.lat]);
    // Area, not radius, carries the number, so twice the listeners looks twice as big.
    return point ? [{ ...place, x: point[0], y: point[1], r: 5 + 11 * Math.sqrt(place.listeners / most) }] : [];
  });
  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`World map with ${dots.length} ${dots.length === 1 ? "place" : "places"} people are listening from. The list beside it has the same numbers.`} className="h-auto w-full">
      <path d={landPath} className="fill-elevated stroke-border" strokeWidth={0.75} />
      {/* Biggest first, so a small town is never hidden under a city. */}
      {dots.map((dot) => (
        <circle key={`${dot.lat},${dot.lon}`} cx={dot.x} cy={dot.y} r={dot.r} className="fill-primary/70 stroke-surface" strokeWidth={2}>
          <title>{`${dot.label}: ${dot.listeners} ${dot.listeners === 1 ? "listener" : "listeners"}`}</title>
        </circle>
      ))}
    </svg>
  );
}
