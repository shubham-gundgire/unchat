const base = require('../generated/fallback.json');
const tokens = base.tokens;

module.exports = {
  ...base, id:'paprika', slug:'paprika', name:'Paprika', version:'1.0.0',
  description:'Bright food-app style. A cool grey ground, white rounded cards with soft shadows, one coral-red accent for headers, tags and full-width pill buttons, photo-led cards with a dark fade and bold white words.',
  fontLinks:[{family:'Poppins',href:'/fonts/paprika/paprika.css'}],
  competitions:{},
  tokens:{
    ...tokens,
    colors:{...tokens.colors,
      'base-black':'28 28 34','base-white':'255 255 255','base-neutral':'128 130 140',
      'surface-base':'244 245 248','surface-elevated':'255 255 255','surface-overlay':'255 255 255','surface-high':'255 255 255','surface-subtle':'254 237 237',
      'surface-content':'28 28 34','surface-content-muted':'28 28 34 / 0.55',
      'border-default':'28 28 34 / 0.08','border-inverse':'255 255 255 / 0.2',
      'brand-primary':'240 68 72','brand-secondary':'28 28 34',
      'status-success':'52 168 60','status-error':'224 49 56','status-warning':'245 166 35','status-info':'240 68 72',
      snow:'244 245 248', chili:'240 68 72', ember:'214 46 52', blush:'254 237 237', ink:'28 28 34', paper:'255 255 255',
      muted:'28 28 34 / 0.55', faint:'28 28 34 / 0.35', line:'28 28 34 / 0.08', star:'255 184 0', leaf:'52 168 60', char:'20 20 24'},
    fonts:{...tokens.fonts,body:'Poppins, ui-sans-serif, system-ui, sans-serif',sans:'Poppins, ui-sans-serif, system-ui, sans-serif',display:'Poppins, ui-sans-serif, system-ui, sans-serif',mono:'ui-monospace, SFMono-Regular, Menlo, monospace'},
    fontSize:{...tokens.fontSize,h1:'40px',h2:'30px',h3:'24px',h4:'18px'},
    radius:{...tokens.radius,sm:'8px',md:'12px',lg:'16px',xl:'24px'},
    shadows:{...tokens.shadows,card:'0 4px 18px rgb(28 28 34 / 0.07)',lift:'0 14px 34px rgb(28 28 34 / 0.12)',chili:'0 8px 20px rgb(240 68 72 / 0.35)'},
    gradients:{
      fade:'linear-gradient(180deg, rgb(0 0 0 / 0) 25%, rgb(0 0 0 / 0.72) 100%)',
      side:'linear-gradient(90deg, rgb(0 0 0 / 0.66) 0%, rgb(0 0 0 / 0.1) 75%)',
      heat:'linear-gradient(160deg, rgb(244 82 86) 0%, rgb(214 46 52) 100%)'},
    roles:{...tokens.roles,cardWidth:'760px',
      canvasRoot:'w-full flex flex-col gap-5 p-5 bg-snow text-ink',
      semantic:{...tokens.roles.semantic,ink:'surface-content',inkMuted:'surface-content-muted',onInk:'paper',surface:'surface-elevated',surfaceAlt:'surface-subtle',line:'border-default',accent:'brand-primary',radius:'lg',fontDisplay:'display'},
      chart:{style:'bar',palette:['chili','star','leaf','ink']}}
  },
  notes:`A bright, appetising food app. The ground is cool grey (bg-snow); everything sits on white cards (bg-paper rounded-lg shadow-card), no hard borders (at most border border-line). The top of an app is a coral header (bg-heat or bg-chili text-paper, rounded-b-xl) holding a small "Deliver to" or location line, a round avatar or icon button and a white search pill (bg-paper text-ink rounded-pill, a search icon and a chili filter button).
Headings are font-semibold text-ink, small and tidy: text-h4 for a section with a chili "All >" link on the right (text-body-6 text-chili). Body text is text-body-6 text-muted.
One accent, chili. The main button is a full-width pill: rounded-pill bg-chili text-paper font-semibold shadow-chili, py-3. A quiet button is bg-blush text-chili. Chips are pills of bg-paper text-ink shadow-card; the chosen one is bg-chili text-paper. Categories are a row of small square white tiles (rounded-md shadow-card) with a chili line icon and a label under it; the chosen tile has a chili underline or chili fill.
Photo cards lead with the picture: an Img that fills a rounded-lg box, a dark fade (absolute inset-0 bg-fade) and bold white words on it, with a chili tag in a corner (bg-chili text-paper text-body-7 font-semibold px-3 py-1 rounded-tl-md). List rows are white cards with a rounded photo on the left, a bold name, a small muted type, then a star (text-star fill-star) with the rating and a map-pin with the distance, and a chevron-right at the end. Success is leaf green, ratings are star yellow. A bottom tab bar (white, four icons with labels, the chosen one chili) suits a phone-shaped app. Keep rounded corners everywhere and fit a phone without clipping.`,
  recipes:[
    {id:'header',when:'A coral app header with location and search',code:`root = Stack([head])
head = Box([Box([Box([Txt("Deliver to", "text-body-7 text-paper/80"), Txt("Veena Nagar, near MR10", "text-body-5 font-semibold")], "flex flex-col"), Box([Icon("bell", "w-5 h-5")], "w-10 h-10 flex items-center justify-center rounded-circle bg-paper/20")], "flex items-center justify-between"), Box([Icon("search", "w-4 h-4 text-muted"), Txt("Search for a dish", "flex-1 text-body-6 text-muted"), Box([Icon("sliders-horizontal", "w-4 h-4 text-paper")], "w-9 h-9 flex items-center justify-center rounded-pill bg-chili")], "flex items-center gap-3 pl-4 pr-1 py-1 rounded-pill bg-paper text-ink")], "w-full flex flex-col gap-4 p-5 rounded-b-xl bg-heat text-paper")`},
    {id:'categories',when:'A row of category tiles',code:`root = Stack([row])
$cat = "Burger"
row = Box([@Each([{k: "Burger", i: "beef"}, {k: "Chicken", i: "drumstick"}, {k: "Noodle", i: "soup"}, {k: "Ice cream", i: "ice-cream-cone"}, {k: "Juice", i: "cup-soda"}], "c", Box([Box([Icon(c.i, "w-6 h-6 " + ($cat == c.k ? "text-paper" : "text-chili"))], "w-14 h-14 flex items-center justify-center rounded-md shadow-card " + ($cat == c.k ? "bg-chili" : "bg-paper")), Txt(c.k, "text-body-7 " + ($cat == c.k ? "text-chili font-semibold" : "text-muted"))], "flex flex-col items-center gap-2", Action([@Set($cat, c.k)])))], "w-full flex gap-4 overflow-x-auto")`},
    {id:'row',when:'A restaurant list row',code:`root = Stack([row])
row = Box([Box([Icon("utensils", "w-7 h-7 text-chili")], "w-20 h-20 shrink-0 flex items-center justify-center rounded-md bg-blush"), Box([Txt("Dessert Show Cafe", "text-body-5 font-semibold"), Txt("Bakery", "text-body-7 text-muted"), Box([Icon("star", "w-3.5 h-3.5 text-star fill-star"), Txt("4.6", "text-body-7 font-medium"), Icon("map-pin", "w-3.5 h-3.5 text-chili ml-2"), Txt("1.2 km", "text-body-7 text-muted")], "flex items-center gap-1")], "flex-1 min-w-0 flex flex-col gap-1"), Icon("chevron-right", "w-5 h-5 text-faint")], "w-full flex items-center gap-4 p-3 rounded-lg bg-paper shadow-card")`}
  ]
};
