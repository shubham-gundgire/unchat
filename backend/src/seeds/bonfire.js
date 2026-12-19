const base = require('../generated/fallback.json');
const tokens = base.tokens;

// Poster lettering: an ink outline with a short stacked drop, for cream headings on a coloured ground.
const OUTLINE = 'rgb(20 13 10) -2px -2px 0, rgb(20 13 10) 2px -2px 0, rgb(20 13 10) -2px 2px 0, rgb(20 13 10) 2px 2px 0, rgb(20 13 10) 0 -2.5px 0, rgb(20 13 10) 0 2.5px 0, rgb(20 13 10) -2.5px 0 0, rgb(20 13 10) 2.5px 0 0, rgb(20 13 10) 3px 4px 0, rgb(20 13 10) 4px 5px 0, rgb(20 13 10) 5px 6px 0';

module.exports = {
  ...base, id:'bonfire', slug:'bonfire', name:'Bonfire', version:'1.0.0',
  description:'Loud poster style. Fire red ground, cream cards with heavy ink outlines and hard drop shadows, yellow buttons and tall condensed headlines.',
  fontLinks:[{family:'Anton',href:'/fonts/bonfire/bonfire.css'}],
  competitions:{},
  tokens:{
    ...tokens,
    colors:{...tokens.colors,
      'base-black':'20 13 10','base-white':'255 255 255','base-neutral':'110 98 92',
      'surface-base':'226 36 27','surface-elevated':'255 243 225','surface-overlay':'255 243 225','surface-high':'255 250 240','surface-subtle':'250 232 206',
      'surface-content':'20 13 10','surface-content-muted':'20 13 10 / 0.66',
      'border-default':'20 13 10','border-inverse':'255 243 225',
      'brand-primary':'255 197 49','brand-secondary':'20 13 10',
      'status-success':'34 160 84','status-error':'226 36 27','status-warning':'255 197 49','status-info':'77 139 255',
      fire:'226 36 27', ember:'176 22 16', cream:'255 243 225', ink:'20 13 10', sun:'255 197 49', flame:'255 77 28', sky:'77 139 255', blush:'244 172 168', char:'20 13 10', paper:'255 255 255'},
    fonts:{...tokens.fonts,body:'"Bricolage Grotesque", ui-sans-serif, system-ui, sans-serif',sans:'"Bricolage Grotesque", ui-sans-serif, system-ui, sans-serif',display:'Anton, Impact, "Arial Narrow Bold", sans-serif',mono:'ui-monospace, SFMono-Regular, Menlo, monospace'},
    fontSize:{...tokens.fontSize,h1:'64px',h2:'44px',h3:'32px',h4:'24px'},
    radius:{...tokens.radius,sm:'8px',md:'10px',lg:'14px',xl:'20px'},
    shadows:{...tokens.shadows,hard:'4px 4px 0 0 rgb(20 13 10)',soft:'3px 3px 0 0 rgb(20 13 10)',lift:'6px 6px 0 0 rgb(20 13 10)'},
    textShadows:{outline:OUTLINE},
    roles:{...tokens.roles,cardWidth:'760px',
      canvasRoot:'w-full flex flex-col gap-5 p-6 bg-surface-base text-surface-content',
      semantic:{...tokens.roles.semantic,ink:'surface-content',inkMuted:'surface-content-muted',onInk:'cream',surface:'surface-elevated',surfaceAlt:'surface-subtle',line:'border-default',accent:'brand-primary',radius:'lg',fontDisplay:'display'},
      chart:{style:'block',palette:['flame','sun','sky','ink']}}
  },
  notes:`A loud poster. The ground is fire red (bg-fire); everything sits on cream cards (bg-cream) with a heavy ink outline (border-2 border-ink), a rounded corner (rounded-lg) and a hard drop shadow (shadow-hard; shadow-lift for the one card that matters most). Inside a card, divide parts with dashed ink lines (border-dashed border-ink/30).
Headlines are tall condensed capitals: font-display uppercase leading-none, in ink on cream. A headline written straight on the red ground is text-cream with text-shadow-outline, the outlined poster lettering. Body text is font-sans in ink; quiet text is text-surface-content-muted. A small label above a headline is a tag: a pill of bg-sun, border-2 border-ink, shadow-soft and font-display uppercase text.
A card's header band may be coloured (bg-sun, bg-flame or bg-sky) with a border-b-2 border-ink under it; a softer panel is bg-blush. A dark highlight card is bg-char with text-cream. Buttons are rounded-md boxes with border-2 border-ink and shadow-soft: the main one bg-sun with font-bold, a quiet one bg-cream. A code line is font-mono text-cream on bg-char in a rounded-md box. Numbered steps sit in small circles of bg-sun with an ink outline. Keep generous space between cards and fit a phone without clipping.`,
  recipes:[
    {id:'hero',when:'A headline section with a call to action',code:`root = Stack([hero])
hero = Box([Box([Txt("Step 1", "font-display uppercase text-body-4")], "px-3 py-0.5 rounded-pill border-2 border-ink bg-sun shadow-soft"), Txt("Pick a track.", "font-display uppercase text-h1 leading-none text-cream text-shadow-outline"), Box([Txt("Join", "font-bold")], "px-6 py-3 rounded-md border-2 border-ink bg-sun shadow-soft", {url: "https://example.org"})], "w-full flex flex-col items-center gap-5 p-8 bg-fire")`},
    {id:'card',when:'A card with a coloured header band and a list',code:`root = Stack([card])
card = Box([Box([Box([Txt("01", "font-display text-body-3 text-cream")], "w-8 h-8 flex items-center justify-center rounded-md bg-ink"), Txt("Renderer", "font-display uppercase text-h3 leading-none text-cream text-shadow-outline")], "flex items-center gap-3 px-5 py-3 bg-sun border-b-2 border-ink"), Box([Txt("Make it render somewhere new.", "font-display uppercase text-h4 leading-none"), Box([Icon("circle-check", "w-5 h-5 text-flame"), Txt("Reads the language and draws native UI", "font-semibold text-body-4")], "flex items-center gap-2")], "flex flex-col gap-3 p-5")], "w-full rounded-lg border-2 border-ink bg-cream shadow-hard overflow-hidden")`},
    {id:'stat',when:'A few big numbers',code:`root = Stack([row])
row = Box([Box([Txt("Prize pool", "font-display uppercase text-body-4"), Txt("$30K", "font-display text-h2 leading-none")], "flex flex-col gap-1 p-5 rounded-lg border-2 border-ink bg-cream shadow-hard"), Box([Txt("Days left", "font-display uppercase text-body-4 text-cream"), Txt("2", "font-display text-h2 leading-none text-sun")], "flex flex-col gap-1 p-5 rounded-lg border-2 border-ink bg-char shadow-hard")], "grid grid-cols-2 gap-4")`}
  ]
};
