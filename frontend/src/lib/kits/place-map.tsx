"use client";

import React, { useEffect, useRef } from "react";
import type { Map as LeafletMap, LayerGroup, Marker } from "leaflet";
import { K } from "./shared";

type Point = { lat: number; lng: number; label: string; note?: string };

/** A common map for agent-authored points and structured place results. */
export function PlaceMap({ points, route, cls, onPick, selected }: {
  points: Point[]; route?: boolean; cls?: string; onPick?: (index: number) => void; selected?: number;
}) {
  const el = useRef<HTMLDivElement>(null);
  const pick = useRef(onPick);
  useEffect(() => { pick.current = onPick; }, [onPick]);
  const safe = (points || []).filter(p => p && Math.abs(Number(p.lat)) <= 90 && Math.abs(Number(p.lng)) <= 180).slice(0, 40);
  const key = JSON.stringify(safe);
  const ready = !!safe.length;
  const draw = useRef<() => void>(() => {});
  const markers = useRef<Marker[]>([]);
  const active = useRef(selected);
  const instance = useRef<{ map: LeafletMap; pins: LayerGroup; L: typeof import("leaflet") } | null>(null);

  useEffect(() => {
    active.current = selected;
    markers.current.forEach((marker, i) => {
      marker.getElement()?.classList.toggle("vk-pin-active", i === selected);
      marker.setZIndexOffset(i === selected ? 500 : 0);
      if (i !== selected) marker.closePopup();
      else instance.current?.map.panInside(marker.getLatLng(), { padding: [30,30], animate: false });
    });
  }, [selected]);

  useEffect(() => {
    draw.current = () => {
      if (!instance.current) return;
      const { map, pins, L } = instance.current;
      const list: Point[] = JSON.parse(key);
      const coords = list.map(p => [Number(p.lat), Number(p.lng)] as [number, number]);
      pins.clearLayers();
      markers.current = list.map((point, i) => {
        const icon = L.divIcon({
          className: active.current === i ? "vk-pin-active" : "", iconSize: [28, 28], iconAnchor: [14, 14],
          html: `<div style="width:28px;height:28px;border-radius:999px;background:var(--k-ink,#000);color:var(--k-on-ink,#fff);border:2px solid var(--k-on-ink,#fff);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;box-shadow:0 2px 6px rgb(0 0 0 / .35)">${i + 1}</div>`,
        });
        const tip = document.createElement("div");
        const name = document.createElement("b");
        name.textContent = point.label;
        tip.append(name);
        if (point.note) {
          const note = document.createElement("div");
          note.textContent = point.note;
          tip.append(note);
        }
        return L.marker(coords[i], { icon, title: point.label, alt: point.label, zIndexOffset: active.current === i ? 500 : 0 })
          .bindPopup(tip).on("click", () => pick.current?.(i)).addTo(pins);
      });
      if (route && coords.length > 1) L.polyline(coords, { color: "#202124", weight: 3, opacity: .75, dashArray: "6 6" }).addTo(pins);
      map.invalidateSize();
      if (coords.length === 1) map.setView(coords[0], 14, { animate: false });
      else if (coords.length) map.fitBounds(L.latLngBounds(coords), { padding: [28, 28], maxZoom: 15, animate: false });
    };
    draw.current();
  }, [key, route]);

  useEffect(() => {
    if (!ready || !el.current) return;
    let dead = false;
    let watch: ResizeObserver | undefined;
    import("leaflet").then(module => {
      if (dead || !el.current) return;
      const L = module.default || module;
      const map = L.map(el.current, { scrollWheelZoom: false });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, className: "forma-map-tiles",
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
      }).addTo(map);
      instance.current = { L, map, pins: L.layerGroup().addTo(map) };
      draw.current();
      if (typeof ResizeObserver !== "undefined") {
        watch = new ResizeObserver(() => draw.current());
        watch.observe(el.current);
      }
    });
    return () => {
      dead = true;
      watch?.disconnect();
      instance.current?.map.remove();
      markers.current = [];
      instance.current = null;
    };
  }, [ready]);

  if (!ready) return null;
  return <div ref={el} className={`relative z-0 overflow-hidden ${cls || ""}`}
    style={{ borderRadius: K.radius, background: K.alt, height: cls ? undefined : 235 }}
    role="region" aria-label={`Map of ${safe.map(p => p.label).join(", ")}`} />;
}
