"use client";

import React, { useRef } from "react";
import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";

type RangeProps = {
  kind: "dial" | "fader"; label: string; shown: string; value: number;
  min: number; max: number; step: number; change: (n: number) => void;
};

export function HardwareRange({kind,label,shown,value,min,max,step,change}: RangeProps) {
  const drag = useRef<{x:number;y:number;start:number} | null>(null);
  const fraction = Math.max(0,Math.min(1,(value-min)/(max-min || 1)));
  const set = (n:number) => change(Math.max(min,Math.min(max,Number((min+Math.round((n-min)/step)*step).toFixed(8)))));
  return <div className="hw-range">
    <span className="hw-legend">{label}</span>
    <div className={'hw-'+kind} style={{'--travel':fraction} as React.CSSProperties}>
      {kind==='dial' ? <>
        <svg viewBox="0 0 100 100" aria-hidden>
          {Array.from({length:31},(_,i)=><path key={i} transform={`rotate(${i*9-135} 50 50)`} d={i%5?'M50 4v3':'M50 2v7'}
            stroke={i/30<=fraction?'var(--lamp)':'currentColor'} opacity={i/30<=fraction?1:.45} strokeWidth={i%5?1:1.6}/>)}
        </svg>
        <div className="hw-cap"><i/></div>
      </> : <div className="hw-track"><i/></div>}
      <input aria-label={label} aria-valuetext={shown} type="range" min={min} max={max} step={step} value={value}
        onChange={e=>set(Number(e.target.value))}
        onPointerDown={e=>{
          if(kind!=='dial'||e.button!==0)return;
          e.preventDefault();
          e.currentTarget.focus({preventScroll:true});
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current={x:e.clientX,y:e.clientY,start:value};
        }}
        onPointerMove={e=>{
          const d=drag.current;
          if(!d||!e.currentTarget.hasPointerCapture(e.pointerId))return;
          set(d.start+(e.clientX-d.x+d.y-e.clientY)*(max-min)/160);
        }}
        onLostPointerCapture={()=>{drag.current=null;}}
        onPointerUp={e=>{
          const d=drag.current;
          drag.current=null;
          if(!d||Math.hypot(e.clientX-d.x,e.clientY-d.y)>3)return;
          const r=e.currentTarget.getBoundingClientRect();
          const x=e.clientX-r.left-r.width/2,y=e.clientY-r.top-r.height/2;
          if(Math.hypot(x,y)>r.width*.12)set(min+(Math.atan2(x,-y)*180/Math.PI+135)/270*(max-min));
        }}/>
    </div>
    <output>{shown}</output>
  </div>;
}

export const Meter = defineComponent({
  name:"Meter",
  description:"Read-only instrument. Bind value to a number or expression, choose the real upper scale limit. Needle or segmented level with exact value and unit.",
  props:z.object({value:z.number(),max:z.number(),label:z.string(),unit:z.string().optional(),kind:z.enum(["needle","segments"]).optional(),min:z.number().optional()}),
  component:({props:p})=>{
    const min=p.min??0;
    const f=Math.max(0,Math.min(1,(p.value-min)/(p.max-min||1)));
    const theta=(f-.5)*68*Math.PI/180;
    const angle=Math.atan2(188*Math.sin(theta),188*Math.cos(theta)-107)*180/Math.PI;
    const shown=Number(p.value.toFixed(2)).toLocaleString('en-US')+' '+(p.unit||'');
    return <figure className="hw-meter" aria-label={p.label+' '+shown}>
      {p.kind==="segments"?<div className="hw-segments" aria-hidden>{Array.from({length:28},(_,i)=><i key={i} data-lit={i<Math.round(f*28)}/>)}</div>:
      <svg viewBox="0 0 260 112" aria-hidden className="hw-gauge">
        <path d="M29 65Q130 -3 231 65" fill="none" stroke="#543f30" strokeWidth="1.4"/>
        {Array.from({length:41},(_,i)=><g key={i} transform={`rotate(${i*1.7-34} 130 211)`} fill={i>=32?'#ba3726':'#382f27'}>
          <rect x="129.3" y={i%10?24:19} width={i%10?1:2} height={i%10?6:11}/>
          {i%10===0&&<text x="130" y="15" textAnchor="middle" fontSize="10">{+(min+(p.max-min)*i/40).toFixed(2)}</text>}
        </g>)}
        <path d="M130 104L129 0L131 0Z" fill="#b52712" style={{transformOrigin:"130px 104px",transform:`rotate(${angle}deg) scaleY(${Math.hypot(188*Math.sin(theta),188*Math.cos(theta)-107)/104})`,transition:"transform .18s ease-out"}}/>
        <circle cx="130" cy="104" r="7" fill="#312e2d"/>
      </svg>}
      <figcaption><span>{p.label}</span><b>{shown}</b></figcaption>
    </figure>;
  }
});

