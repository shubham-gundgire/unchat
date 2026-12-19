const base = require('../generated/fallback.json');
const tokens = base.tokens;

module.exports = {
  ...base, id:'quest', slug:'quest', name:'Quest', version:'1.0.0',
  description:'A mobile game interface. Deep indigo playfields, bright blue panels, chunky gold and lime buttons, heavy rounded lettering.',
  fontLinks:[{family:'Fredoka',href:'/fonts/fredoka/fredoka.css'}],
  competitions:{},
  tokens:{
    ...tokens,
    colors:{...tokens.colors,
      'base-black':'10 14 58','base-white':'255 255 255','base-neutral':'120 138 204',
      'surface-base':'15 21 74','surface-elevated':'40 92 218','surface-overlay':'28 62 170','surface-high':'62 122 242','surface-subtle':'14 30 104',
      'surface-content':'255 255 255','surface-content-muted':'178 202 255',
      'border-default':'108 157 255 / 0.5','border-inverse':'10 14 58 / 0.6',
      'brand-primary':'255 196 46','brand-secondary':'54 128 248',
      'status-success':'88 217 78','status-error':'255 92 116','status-warning':'255 196 46','status-info':'84 218 255',
      gold:'255 196 46', lime:'88 217 78', aqua:'84 218 255', rose:'255 92 116', violet:'150 116 255', ink:'10 14 58', royal:'40 92 218', night:'14 30 104'},
    fonts:{...tokens.fonts,body:'Fredoka, ui-rounded, "Arial Rounded MT Bold", system-ui, sans-serif',sans:'Fredoka, ui-rounded, "Arial Rounded MT Bold", system-ui, sans-serif',display:'Fredoka, ui-rounded, "Arial Rounded MT Bold", system-ui, sans-serif',mono:'Fredoka, ui-rounded, system-ui, sans-serif'},
    fontWeight:{...tokens.fontWeight,regular:'500',medium:'500',semibold:'600',bold:'700',black:'700'},
    radius:{...tokens.radius,md:'12px',lg:'16px',xl:'24px'},
    roles:{...tokens.roles,cardWidth:'560px',canvasRoot:'w-full flex flex-col gap-3 p-4 bg-surface-base rounded-xl text-surface-content',
      semantic:{...tokens.roles.semantic,ink:'surface-content',inkMuted:'surface-content-muted',onInk:'base-black',surface:'surface-elevated',surfaceAlt:'surface-subtle',line:'border-default',accent:'brand-primary',radius:'lg',fontDisplay:'display'},
      chart:{style:'block',palette:['brand-primary','status-success','status-info','violet']}}
  },
  notes:`Draw the answer as one screen of a game. Everything sits on one stage; on it, a bar across the top names the screen and holds its tools, panels hold the content, and the one thing the person does next is a gold button.
Box(children, cls, tap, entity, finish, pressed). Use null for an omitted tap and "" for entity. Layout finishes: stage is the deep indigo playfield that holds the whole screen (one per answer). bar is the bright strip at its top. panel is a raised blue card. well is a dark recess for a readout, a counter, a slot or the track of a bar. row is one line of a list; pass pressed to mark the person's own line or the chosen one. A finish brings its own padding, radius and colours; a class in cls replaces any of them.
Working finishes, only on a Box with a tap: gold is the one main action of the screen, lime confirms or collects, slate is every quiet action (back, cancel, remove). chip is a small square tool button for a bar (an icon, or one short word); pressed lights it. tile is a slot in a grid (a cell, a card, an item); pressed rings it in gold. Button labels are short, written in capitals by the finish, and need no text classes.
A bar that fills is a well holding a fill: Box([Box([], "h-3 w-[40%]", null, "", "fill")], "p-1 rounded-pill", null, "", "well"). The width is the value; set its colour with [--lamp:var(--c-aqua)] (any colour token; lime when left out).
All text is white on blue, so say importance with size and colour: headings font-display font-bold uppercase, amounts and scores text-gold, quiet labels text-surface-content-muted, good text-lime, live or special text-aqua, wrong text-rose. Never put dark text on a panel. Icons sit beside a number or inside a chip, never alone as decoration. Keep one gold button per screen and leave room under buttons for their lip. Fit a phone without clipping.`,
  recipes:[
    {id:'task',when:'One thing to complete with progress and a reward',code:`root = Stack([screen])
$done = 0
screen = Box([top, card], "w-full max-w-[420px] mx-auto flex flex-col gap-3", null, "", "stage")
top = Box([Txt("DAILY TASK", "font-display font-bold text-h5"), Box([Icon("zap", "w-4 h-4 text-gold"), Txt($done * 40 + 12, "font-bold text-gold")], "flex items-center gap-1 px-3 py-1 rounded-pill", null, "", "well")], "flex items-center justify-between", null, "", "bar")
card = Box([Txt("Finish three rounds", "font-display font-bold text-h5"), track, claim], "flex flex-col gap-3", null, "", "panel")
track = Box([Box([Box([], "h-3 w-[" + ($done * 100 / 3) + "%]", null, "", "fill")], "flex-1 p-1 rounded-pill", null, "", "well"), Txt($done + "/3", "font-bold")], "flex items-center gap-3")
claim = $done >= 3 ? Box([Txt("Claim")], "w-full", Action([@Set($done, 0)]), "", "lime") : Box([Txt("Play a round")], "w-full", Action([@Set($done, $done + 1)]), "", "gold")`},
    {id:'ranking',when:'A ranked list with the person\'s own line marked',code:`root = Stack([screen])
$me = "Mira"
screen = Box([Box([Txt("LEADERBOARD", "font-display font-bold text-h5 text-gold")], "flex justify-center", null, "", "bar"), list], "w-full max-w-[420px] mx-auto flex flex-col gap-3", null, "", "stage")
rows = [{n: "Otto", s: 590}, {n: "Mira", s: 448}, {n: "Juno", s: 289}, {n: "Pax", s: 124}]
list = Box([@Each(@Range(@Len(rows)), "i", Box([Txt((i + 1) + ".", "w-6 font-bold"), Txt(@At(rows, i).n, "flex-1 font-display font-bold uppercase"), Txt(@At(rows, i).s, "font-bold")], "flex items-center gap-2", Action([@Set($me, @At(rows, i).n)]), "", "row", $me == @At(rows, i).n))], "flex flex-col gap-2")`},
    {id:'picker',when:'Choose one of a few items, then act on it',code:`root = Stack([screen])
$pick = 0
screen = Box([Txt("YOUR CARDS", "font-display font-bold text-h5"), slots, Box([Txt("Selected"), Txt("Card " + ($pick + 1), "font-bold text-gold")], "flex items-center justify-between", null, "", "well"), actions], "w-full max-w-[420px] mx-auto flex flex-col gap-3", null, "", "stage")
slots = Box([@Each(@Range(4), "i", Box([Icon("star", "w-7 h-7 text-gold")], "aspect-square", Action([@Set($pick, i)]), "", "tile", $pick == i))], "grid grid-cols-4 gap-3")
actions = Box([Box([Txt("Remove")], "", Action([@Set($pick, 0)]), "", "slate"), Box([Txt("Level up")], "flex-1", Action([@Set($pick, ($pick + 1) % 4)]), "", "gold")], "flex gap-3")`}
  ]
};
