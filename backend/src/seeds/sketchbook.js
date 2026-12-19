const base = require('../generated/fallback.json');
const tokens = base.tokens;

module.exports = {
  ...base, id:'sketchbook', slug:'sketchbook', name:'Sketchbook', version:'1.0.0',
  description:'Hand-drawn whiteboard. Pencil outlines, pastel marker fills and handwriting on white paper.',
  fontLinks:[{family:'Excalifont',href:'/fonts/excalifont/excalifont.css'}],
  competitions:{},
  tokens:{
    ...tokens,
    colors:{...tokens.colors,
      'base-black':'30 30 30','base-white':'255 255 255','base-neutral':'110 110 110',
      'surface-base':'255 255 255','surface-elevated':'255 255 255','surface-overlay':'248 249 250','surface-high':'241 243 245','surface-subtle':'248 249 250',
      'surface-content':'30 30 30','surface-content-muted':'105 105 105',
      'border-default':'30 30 30','border-inverse':'30 30 30 / 0.4',
      'brand-primary':'25 113 194','brand-secondary':'30 30 30',
      'status-success':'47 158 68','status-error':'224 49 49','status-warning':'230 119 0','status-info':'25 113 194',
      ink:'30 30 30', sky:'165 216 255', rose:'252 194 215', mint:'178 242 187', lemon:'255 236 153', lilac:'208 191 255', peach:'255 216 168', aqua:'150 242 215', fog:'233 236 239',
      blue:'25 113 194', green:'47 158 68', red:'224 49 49', violet:'103 65 217', orange:'232 89 12'},
    fonts:{...tokens.fonts,body:'Excalifont, "Comic Sans MS", cursive',sans:'Excalifont, "Comic Sans MS", cursive',display:'Excalifont, "Comic Sans MS", cursive',mono:'Excalifont, ui-monospace, monospace'},
    fontWeight:{...tokens.fontWeight,regular:'400',medium:'400',semibold:'400',bold:'400',black:'400'},
    radius:{...tokens.radius,sm:'6px',md:'10px',lg:'14px',xl:'20px'},
    roles:{...tokens.roles,finish:'sketch',cardWidth:'720px',
      canvasRoot:'w-full flex flex-col gap-4 p-5 bg-surface-base text-surface-content',
      semantic:{...tokens.roles.semantic,ink:'surface-content',inkMuted:'surface-content-muted',onInk:'base-white',surface:'surface-base',surfaceAlt:'surface-subtle',line:'border-default',accent:'brand-primary',radius:'lg',fontDisplay:'display'},
      chart:{style:'hatch',palette:['blue','green','orange','violet']}}
  },
  notes:`Everything looks drawn by hand on a whiteboard. Every border you give is redrawn as a pencil stroke, so outline things instead of shading them: a card, a box, a button or a divider is a border-2 border-ink with a rounded corner. Fill shapes with the pastel marker colours sky, rose, mint, lemon, lilac, peach, aqua and fog (bg-sky, bg-lemon); a filled shape still has its ink outline. Write in ink on white; use the strong colours blue, green, red, violet and orange only for text that must stand out, and keep at most two fills on one screen region.
A sticky note is a small box with bg-rose or bg-lemon, border-2 border-ink, a few words and a slight turn (-rotate-2 or rotate-1). Dashed outlines (border-dashed) frame a group or an empty area. Arrows and connections are a Diagram, never drawn from boxes.
The handwriting has a single weight: say importance with size (text-h1 to text-body-6) and colour, not bold. Leave plenty of white paper between parts. Buttons are outlined boxes with a short label; the main one is filled bg-sky. Fit a phone without clipping.`,
  recipes:[
    {id:'note-board',when:'A few notes or ideas grouped on a board',code:`root = Stack([board])
board = Box([Txt("Ideas", "text-h3"), notes], "w-full flex flex-col gap-4 p-5 rounded-xl border-2 border-dashed border-ink")
notes = Box([Box([Txt("Ship the beta", "text-body-3")], "p-4 rounded-md border-2 border-ink bg-lemon -rotate-2"), Box([Txt("Ask five users", "text-body-3")], "p-4 rounded-md border-2 border-ink bg-rose rotate-1"), Box([Txt("Fix sign-in", "text-body-3")], "p-4 rounded-md border-2 border-ink bg-mint -rotate-1")], "grid grid-cols-3 gap-4")`},
    {id:'flow',when:'A process or system drawn as boxes and arrows',code:`root = Stack([sheet])
sheet = Box([Txt("Sign-up flow", "text-h3"), flow], "w-full flex flex-col gap-3")
flow = Diagram([{id: "u", label: "Visitor", shape: "actor"}, {id: "f", label: "Sign-up form", tone: "blue", icon: "file-text"}, {id: "v", label: "Valid?", shape: "diamond", tone: "yellow"}, {id: "db", label: "Users", shape: "cylinder", tone: "green", icon: "database"}, {id: "e", label: "Show error", tone: "red"}], [{from: "u", to: "f"}, {from: "f", to: "v"}, {from: "v", to: "db", label: "yes"}, {from: "v", to: "e", label: "no", style: "dashed"}], null, "flow", "right")`},
    {id:'counter',when:'A small tool with buttons',code:`root = Stack([card])
$count = 0
card = Box([Txt("Cups of water", "text-h4"), Txt($count, "text-h1 text-blue"), Box([Box([Txt("−")], "px-5 py-2 rounded-md border-2 border-ink", Action([@Set($count, $count - 1)])), Box([Txt("Add a cup")], "px-5 py-2 rounded-md border-2 border-ink bg-sky", Action([@Set($count, $count + 1)]))], "flex gap-3")], "w-full max-w-[360px] mx-auto flex flex-col items-center gap-3 p-5 rounded-xl border-2 border-ink")`}
  ]
};