export const Scope = defineComponent({
  name:"Scope",
  description:"Backlit plot of one or two numeric series sampled at equal intervals. Both use one scale. Give each a name and supply real samples or clearly label a simulation.",
  props:z.object({
    values:z.array(z.number()), label:z.string(), comparison:z.array(z.number()).optional(),
    comparisonLabel:z.string().optional(), unit:z.string().optional(), ceiling:z.number().optional()
  }),
  component:function ScopeView({props:p}) {
    const id=React.useId().replace(/:/g,"");
    const lines=[p.values,p.comparison].map(a=>Array.isArray(a)?a.slice(0,512).filter(Number.isFinite):[]);
    const samples=lines.flat();
    if(lines[0].length<2)return <div className="hw-glass">Waiting for samples</div>;
    const lo=Math.min(0,...samples),hi=Math.max(p.ceiling||0,...samples,0) || (lo===0 ? 1 : 0);
    const y=(v:number)=>128-115*(v-lo)/(hi-lo||1);
    const colors=["#9e88ff","#ff9358"];
    const format=(v:number)=>v.toLocaleString("en-US",{maximumFractionDigits:2})+(p.unit||"");
    return <figure className="hw-meter hw-scope">
      <svg viewBox="0 0 480 138" role="img" aria-label={p.label+" from "+format(lo)+" to "+format(hi)}>
        {Array.from({length:11},(_,i)=><path key={i} d={`M${i*43+42} 4V130`} stroke="#8193b1" opacity=".18"/>)}
        {[hi,(hi+lo)/2,lo].map((v,i)=><g key={i}>
          <path d={`M42 ${y(v)}H472`} stroke="#8298af" opacity=".2" strokeDasharray="3 4"/>
          <text x="37" y={y(v)+3} textAnchor="end" fontSize="10" fill="#afb6c8">{+v.toPrecision(3)}</text>
        </g>)}
        {lines.map((line,i)=>{
          if(line.length<2)return null;
          const path=line.map((v,n)=>(n?"L":"M")+(42+n*430/(line.length-1))+" "+y(v)).join(" ");
          const key=id+"trace"+i;
          return <g key={key} style={{mixBlendMode:"screen"}}>
            <defs><linearGradient id={key} x1="0" x2="0" y1="0" y2="1">
              <stop stopColor={colors[i]} stopOpacity=".35"/>
              <stop offset="1" stopColor={i?"#ff5b96":"#795dff"} stopOpacity=".95"/>
            </linearGradient></defs>
            <path d={path+"L472 "+y(0)+"H42Z"} fill={`url(#${key})`}/>
            <path d={path} stroke={colors[i]} fill="none" strokeWidth="1.6" strokeLinejoin="round"/>
          </g>;
        })}
      </svg>
      <figcaption>{lines.map((line,i)=>line.length>=2&&<span key={i}>{i?p.comparisonLabel||"B":p.label} peak · <b style={{color:colors[i]}}>{format(Math.max(...line))}</b></span>)}</figcaption>
    </figure>;
  }
});
