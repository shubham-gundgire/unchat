const base = require('../generated/fallback.json');
const tokens = base.tokens;

module.exports = {
  ...base, id:'skeuomorphism', slug:'skeuomorphism', name:'Skeuomorphism', version:'1.1.0',
  description:'Physical instruments. Graphite studio equipment, brushed silver decks, olive field instruments and mechanical keys.',
  competitions:{},
  tokens:{
    ...tokens,
    colors:{...tokens.colors,'surface-base':'225 224 220','surface-elevated':'247 246 242','surface-subtle':'211 211 208',
      'surface-content':'30 32 37','surface-content-muted':'78 80 85','brand-primary':'183 57 8','brand-secondary':'42 46 55',
      steel:'55 81 110', crimson:'190 31 38', jade:'0 104 87', amber:'255 146 65', signal:'189 218 82', phosphor:'155 202 255', violet:'182 162 255', sky:'70 178 255', magenta:'255 64 158', mint:'62 224 168', sun:'255 204 72'},
    fonts:{...tokens.fonts,mono:'ui-monospace, monospace',display:'Arial, sans-serif'},
    radius:{...tokens.radius,lg:'16px',xl:'26px'},
    roles:{...tokens.roles,cardWidth:'760px',canvasRoot:'w-full flex flex-col gap-4 p-4 bg-surface-base rounded-lg',
      chart:{style:'ringed',palette:['brand-primary','brand-secondary','status-info','status-success']}}
  },
  notes:`Build an instrument specific to the user's task. Choose the useful reading first. A short answer can be a single pocket display. For a workstation use one case, a prominent output and grouped controls. Let a chart, map, diagram, table or live results occupy the main work area. Keep dense data on light silver. Preserve the requested detail.
Box(children, cls, tap, entity, finish, pressed). Use null for an omitted tap and "" for entity. Finish graphite is a dark mixer, silver is a light brushed deck, olive is a portable field case. module is a raised control bay, glass is a recessed dark display, grille is an empty perforated vent. Use high contrast light text inside glass. Keep headings compact and units beside values. Use amber, phosphor or signal on dark surfaces. Avoid decorative dials and fake live data.
Use key, orange, ivory, round, flat or pad only on working Box taps. flat is a low-profile button for modes and secondary functions; its legend lights while pressed is true. pad is a backlit rubber pad for a grid of things that are struck, chosen or switched: give it a colour with [--lamp:var(--c-sky)] (any colour token) and a brightness with [--glow:0.15] (0 dark to 1 full) in cls, or pass pressed to light it fully. One orange primary key. Pass a boolean expression as pressed for a latched key with an indicator. Use Slider's eighth argument dial for a continuous parameter, fader for level or slider for horizontal. Toggle's fifth argument rocker. Meter reads state and never changes it. For paired histories or signal envelopes use Scope with measured arrays. Use ordinary charts when intervals are unequal. Label real actions. Use grid2/grid3 or wrapping flex for controls and leave space for key travel. Fit a phone without clipping. For a different subject invent the right device, not a copy of these examples.`,
  recipes:[
    {id:'monitor',when:'Compare two time series on a shared scale',code:`root = Stack([monitor])
$peak = 45
monitor = Box([Txt("SIMULATED   /   ENVELOPES", "font-bold tracking-widest"), traces, adjust], "w-full flex flex-col gap-4", null, "", "graphite")
traces = Scope([0, 3, 15, 44, 79, 92, 78, 40, 17, 4, 0, 0, 0], "A", [0, 0, 0, 2, 9, 20, $peak * 0.75, $peak, $peak * 0.85, 25, 12, 3, 0], "B", "%", 100)
adjust = Slider("peak", 30, 100, 45, 1, "B peak", "%", "dial")`},
    {id:'bench',when:'An adjustable measurement with a live response',code:`root = Stack([device])
$gain = 42
$powerLevel = 70
$power = 1
device = Box([title, meter, controls, switches], "w-full flex flex-col gap-4", null, "", "graphite")
title = Box([Txt("OUTPUT   /   01", "font-bold tracking-widest"), Box([], "w-16", null, "", "grille")], "flex items-center justify-between")
meter = Meter($power * $gain * $powerLevel / 100, 100, "Output", "%", "needle")
controls = Box([Slider("gain", 0, 100, 42, 1, "Gain", "%", "dial"), Slider("powerLevel", 0, 100, 70, 1, "Trim", "%", "fader")], "grid grid-cols-2 gap-4", null, "", "module")
switches = Box([Toggle("power", "Power", true, "", "rocker"), reset], "flex flex-wrap justify-between items-center gap-3")
reset = Box([Txt("RESET")], "px-5", Action([@Set($gain, 42), @Set($powerLevel, 70)]), "", "orange")`},
    {id:'counter',when:'A mechanical keypad with local actions',code:`root = Stack([deck])
$count = 0
deck = Box([Txt("TALLY   /   02", "font-bold tracking-widest"), lcd, keys], "w-full flex flex-col gap-4", null, "", "silver")
lcd = Box([Txt("COUNT", "text-phosphor"), Txt($count, "text-h1 font-mono font-bold text-amber")], "flex items-center justify-between", null, "", "glass")
keys = Box([minus,clear,plus], "grid grid-cols-3 gap-3", null, "", "module")
minus = Box([Txt("−")], "text-h3", Action([@Set($count, $count - 1)]), "", "key")
clear = Box([Txt("ZERO")], "", Action([@Set($count, 0)]), "", "ivory")
plus = Box([Txt("+")], "text-h3", Action([@Set($count, $count + 1)]), "", "orange")`},
    {id:'field',when:'Pocket monitor with latching key',code:`root = Stack([unit])
$target = 65
$armed = 0
unit = Box([Txt("FIELD   /   03", "tracking-widest font-bold"), readout, level, arm], "w-full flex flex-col gap-4", null, "", "olive")
readout = Meter($target, 100, "Target", "%", "segments")
level = Slider("target", 0, 100, 65, 1, "Set point", "%", "dial")
arm = Box([Txt($armed == 1 ? "ARMED" : "ARM")], "", Action([@Set($armed, 1 - $armed)]), "", "key", $armed == 1)`}
  ]
};
