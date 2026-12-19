const base = require('../generated/fallback.json');
const tokens = base.tokens;

module.exports = {
  ...base, id:'lilac', slug:'lilac', name:'Lilac', version:'1.0.0',
  description:'Soft service-site style. Lavender ground with misty violet gradients, white rounded cards, one violet accent, pill buttons with a round arrow, small sparkle labels and a dark navy band.',
  fontLinks:[{family:'Outfit',href:'/fonts/lilac/lilac.css'}],
  competitions:{},
  tokens:{
    ...tokens,
    colors:{...tokens.colors,
      'base-black':'24 22 48','base-white':'255 255 255','base-neutral':'110 106 140',
      'surface-base':'243 240 255','surface-elevated':'255 255 255','surface-overlay':'255 255 255','surface-high':'255 255 255','surface-subtle':'236 232 255',
      'surface-content':'24 22 48','surface-content-muted':'24 22 48 / 0.58',
      'border-default':'92 62 245 / 0.12','border-inverse':'255 255 255 / 0.14',
      'brand-primary':'92 62 245','brand-secondary':'24 22 48',
      'status-success':'22 163 74','status-error':'225 45 75','status-warning':'245 158 11','status-info':'92 62 245',
      lilac:'243 240 255', mist:'236 232 255', violet:'92 62 245', iris:'139 118 255', ink:'24 22 48', night:'20 18 38', paper:'255 255 255',
      muted:'24 22 48 / 0.58', faint:'24 22 48 / 0.38', line:'92 62 245 / 0.12', star:'255 180 0', mint:'22 163 74'},
    fonts:{...tokens.fonts,body:'Outfit, ui-sans-serif, system-ui, sans-serif',sans:'Outfit, ui-sans-serif, system-ui, sans-serif',display:'Outfit, ui-sans-serif, system-ui, sans-serif',mono:'ui-monospace, SFMono-Regular, Menlo, monospace'},
    fontSize:{...tokens.fontSize,h1:'56px',h2:'40px',h3:'30px',h4:'22px'},
    radius:{...tokens.radius,sm:'10px',md:'14px',lg:'20px',xl:'28px'},
    shadows:{...tokens.shadows,soft:'0 10px 30px rgb(92 62 245 / 0.08)',lift:'0 22px 50px rgb(92 62 245 / 0.16)',glow:'0 10px 24px rgb(92 62 245 / 0.35)'},
    gradients:{
      haze:'linear-gradient(120deg, rgb(226 219 255) 0%, rgb(246 244 255) 42%, rgb(216 230 255) 100%)',
      bloom:'radial-gradient(60% 80% at 15% 20%, rgb(206 194 255) 0%, rgb(243 240 255) 60%)',
      dusk:'linear-gradient(135deg, rgb(92 62 245) 0%, rgb(139 118 255) 100%)'},
    roles:{...tokens.roles,cardWidth:'760px',
      canvasRoot:'w-full flex flex-col gap-5 p-6 bg-lilac text-ink',
      semantic:{...tokens.roles.semantic,ink:'surface-content',inkMuted:'surface-content-muted',onInk:'paper',surface:'surface-elevated',surfaceAlt:'surface-subtle',line:'border-default',accent:'brand-primary',radius:'lg',fontDisplay:'display'},
      chart:{style:'line',palette:['violet','iris','star','ink']}}
  },
  notes:`A soft, friendly service site. The ground is lavender (bg-lilac); a hero or a call-to-action sits on a misty gradient (bg-haze or bg-bloom) or a solid violet panel (bg-dusk text-paper). Content sits on white cards: bg-paper rounded-lg (rounded-xl for big panels) with shadow-soft and plenty of padding; never hard borders, at most border border-line.
Headings are font-semibold text-ink with tight leading (leading-[1.1]), large but not shouting: text-h1 for a hero, text-h2 for a section. Body text is text-body-5 text-muted. Above each section heading put a small label: a sparkle icon (Icon "sparkles", w-3.5 h-3.5 text-violet) beside text-body-6 text-ink.
One accent, violet. The main button is a pill (rounded-pill bg-violet text-paper font-medium shadow-glow) that starts with a white circle holding an arrow (w-7 h-7 rounded-circle bg-paper text-violet, Icon "arrow-right"); a quiet button is a pill of bg-mist text-violet. Chips and tags are small pills of bg-mist text-violet; the chosen one is bg-violet text-paper. Ratings use filled stars in text-star.
Lists of services are numbered rows (01, 02 … in text-faint) divided by border-b border-line, with an arrow-up-right at the end; the open row grows into a white card. Stats sit in a row of small cards: a tiny muted label over a big font-semibold number. A dark band (bg-night text-paper) holds testimonials as white cards. Location or contact cards carry a violet circle with a white icon. Keep rounded corners everywhere and fit a phone without clipping.`,
  recipes:[
    {id:'hero',when:'A hero with a call to action and a rating',code:`root = Stack([hero])
hero = Box([Box([Icon("sparkles", "w-3.5 h-3.5 text-violet"), Txt("Spotless spaces, stress-free living", "text-body-6")], "flex items-center gap-2"), Txt("Premium services you can count on", "text-h1 font-semibold leading-[1.1] text-ink text-center max-w-[560px]"), Txt("Friendly people, careful work and attention to detail.", "text-body-5 text-muted text-center"), Box([Box([Icon("arrow-right", "w-4 h-4")], "w-7 h-7 flex items-center justify-center rounded-circle bg-paper text-violet"), Txt("Book today", "text-body-5 font-medium")], "flex items-center gap-3 pl-1.5 pr-5 py-1.5 rounded-pill bg-violet text-paper shadow-glow"), Box([Icon("star", "w-4 h-4 text-star fill-star"), Txt("5.0 from 50+ reviews", "text-body-6 font-medium")], "flex items-center gap-1.5")], "w-full flex flex-col items-center gap-5 p-10 rounded-xl bg-haze")`},
    {id:'services',when:'A numbered list of services, one open',code:`root = Stack([list])
$open = 1
list = Box([@Each(["Residential", "Commercial and office", "Move in or out"], "s", Box([Box([Txt("0" + (@Find(["Residential", "Commercial and office", "Move in or out"], s) + 1), "text-body-5 text-faint w-8"), Txt(s, "flex-1 text-h4 font-semibold"), Icon("arrow-up-right", "w-5 h-5 text-muted")], "flex items-center gap-4")], "py-5 border-b border-line", Action([@Set($open, @Find(["Residential", "Commercial and office", "Move in or out"], s))])))], "w-full flex flex-col p-6 rounded-xl bg-paper shadow-soft")`},
    {id:'stats',when:'A row of figures',code:`root = Stack([row])
row = Box([@Each([{k: "Happy families", v: "500+"}, {k: "Satisfaction", v: "99%"}, {k: "Homes cleaned", v: "1,000+"}], "s", Box([Txt(s.k, "text-body-7 text-muted"), Txt(s.v, "text-h2 font-semibold leading-none")], "flex flex-col gap-3 p-5 rounded-lg bg-paper shadow-soft"))], "w-full grid grid-cols-3 gap-4")`}
  ]
};
