const base = require('../generated/fallback.json');
const tokens = base.tokens;

module.exports = {
  ...base, id:'signal', slug:'signal', name:'Signal', version:'1.0.0',
  description:'Sharp consulting-deck style. White pages, warm grey tiles, near-black panels and one bright orange block. Clean grotesk headlines, tiny monospace labels and numbered tags, square nodes joined by thin lines on a dotted grid.',
  fontLinks:[{family:'Geist',href:'/fonts/signal/signal.css'}],
  competitions:{},
  tokens:{
    ...tokens,
    colors:{...tokens.colors,
      'base-black':'22 22 26','base-white':'255 255 255','base-neutral':'120 120 116',
      'surface-base':'255 255 255','surface-elevated':'240 240 237','surface-overlay':'255 255 255','surface-high':'255 255 255','surface-subtle':'240 240 237',
      'surface-content':'22 22 26','surface-content-muted':'22 22 26 / 0.6',
      'border-default':'22 22 26 / 0.1','border-inverse':'255 255 255 / 0.16',
      'brand-primary':'255 90 31','brand-secondary':'22 22 26',
      'status-success':'30 150 80','status-error':'214 48 40','status-warning':'255 90 31','status-info':'22 22 26',
      paper:'255 255 255', fog:'240 240 237', stone:'226 226 221', ash:'203 203 196', ink:'22 22 26', coal:'34 34 39', flame:'255 90 31',
      muted:'22 22 26 / 0.6', faint:'22 22 26 / 0.36', line:'22 22 26 / 0.1', haze:'255 255 255 / 0.62'},
    fonts:{...tokens.fonts,body:'Geist, ui-sans-serif, system-ui, sans-serif',sans:'Geist, ui-sans-serif, system-ui, sans-serif',display:'Geist, ui-sans-serif, system-ui, sans-serif',mono:'"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace'},
    fontSize:{...tokens.fontSize,h1:'46px',h2:'32px',h3:'25px',h4:'19px'},
    fontWeight:{...tokens.fontWeight,light:'300'},
    radius:{...tokens.radius,sm:'3px',md:'4px',lg:'6px',xl:'8px'},
    shadows:{...tokens.shadows,page:'0 1px 0 rgb(22 22 26 / 0.06)'},
    gradients:{
      'dots-light':'radial-gradient(circle, rgb(255 255 255 / 0.4) 1px, rgb(255 255 255 / 0) 1.4px)',
      'dots-dark':'radial-gradient(circle, rgb(22 22 26 / 0.22) 1px, rgb(22 22 26 / 0) 1.4px)'},
    roles:{...tokens.roles,cardWidth:'760px',
      canvasRoot:'w-full flex flex-col gap-10 p-8 bg-paper text-ink',
      semantic:{...tokens.roles.semantic,ink:'surface-content',inkMuted:'surface-content-muted',onInk:'paper',surface:'surface-elevated',surfaceAlt:'surface-subtle',line:'border-default',accent:'brand-primary',radius:'md',fontDisplay:'display'},
      chart:{style:'bar',palette:['flame','ink','ash','stone']}}
  },
  notes:`A sharp consulting deck. The ground is white (bg-paper). Each section is a page: a headline, then a grid of flat tiles; no shadows, small corners (rounded-md), no borders except thin dividers (border-line).
Three surfaces carry everything. Warm grey tiles (bg-fog, darker steps bg-stone and bg-ash) hold ordinary content. Near-black panels (bg-ink text-paper, muted text is text-haze) hold a cover, a base layer or the one row that matters. One orange block per page (bg-flame text-ink) holds the key statement in larger regular type, set at the bottom of a tall block.
Headlines are regular weight, never bold: text-h2 font-regular leading-[1.12] tracking-tight text-ink, two lines at most. A cover uses text-h1. Tile titles are text-body-3 font-medium; tile text is text-body-5 text-muted. Big figures are light and large (text-h1 or text-h2 font-light tracking-tight).
Labels are tiny monospace: font-mono text-body-7 uppercase tracking-wide text-faint. Number tiles and steps 01, 02, 03 … in the top-left corner, either as a tiny mono tag or as a large light numeral in text-faint. Tags are small mono pills (font-mono text-body-7 px-2 py-0.5 rounded-sm): bg-paper text-ink for a source, bg-ink text-paper for a destination, joined by an arrow-right icon.
Layers are stacked rows that darken step by step: bg-fog, bg-stone, bg-ash, then bg-ink text-paper for the last. Connections are drawn on a dotted grid (bg-dots-dark on grey, bg-dots-light on orange or black, with bg-[length:16px_16px]): small square nodes (w-2 h-2 bg-ink, or bg-paper on a dark ground; the end node is a larger bg-flame or bg-ink square) joined by 1px lines (h-px or w-px bg-ink).
Charts are drawn in text-flame with one bar highlighted, or text-ink for a quiet one. Keep generous white space, align everything to one grid and fit a phone without clipping.`,
  recipes:[
    {id:'tiles',when:'Numbered tiles with one orange statement',code:`root = Stack([page])
page = Box([Txt("Customer experience breaks down at the handoffs between teams", "text-h2 font-regular leading-[1.12] tracking-tight text-ink max-w-[560px]"), grid], "w-full flex flex-col gap-6")
grid = Box([tiles, say], "w-full grid grid-cols-3 gap-2")
tiles = Box(@Each([{n: "01", a: "Marketing", b: "Sales", t: "A prospect requests a demo", d: "Limited visibility into previous interactions"}, {n: "02", a: "Sales", b: "Service", t: "A deal moves to onboarding", d: "Requirements are passed between systems"}], "r", Box([Box([Txt(r.n, "text-h2 font-light leading-none text-faint"), Box([Txt(r.a, "font-mono text-body-7 px-2 py-0.5 rounded-sm bg-paper"), Icon("arrow-right", "w-3 h-3 text-faint"), Txt(r.b, "font-mono text-body-7 px-2 py-0.5 rounded-sm bg-ink text-paper")], "flex items-center gap-1.5")], "w-full flex items-start justify-between"), Box([Txt(r.t, "text-body-3 font-medium"), Txt(r.d, "text-body-5 text-muted")], "flex flex-col gap-1")], "flex flex-col justify-between gap-10 p-4 rounded-md bg-fog min-h-[170px]")), "col-span-2 grid grid-cols-2 gap-2")
say = Box([Txt("When teams work across disconnected systems, each handoff creates delays.", "text-body-6"), Txt("A consistent experience requires shared information.", "text-h4 font-regular leading-[1.2]")], "flex flex-col justify-between gap-8 p-4 rounded-md bg-flame text-ink")`},
    {id:'layers',when:'Stacked layers that darken step by step',code:`root = Stack([stack])
stack = Box(@Each([{n: "01", t: "Customer interactions", d: "Websites · Email · Service channels", c: "bg-fog text-ink"}, {n: "02", t: "Customer applications", d: "Sales · Service · Marketing", c: "bg-stone text-ink"}, {n: "03", t: "Shared data and insights", d: "Profiles · History · Analytics", c: "bg-ash text-ink"}, {n: "04", t: "Automation and AI", d: "Workflows · Assistance · Agents", c: "bg-ink text-paper"}], "r", Box([Txt(r.n, "font-mono text-body-7 opacity-50 w-6"), Txt(r.t, "text-body-4 font-medium w-[200px]"), Txt(r.d, "font-mono text-body-7 opacity-70")], "w-full flex items-center gap-3 px-4 py-3.5 rounded-md " + r.c)), "w-full flex flex-col gap-1.5")`},
    {id:'cover',when:'A dark cover with an orange block',code:`root = Stack([cover])
cover = Box([Box([Txt("REPORT · 2025", "font-mono text-body-7 tracking-wide text-haze"), Txt("From connected information to connected action.", "text-h1 font-regular leading-[1.05] tracking-tight"), Txt("Bringing teams, data and AI together", "text-body-3 text-haze")], "flex-1 min-w-0 flex flex-col justify-between gap-8"), Box([Box([], "w-2 h-2 bg-paper"), Box([], "w-px h-16 bg-paper"), Box([], "w-4 h-4 bg-ink")], "w-[180px] shrink-0 flex flex-col items-center justify-center p-6 rounded-md bg-flame bg-dots-light bg-[length:16px_16px]")], "w-full flex gap-6 p-8 rounded-md bg-ink text-paper")`},
  ]
};
