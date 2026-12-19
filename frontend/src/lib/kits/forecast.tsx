"use client";

import React, { useState } from "react";
import { Cloud, CloudLightning, CloudRain, CloudSun, Droplets, Snowflake, Sun } from "lucide-react";
import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { K } from "./shared";

const day = z.object({
  date: z.string(), condition: z.string(), low: z.number(), high: z.number(),
  rain: z.number().optional(), mm: z.number().optional(), wind: z.number().optional(),
  sunrise: z.string().optional(), sunset: z.string().optional(),
});
const label = (iso: string) => {
  const date = new Date(iso + "T00:00:00Z");
  return isNaN(+date) ? iso : date.toLocaleDateString("en-GB", { weekday:"short", day:"numeric", month:"short", timeZone:"UTC" });
};
const symbol = (text: string) => /thunder/i.test(text) ? CloudLightning : /snow/i.test(text) ? Snowflake :
  /rain|shower|drizzle/i.test(text) ? CloudRain : /partly/i.test(text) ? CloudSun : /clear|sunny/i.test(text) ? Sun : Cloud;

// All dates are already local to the destination. Keep the calendar date
// intact even if the reader opens a saved answer in a different time zone.
export const Forecast = defineComponent({
  name: "Forecast",
  description: "Verified daily forecast from the server.",
  props: z.object({ place:z.string(), days:z.array(day), checkedAt:z.string(), requested:z.number() }),
  component: ({ props }) => {
    const [index,setIndex] = useState(0);
    const [fahrenheit,setFahrenheit] = useState(false);
    const days = props.days || [];
    const selected = days[index] || days[0];
    if (!selected) return null;
    const min = Math.min(...days.map(d=>d.low)), max = Math.max(...days.map(d=>d.high));
    const scale = (n:number) => (n-min) / (max-min || 1) * 100;
    const temp = (n:number) => Math.round(fahrenheit ? n*1.8+32 : n) + "°";
    const Glyph = symbol(selected.condition);
    const facts = [
      selected.rain != null && ["Rain chance", selected.rain + "%"],
      selected.mm != null && ["Rainfall", selected.mm + " mm"],
      selected.wind != null && ["Max wind", selected.wind + " km/h"],
      selected.sunrise && ["Sunrise", selected.sunrise], selected.sunset && ["Sunset", selected.sunset],
    ].filter((f): f is string[] => Array.isArray(f));
    return (
      <section aria-label={props.place + " daily weather"} style={{color:K.ink,background:K.surface,borderRadius:K.radius,padding:16,fontVariantNumeric:"tabular-nums",minWidth:0}}>
        <header className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div style={{fontSize:12,color:K.muted}}>{days.length < props.requested ? days.length + " of " + props.requested + " days available" : days.length === 1 ? "Daily forecast" : days.length + "-day forecast"}</div>
            <strong className="block break-words" style={{fontFamily:K.display,fontSize:24}}>{props.place}</strong>
          </div>
          <button type="button" aria-label="Use Fahrenheit" aria-pressed={fahrenheit} onClick={()=>setFahrenheit(f=>!f)}
            className="min-h-11 shrink-0 cursor-pointer px-3" style={{border:"1px solid "+K.line,borderRadius:K.radius,padding:"8px 12px",fontSize:14,fontWeight:600}}>
            <span style={{color:fahrenheit ? K.muted : K.ink}}>°C</span> / <span style={{color:fahrenheit ? K.ink : K.muted}}>°F</span>
          </button>
        </header>
        <div aria-live="polite" style={{paddingBlock:16}}>
          <div className="flex flex-wrap items-center gap-3">
            <Glyph aria-hidden size={36} strokeWidth={1.6}/>
            <div><strong style={{fontSize:24}}>{temp(selected.high)} <span style={{fontWeight:400,color:K.muted}}>/ {temp(selected.low)}</span></strong>
              <div style={{fontSize:12}}>High / Low</div></div>
            <div style={{fontSize:13}}>{label(selected.date)}<div className="capitalize font-semibold">{selected.condition}</div></div>
          </div>
          <dl className="grid gap-3" style={{margin:"16px 0 0",gridTemplateColumns:"repeat(auto-fit,minmax(78px,1fr))"}}>
            {facts.map(([name,value])=><div key={name}><dt style={{fontSize:12,color:K.muted}}>{name}</dt><dd style={{fontSize:14,fontWeight:600,margin:0}}>{value}</dd></div>)}
          </dl>
        </div>
        {days.length > 1 && <div>
          <div style={{fontSize:12,color:K.muted,paddingBlock:8}}>Select a day for details · Low to high</div>
          {days.map((d,i)=>{
            const Icon = symbol(d.condition);
            return <button type="button" key={d.date} aria-pressed={d===selected} onClick={()=>setIndex(i)}
              className="flex w-full cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 text-left"
              style={{padding:"10px 8px",fontSize:13,background:d===selected?K.alt:"transparent",borderTop:"1px solid "+K.line,boxShadow:d===selected?"inset 3px 0 "+K.accent:undefined}}>
              <span className="flex items-center gap-2" style={{flex:"1 1 135px"}}>
                <Icon size={20} aria-hidden className="shrink-0"/>
                <span><strong>{label(d.date)}</strong><span className="block capitalize" style={{fontSize:12,color:K.muted}}>{d.condition}</span></span>
              </span>
              {d.rain != null && <span className="flex items-center gap-1" aria-label={d.rain+"% chance of rain"}><Droplets size={14} aria-hidden/>{d.rain}%</span>}
              <span className="flex items-center gap-2" style={{flex:"1 1 132px"}}>
                <span style={{color:K.muted}}>{temp(d.low)}</span>
                <span className="relative h-1.5 flex-1 rounded-full" style={{background:K.line}}>
                  <span className="absolute inset-y-0 rounded-full" style={{background:K.accent,left:scale(d.low)+"%",width:(scale(d.high)-scale(d.low))+"%",minWidth:2}}/>
                </span>
                <strong>{temp(d.high)}</strong>
              </span>
            </button>;
          })}
        </div>}
        <footer className="mt-3" style={{fontSize:11,color:K.muted}}>Open-Meteo via Monid · Local forecast times · Checked {(props.checkedAt || "").slice(0,16).replace("T"," ")} UTC</footer>
      </section>
    );
  },
});
