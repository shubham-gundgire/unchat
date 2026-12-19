import type { ResearchSnapshot } from "../api";

export type Place = ResearchSnapshot["items"][number] & { lat: number; lng: number };
export type Stop = { id: string; time?: string };
export type Plan = Stop[][];

export function isPlace(item: ResearchSnapshot["items"][number]): item is Place {
  return typeof item.lat === "number" && Math.abs(item.lat) <= 90 &&
    typeof item.lng === "number" && Math.abs(item.lng) <= 180 && (item.lat !== 0 || item.lng !== 0);
}

export function km(a: Place, b: Place) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function distanceText(distance: number) {
  return distance < 1 ? Math.round(distance * 1000) + " m" : distance.toFixed(1) + " km";
}

// Start each day with the next ranked anchor. At each later stop prefer a
// nearby alternative in the requested category. A place is only used once.
export function suggest(items: Place[], days: number): Plan {
  const groups = [...new Set(items.map(p => p.group))];
  const used = new Set<string>();
  return Array.from({ length: days }, () => {
    const day: Stop[] = [];
    let last: Place | undefined;
    for (const group of groups) {
      const options = items.filter(p => p.group === group && !used.has(p.id));
      const origin: Place | undefined = last;
      if (origin) options.sort((a, b) => km(origin, a) - km(origin, b));
      if (!options.length) continue;
      last = options[0];
      used.add(last.id);
      day.push({ id: last.id });
    }
    return day;
  });
}

export function readPlan(raw: unknown): Plan | undefined {
  if (typeof raw !== "string") return;
  try {
    const days = JSON.parse(raw);
    if (!Array.isArray(days) || !days.length || days.length > 7) return;
    const ids = new Set<string>();
    for (const day of days) {
      if (!Array.isArray(day) || day.length > 5) return;
      for (const stop of day) {
        if (typeof stop?.id !== "string" || ids.has(stop.id) || (stop.time != null &&
          (typeof stop.time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(stop.time)))) return;
        ids.add(stop.id);
      }
    }
    return days;
  } catch { return; }
}

export function directions(items: Place[]) {
  if (items.length < 2 || items.length > 5) return;
  const coord = (p: Place) => p.lat + "," + p.lng;
  const params = new URLSearchParams({ api: "1", origin: coord(items[0]), destination: coord(items[items.length - 1]) });
  if (items.length > 2) params.set("waypoints", items.slice(1, -1).map(coord).join("|"));
  return "https://www.google.com/maps/dir/?" + params;
}
