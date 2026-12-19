"use client";

/**
 * Shells — complete, finished cards.
 *
 * Each shell is a whole answer in one component: a match list, a ranking, a
 * league table, a comparison, a media list, a person hero, an entity summary.
 * The markup is fixed here, written with design-system token classes
 * (bg-surface-subtle, text-h3, font-ciron, rounded-pill ...). Those classes
 * read CSS variables set from the message's design-system snapshot, so the
 * same shell is exact for every design system and never drifts per answer.
 *
 * The model supplies data only: names, numbers, entity keys, competition keys
 * and links. Every decision that used to be a prompt rule (which crest variant
 * sits on a coloured surface, which row is the leader, when a date line
 * repeats, which pill is allowed without a link) is code here.
 *
 * Anything that depends on the brand comes from design-system data:
 *   roles.headerBand / heroBackdrop / texture / heroTexture / textureOnBrand
 *   competitions[key].logo / strip / header / badge
 *   entities (teamColors) for crest, colour and short code
 *   tokens.icons for the inline SVG icons named by roles.icon*
 */

import React from "react";
import { z } from "zod/v4";
import { defineComponent } from "@openuidev/react-lang";
import { useDS, useFollowUp } from "./openui-context";
import type { ResolvedCompetition, ResolvedDesignSystem, ResolvedEntity } from "./design-system";
import { SafeSvg } from "./safe-svg";

// ============================================================================
// Primitives
// ============================================================================

const strNum = z.union([z.string(), z.number()]);
const txt = (v: unknown): string => (v === undefined || v === null ? "" : String(v));

// Bound data arrives as the database wrote it ("2026-06-29 21:30:05.386+05:30").
// A machine timestamp is shown as a date a person reads; anything already
// written for reading ("Sunday 6 September 2026") is left alone.
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function prettyDate(v: unknown, style: "short" | "long" = "short"): string {
  const raw = txt(v).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(raw);
  if (!m) return raw;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return raw;
  if (style === "short") return `${d} ${MONTHS[mo - 1].slice(0, 3)} ${y}`;
  // The calendar date as written, independent of the viewer's time zone.
  const weekday = DAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
  return `${weekday} ${d} ${MONTHS[mo - 1]} ${y}`;
}

// A text span is inline-block unless its classes already choose a display, so
// vertical margins and line clamps behave the same everywhere.
const DISPLAY_UTILITY =
  /\b(?:block|inline|inline-block|flex|inline-flex|grid|inline-grid|hidden|contents|flow-root|list-item|table)\b/;

function T({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span className={DISPLAY_UTILITY.test(className) ? className : `inline-block ${className}`}>
      {children}
    </span>
  );
}

const safeUrl = (u?: string | null): string | null =>
  typeof u === "string" && /^https?:\/\//i.test(u.trim()) ? u.trim() : null;

/** A box that becomes a link (new tab) or a follow-up button when it has a target. */
function Tap({
  url,
  prompt,
  className,
  style,
  children,
}: {
  url?: string | null;
  prompt?: string | null;
  className: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}) {
  const followUp = useFollowUp();
  const href = safeUrl(url);
  if (href) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className} style={style}>
        {children}
      </a>
    );
  }
  if (prompt && followUp) {
    return (
      <button type="button" onClick={() => followUp(prompt)} className={`${className} cursor-pointer`} style={style}>
        {children}
      </button>
    );
  }
  return (
    <div className={className} style={style}>
      {children}
    </div>
  );
}

function Icon({ role, className }: { role: "iconExternal" | "iconChevron" | "iconPlayBadge" | "iconPlay"; className: string }) {
  const ds = useDS();
  const svg = ds.iconSvg(ds.roles[role]);
  return svg ? <SafeSvg svg={svg} class={className} /> : null;
}

function Img({
  src,
  fallback,
  alt,
  className,
}: {
  src: string | null;
  fallback?: string | null;
  alt: string;
  className: string;
}) {
  const [broken, setBroken] = React.useState<string | null>(null);
  const use = src && broken !== src ? src : fallback || src;
  if (!use) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={use}
      alt={alt}
      className={className}
      onError={fallback && src ? () => use === src && setBroken(src) : undefined}
    />
  );
}

const bgImage = (url: string | null): React.CSSProperties | undefined =>
  url ? { backgroundImage: `url('${url}')` } : undefined;

/** An entity key, name or alias; unknown names keep their text and take the fallback crest. */
function useEntity(ref?: string | null): { entity: ResolvedEntity | null; name: string; short: string } {
  const ds = useDS();
  const entity = ds.resolveEntity(ref);
  const raw = txt(ref);
  return { entity, name: entity ? entity.name : raw, short: entity ? entity.short : raw.slice(0, 3).toUpperCase() };
}

function crestOf(ds: ResolvedDesignSystem, entity: ResolvedEntity | null, onColor = false): string | null {
  if (entity) return (onColor ? entity.logoOnColor : entity.logo) || ds.roleAsset("fallbackLogo");
  return ds.roleAsset("fallbackLogo");
}

/** The shared look of every shell: font, base size and line height it is measured against. */
const ROOT_STYLE: React.CSSProperties = { fontSize: "16px", lineHeight: 1.5, textAlign: "start" };

// ---------------------------------------------------------------------------
// Title band (multi-row cards only)
// ---------------------------------------------------------------------------

function TitleBand({
  title,
  season,
  centered,
  uppercase,
  competition,
}: {
  title: string;
  season?: string | null;
  centered?: boolean;
  uppercase?: boolean;
  competition?: ResolvedCompetition | null;
}) {
  const ds = useDS();
  const image = competition?.header || ds.roleAsset("headerBand");
  const layers = (
    <>
      <div
        className={`absolute inset-0 z-0 bg-cover bg-center bg-no-repeat ${image ? "" : "bg-surface-elevated"}`}
        style={bgImage(image)}
      />
      <div className="absolute inset-0 z-0 bg-overlay-black" />
    </>
  );
  if (centered) {
    return (
      <div className="relative min-h-[60px] px-4 py-2 flex items-center justify-center overflow-hidden">
        {layers}
        <T className="relative z-10 text-h3 font-ciron font-black italic text-surface-content text-center">{title}</T>
      </div>
    );
  }
  return (
    <div className="relative min-h-[60px] px-4 py-2 flex flex-col justify-center gap-0.5 overflow-hidden">
      {layers}
      <T
        className={
          uppercase
            ? "relative z-10 block w-full text-h3 font-ciron font-black italic uppercase text-surface-content leading-tight line-clamp-2 pr-1"
            : "relative z-10 block w-full text-h3 font-ciron font-black italic text-surface-content leading-tight line-clamp-2 pr-1"
        }
      >
        {title}
      </T>
      {season ? (
        <T className="relative z-10 block w-full text-body-6 font-regular text-surface-content leading-snug line-clamp-2">
          {season}
        </T>
      ) : null}
    </div>
  );
}

function EmptyState({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="bg-base-white rounded-lg p-6 flex flex-col items-center justify-center gap-1 text-center">
      <T className="text-h5 font-black italic text-base-black">{title}</T>
      <T className="text-body-6 font-regular text-surface-content-muted">{sub}</T>
    </div>
  );
}

// ============================================================================
// MatchList — fixtures, results and live matches
// ============================================================================

const matchAction = z.object({
  label: z.string().describe("Short pill label, e.g. Match Centre, Highlights, Buy Tickets, a broadcaster name"),
  url: z.string().optional().describe("Real http(s) link from the data. No link and no prompt: the pill is not drawn"),
  prompt: z.string().optional().describe("Follow-up question to send instead of opening a link"),
});

const matchRow = z.object({
  status: z.enum(["FINISHED", "UPCOMING", "LIVE"]),
  date: z.string().describe("Date line exactly as supplied, e.g. Sunday 6 September 2026"),
  home: z.string().describe("Entity key or name"),
  away: z.string().describe("Entity key or name"),
  time: z.string().optional().describe("Kick-off time, or the minute for LIVE. FINISHED defaults to FT"),
  venue: z.string().optional(),
  competition: z.string().optional().describe("Competition key; sets the mark and the strip"),
  homeScore: strNum.optional(),
  awayScore: strNum.optional(),
  actions: z.array(matchAction).optional().describe("At most two pills"),
  note: z.string().optional().describe("One small line under the teams, e.g. Arsenal win on penalties"),
});

function TeamRow({
  refName,
  score,
  showScore,
  winner,
}: {
  refName: string;
  score: string;
  showScore: boolean;
  winner: boolean;
}) {
  const ds = useDS();
  const { entity, name } = useEntity(refName);
  return (
    <div className="flex items-center gap-2">
      <div className="flex items-center gap-2 flex-1 min-w-0 overflow-hidden pr-1">
        <Img
          src={crestOf(ds, entity)}
          fallback={ds.roleAsset("fallbackLogo")}
          alt={name}
          className="w-6 h-6 shrink-0 object-contain"
        />
        <T className="text-h6 font-ciron font-black italic text-base-black leading-none truncate pr-1">{name}</T>
      </div>
      {showScore ? (
        <T
          className={
            winner
              ? "w-5 shrink-0 text-h5 font-ciron font-black italic leading-none text-center [font-variant-numeric:tabular-nums] text-base-black"
              : "w-5 shrink-0 text-h5 font-ciron font-black italic leading-none text-center [font-variant-numeric:tabular-nums] text-surface-content-muted"
          }
        >
          {score}
        </T>
      ) : null}
    </div>
  );
}

export const MatchList = defineComponent({
  name: "MatchList",
  description:
    "Finished card listing matches: results (FINISHED), fixtures (UPCOMING) and live games (LIVE), each with date line, time, venue, competition mark, both teams, score and up to two action pills. status decides the card: only LIVE shows the live badge, only FINISHED and live-in-play show scores. Rows keep the order you give. Zero matches renders the empty state.",
  props: z.object({
    matches: z.array(matchRow),
    title: z.string().optional().describe("Defaults from the statuses: Results, Fixtures, Live Matches or Matches"),
    emptyTitle: z.string().optional(),
    emptyText: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const matches = props.matches || [];
    const statuses = new Set(matches.map((m) => m.status));
    const title =
      props.title ||
      (statuses.size === 1
        ? statuses.has("FINISHED")
          ? "Results"
          : statuses.has("UPCOMING")
          ? "Fixtures"
          : "Live Matches"
        : "Matches");
    const comps = matches.map((m) => ds.resolveCompetition(m.competition));
    const shared = comps.length > 0 && comps.every((c) => c && c.key === comps[0]?.key) ? comps[0] : null;
    const texture = ds.roleAsset("texture");

    return (
      <div className="w-[var(--card-w,350px)] max-w-full rounded-lg overflow-hidden bg-surface-subtle font-sans" style={ROOT_STYLE}>
        <TitleBand title={title} centered competition={shared} />
        <div className="p-4 flex flex-col gap-4">
          {matches.map((m, i) => {
            const comp = comps[i];
            const live = m.status === "LIVE";
            const hs = txt(m.homeScore);
            const as = txt(m.awayScore);
            const showScore = m.status === "FINISHED" ? hs !== "" || as !== "" : live && hs !== "" && as !== "";
            const homeWins = live || Number(hs) > Number(as);
            const awayWins = live || Number(as) > Number(hs);
            const level = !live && Number(hs) === Number(as);
            const time = m.time || (m.status === "FINISHED" ? "FT" : live ? "In play" : "");
            const actions = (m.actions || []).filter((a) => a && a.label && (safeUrl(a.url) || a.prompt)).slice(0, 2);
            const sameDate = i > 0 && matches[i - 1].date === m.date;
            return (
              <div key={i} className="flex flex-col gap-2">
                {sameDate ? null : (
                  <T className="block text-h6 font-ciron font-black italic text-base-black">{prettyDate(m.date, "long")}</T>
                )}
                <div className="w-full rounded-lg overflow-hidden flex flex-col">
                  <div className="relative bg-base-white p-3 flex flex-col gap-3 overflow-hidden">
                    <div
                      className="absolute right-0 top-0 w-[156px] h-full z-0 bg-cover bg-right bg-no-repeat opacity-50 pointer-events-none"
                      style={bgImage(texture)}
                    />
                    <div className="relative z-10 flex items-start justify-between gap-2">
                      <div className="flex flex-col gap-1 flex-1 min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          {live ? (
                            <div className="h-5 px-2 shrink-0 inline-flex items-center rounded-sm bg-status-error">
                              <T className="text-sub-7 font-bold uppercase text-surface-content leading-none">LIVE</T>
                            </div>
                          ) : null}
                          <T className="text-h6 font-ciron font-black italic text-base-black leading-none truncate pr-1">
                            {time}
                          </T>
                        </div>
                        {m.venue ? (
                          <T className="block text-body-6 font-regular text-surface-content-muted leading-none">
                            {m.venue}
                          </T>
                        ) : null}
                      </div>
                      {comp?.logo ? (
                        <Img
                          src={comp.logo}
                          alt={comp.name}
                          className="h-5 w-auto max-w-[110px] object-contain shrink-0"
                        />
                      ) : null}
                    </div>
                    <div className="relative z-10 flex flex-col gap-2.5">
                      <TeamRow refName={m.home} score={hs} showScore={showScore} winner={homeWins || level} />
                      <TeamRow refName={m.away} score={as} showScore={showScore} winner={awayWins || level} />
                      {m.note ? (
                        <T className="block text-body-7 font-regular text-surface-content-muted leading-snug">
                          {m.note}
                        </T>
                      ) : null}
                    </div>
                  </div>
                  <div
                    className={`h-14 p-3 flex items-center justify-center gap-2 rounded-b-lg overflow-hidden bg-cover bg-center bg-no-repeat ${
                      comp?.strip ? "" : "bg-surface-elevated"
                    }`}
                    style={bgImage(comp?.strip || null)}
                  >
                    {actions[0] ? (
                      <Tap
                        url={actions[0].url}
                        prompt={actions[0].prompt}
                        className="flex-1 min-w-0 flex items-center justify-center h-8 px-2 border-2 border-surface-subtle rounded-pill"
                      >
                        <T className="text-sub-7 font-bold uppercase text-surface-subtle leading-none whitespace-nowrap truncate">
                          {actions[0].label}
                        </T>
                      </Tap>
                    ) : null}
                    {actions[1] ? (
                      <>
                        <div className="w-px h-8 bg-border-inverse opacity-50 shrink-0" />
                        <Tap
                          url={actions[1].url}
                          prompt={actions[1].prompt}
                          className="flex-1 min-w-0 flex items-center justify-center gap-1.5 h-8 px-2 border-2 border-surface-subtle rounded-pill"
                        >
                          <T className="text-sub-7 font-bold uppercase text-surface-subtle leading-none whitespace-nowrap truncate">
                            {actions[1].label}
                          </T>
                          {safeUrl(actions[1].url) ? (
                            <Icon role="iconExternal" className="w-3.5 h-3.5 shrink-0 text-surface-subtle" />
                          ) : null}
                        </Tap>
                      </>
                    ) : null}
                  </div>
                </div>
                {i === matches.length - 1 ? null : (
                  <div className="w-full border-t border-border-inverse opacity-50 mt-2" />
                )}
              </div>
            );
          })}
          {matches.length === 0 ? (
            <EmptyState
              title={props.emptyTitle || "No matches found"}
              sub={props.emptyText || "Check back soon for fixtures and results."}
            />
          ) : null}
        </div>
      </div>
    );
  },
});

// ============================================================================
// StatLeaderboard — ranked people on one stat
// ============================================================================

const leaderRow = z.object({
  lastName: z.string().describe("Family name, or the whole name when there is only one"),
  values: z.array(strNum).describe("One short number per column, same order as columns"),
  firstName: z.string().optional(),
  rank: strNum.optional().describe("Copied from the data; shared ranks repeat"),
  entity: z.string().optional().describe("Entity key or name for the crest"),
  extra: z.string().optional().describe("Further stats on one small line, e.g. 2 AST · 1,980 MIN"),
});

function LeaderRow({
  row,
  columns,
  showRank,
  leader,
}: {
  row: z.infer<typeof leaderRow>;
  columns: string[];
  showRank: boolean;
  leader: boolean;
}) {
  const ds = useDS();
  const { entity, short } = useEntity(row.entity);
  return (
    <div
      className={
        leader
          ? "min-h-14 px-3 py-2 flex items-center gap-3 bg-base-white border-b-2 border-border-strong"
          : "min-h-14 px-3 py-2 flex items-center gap-3 bg-base-white border-b border-border-inverse"
      }
    >
      {showRank ? (
        <>
          <T className="w-5 shrink-0 text-h5 font-black italic text-base-black leading-none text-center">
            {txt(row.rank)}
          </T>
          <div className="w-px h-4 bg-border-inverse shrink-0" />
        </>
      ) : null}
      <div className="flex flex-col justify-center flex-1 min-w-0 overflow-hidden pr-1">
        {row.firstName ? (
          <T className="block text-h6 font-ciron font-black italic text-base-black leading-none truncate pr-1">
            {row.firstName}
          </T>
        ) : null}
        <T
          className={
            row.firstName
              ? "block text-h6 font-ciron font-black italic text-base-black leading-none truncate pr-1 mt-0.5"
              : "block text-h6 font-ciron font-black italic text-base-black leading-none truncate pr-1"
          }
        >
          {row.lastName}
        </T>
        {row.extra ? (
          <T className="block text-body-7 font-regular text-surface-content-muted leading-snug line-clamp-2 mt-1">
            {row.extra}
          </T>
        ) : null}
      </div>
      {row.entity ? (
        <div className="w-8 shrink-0 flex items-center justify-center">
          <Img
            src={crestOf(ds, entity)}
            fallback={ds.roleAsset("fallbackLogo")}
            alt={short}
            className="w-6 h-6 shrink-0 object-contain"
          />
        </div>
      ) : null}
      {columns.map((label, c) => (
        <div key={c} className="w-8 shrink-0 flex flex-col items-center">
          <T className="text-h5 font-ciron font-black italic text-base-black text-center leading-none [font-variant-numeric:tabular-nums]">
            {txt(row.values?.[c])}
          </T>
          <T className="text-sub-6 font-ciron font-bold text-base-black text-center leading-none mt-1">{label}</T>
        </div>
      ))}
    </div>
  );
}

export const StatLeaderboard = defineComponent({
  name: "StatLeaderboard",
  description:
    "Finished ranking card for five or more people on a stat (top scorers, assists, cards): title band, then one row each with rank, two-line name, crest and up to three short number columns. Longer or extra stats go in the row's extra line. Never scrolls sideways.",
  props: z.object({
    title: z.string().describe("Two or three words, e.g. Goals, BWSL Top Scorers"),
    columns: z.array(z.string()).describe("Column labels, at most three, very short: G, GP, A"),
    rows: z.array(leaderRow),
    season: z.string().optional().describe("Own line under the title, e.g. BWSL · Season 2026/27"),
    competition: z.string().optional().describe("Only when every row belongs to one competition with its own header"),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const rows = props.rows || [];
    const columns = (props.columns || []).slice(0, 3);
    const showRank = rows.length > 0 && rows.every((r) => txt(r.rank) !== "");
    const leaderIndex = rows.findIndex((r) => txt(r.rank) === "1");
    return (
      <div className="w-full max-w-[var(--card-w,330px)] rounded-lg overflow-hidden flex flex-col font-sans" style={ROOT_STYLE}>
        <TitleBand
          title={props.title}
          season={props.season}
          uppercase
          competition={ds.resolveCompetition(props.competition)}
        />
        {rows.map((row, i) => (
          <LeaderRow key={i} row={row} columns={columns} showRank={showRank} leader={i === leaderIndex} />
        ))}
        {rows.length === 0 ? <EmptyState title="Nothing to rank yet" sub="Check back once the season is under way." /> : null}
      </div>
    );
  },
});

// ============================================================================
// CompareTable — two to four entities on the same stats
// ============================================================================

const compareColumn = z.object({
  name: z.string().describe("Short display name, e.g. Man City"),
  entity: z.string().optional().describe("Entity key or name for the crest"),
});
const compareRow = z.object({
  label: z.string().describe("Stat name in full words"),
  values: z.array(strNum).describe("One value per column"),
  lowerWins: z.boolean().optional().describe("true when the lowest value is best (goals conceded)"),
});

/** A comparable score for a cell: a plain number, or a W-D-L record as points. */
function cellScore(v: string): number | null {
  const t = v.trim();
  if (/^[+-]?[\d,]*\.?\d+%?$/.test(t)) return parseFloat(t.replace(/[,%]/g, ""));
  const record = t.match(/^(\d+)-(\d+)-(\d+)$/);
  if (record) return Number(record[1]) * 3 + Number(record[2]);
  return null;
}

function CompareHead({ column, narrow }: { column: z.infer<typeof compareColumn>; narrow: boolean }) {
  const ds = useDS();
  const { entity } = useEntity(column.entity || column.name);
  return (
    <div
      className={
        narrow
          ? "w-12 shrink-0 flex flex-col items-center gap-1 min-w-0"
          : "w-14 shrink-0 flex flex-col items-center gap-1 min-w-0"
      }
    >
      <Img
        src={crestOf(ds, entity)}
        fallback={ds.roleAsset("fallbackLogo")}
        alt={column.name}
        className="w-6 h-6 object-contain"
      />
      <T className="w-full text-center text-sub-7 font-bold text-base-black truncate">{column.name}</T>
    </div>
  );
}

export const CompareTable = defineComponent({
  name: "CompareTable",
  description:
    "Finished comparison card for two to four clubs or people on the same stats: one column each (crest and short name), one row per stat. The best value in a row is emphasised by weight only. Always fits the card; five or more entities use StatLeaderboard instead.",
  props: z.object({
    title: z.string(),
    columns: z.array(compareColumn).describe("Two to four entities"),
    rows: z.array(compareRow),
    season: z.string().optional(),
    labelHeader: z.string().optional().describe("Heading of the label column, default Stat"),
    competition: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const columns = (props.columns || []).slice(0, 4);
    const narrow = columns.length >= 4;
    return (
      <div className="w-full max-w-[var(--card-w,350px)] rounded-lg overflow-hidden bg-base-white flex flex-col font-sans" style={ROOT_STYLE}>
        <TitleBand title={props.title} season={props.season} competition={ds.resolveCompetition(props.competition)} />
        <div className="flex items-end gap-1 px-3 py-2 bg-surface-subtle">
          <T className="flex-1 min-w-0 text-sub-7 font-bold text-surface-content-muted truncate">
            {props.labelHeader || "Stat"}
          </T>
          {columns.map((c, i) => (
            <CompareHead key={i} column={c} narrow={narrow} />
          ))}
        </div>
        <div className="flex flex-col divide-y divide-border-inverse">
          {(props.rows || []).map((row, r) => {
            const values = columns.map((_, i) => txt(row.values?.[i]));
            const scores = values.map(cellScore);
            const numeric = scores.length > 0 && scores.every((n) => n !== null);
            const nums = scores.map((n) => (n === null ? NaN : n));
            const best = numeric ? (row.lowerWins ? Math.min(...nums) : Math.max(...nums)) : null;
            return (
              <div key={r} className="min-h-10 px-3 py-2 flex items-center gap-1">
                <T className="flex-1 min-w-0 text-body-6 font-regular text-base-black leading-snug line-clamp-2">
                  {row.label}
                </T>
                {values.map((v, i) => {
                  const bold = best !== null && nums[i] === best;
                  const width = narrow ? "w-12" : "w-14";
                  return (
                    <T
                      key={i}
                      className={
                        bold
                          ? `${width} shrink-0 text-center text-sub-6 font-black text-base-black [font-variant-numeric:tabular-nums]`
                          : `${width} shrink-0 text-center text-sub-6 font-regular text-base-black [font-variant-numeric:tabular-nums]`
                      }
                    >
                      {v}
                    </T>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    );
  },
});

// ============================================================================
// LeagueTable — standings
// ============================================================================

const tableRow = z.object({
  rank: strNum,
  entity: z.string().describe("Entity key or name"),
  values: z.array(strNum).describe("One value per column, same order as columns"),
});

function TableRow({ row, columns, leader }: { row: z.infer<typeof tableRow>; columns: string[]; leader: boolean }) {
  const ds = useDS();
  const { entity, name } = useEntity(row.entity);
  const rowBg = leader ? "bg-surface-subtle" : "bg-base-white";
  return (
    <tr className={`h-10 border-b border-border-inverse ${rowBg}`}>
      <td
        className={`sticky left-0 z-10 w-8 px-2 text-center text-sub-6 font-bold text-base-black [font-variant-numeric:tabular-nums] ${rowBg} ${
          leader ? "border-l-4 border-base-black" : ""
        }`}
      >
        {txt(row.rank)}
      </td>
      <td className={`sticky left-8 z-10 w-[150px] px-2 ${rowBg}`}>
        <div className="flex items-center gap-2 min-w-0 overflow-hidden pr-1">
          <Img
            src={crestOf(ds, entity)}
            fallback={ds.roleAsset("fallbackLogo")}
            alt={name}
            className="w-5 h-5 shrink-0 object-contain"
          />
          <T className={leader ? "text-sub-6 font-black text-base-black truncate" : "text-sub-6 font-bold text-base-black truncate"}>
            {name}
          </T>
        </div>
      </td>
      {columns.map((label, c) =>
        c === 0 ? (
          <td
            key={c}
            className={`w-11 px-2 text-center text-sub-6 font-black text-base-black [font-variant-numeric:tabular-nums] ${rowBg}`}
          >
            {txt(row.values?.[c])}
          </td>
        ) : (
          <td
            key={c}
            className={
              label.length > 1
                ? "w-11 px-2 text-center text-sub-6 font-regular text-base-black [font-variant-numeric:tabular-nums]"
                : "w-9 px-2 text-center text-sub-6 font-regular text-base-black [font-variant-numeric:tabular-nums]"
            }
          >
            {txt(row.values?.[c])}
          </td>
        )
      )}
    </tr>
  );
}

export const LeagueTable = defineComponent({
  name: "LeagueTable",
  description:
    "Finished standings card for three or more teams: title band, sticky position and club columns, the first stat column (points) emphasised, further columns scroll sideways with a swipe hint. The leader row is highlighted in grey automatically. Only for a real league table; other comparisons use CompareTable or StatLeaderboard.",
  props: z.object({
    title: z.string().describe("e.g. BWSL Table"),
    columns: z.array(z.string()).describe("Stat column labels, points first: PTS, P, W, D, L, GD"),
    rows: z.array(tableRow),
    season: z.string().optional(),
    competition: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const columns = props.columns || [];
    const rows = props.rows || [];
    const leaderIndex = rows.findIndex((r) => txt(r.rank) === "1");
    const leader = leaderIndex >= 0 ? leaderIndex : 0;
    const natural = 32 + 150 + columns.reduce((w, label, c) => w + (c === 0 || label.length > 1 ? 44 : 36), 0);
    return (
      <div className="w-full max-w-[var(--card-w,350px)] rounded-lg overflow-hidden bg-surface-elevated flex flex-col font-sans" style={ROOT_STYLE}>
        <TitleBand title={props.title} season={props.season} competition={ds.resolveCompetition(props.competition)} />
        <div className="relative w-full overflow-x-auto bg-base-white [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <table className="w-full border-collapse" style={{ minWidth: `${Math.max(430, natural)}px` }}>
            <thead className="bg-surface-subtle">
              <tr className="h-9">
                <th className="sticky left-0 z-20 w-8 px-2 text-center text-sub-7 font-bold text-base-black bg-surface-subtle">
                  #
                </th>
                <th className="sticky left-8 z-20 w-[150px] px-2 text-left text-sub-7 font-bold text-base-black bg-surface-subtle">
                  Club
                </th>
                {columns.map((label, c) =>
                  c === 0 ? (
                    <th key={c} className="w-11 px-2 text-center text-sub-7 font-black text-base-black bg-surface-subtle">
                      {label}
                    </th>
                  ) : (
                    <th
                      key={c}
                      className={
                        label.length > 1
                          ? "w-11 px-2 text-center text-sub-7 font-bold text-base-black"
                          : "w-9 px-2 text-center text-sub-7 font-bold text-base-black"
                      }
                    >
                      {label}
                    </th>
                  )
                )}
              </tr>
            </thead>
            <tbody className="bg-base-white">
              {rows.map((row, i) => (
                <TableRow key={i} row={row} columns={columns} leader={i === leader} />
              ))}
            </tbody>
          </table>
        </div>
        <T className="px-3 py-2 bg-base-white text-body-7 font-regular text-surface-content-muted">
          Swipe for more stats →
        </T>
      </div>
    );
  },
});

// ============================================================================
// MediaList — news and video
// ============================================================================

const mediaItem = z.object({
  title: z.string(),
  image: z.string().optional().describe("Thumbnail: a real image URL from the data or an asset key"),
  date: z.string().optional(),
  competition: z.string().optional().describe("Competition key; draws the badge"),
  badge: z.string().optional().describe("Badge text when there is no competition, one to three words"),
  duration: z.string().optional().describe("Video length, e.g. 10:04. Present = video card with play badge"),
  url: z.string().optional().describe("Article or watch page link. Never the image URL"),
});

function MediaCard({ item, last }: { item: z.infer<typeof mediaItem>; last: boolean }) {
  const ds = useDS();
  const comp = ds.resolveCompetition(item.competition);
  const badge = comp ? comp.name : item.badge;
  const image = ds.resolveAsset(item.image);
  const isVideo = !!item.duration;
  return (
    <div className="flex flex-col gap-4">
      <Tap url={item.url} className="flex flex-col gap-3">
        {image ? (
          <div className="relative w-full aspect-[16/9] max-h-[180px] rounded-md overflow-hidden">
            <Img
              src={image}
              fallback={ds.roleAsset("headerBand")}
              alt={item.title}
              className="absolute inset-0 z-0 w-full h-full object-cover"
            />
            {isVideo ? (
              <>
                <div className="absolute left-3 top-3 z-10 pointer-events-none">
                  <Icon role="iconPlayBadge" className="w-[45px] h-[45px] text-surface-content" />
                </div>
                <div className="absolute right-3 bottom-3 z-10 h-6 flex items-center gap-1 px-2 rounded-pill bg-overlay-black-strong backdrop-blur-[4px]">
                  <Icon role="iconPlay" className="w-3.5 h-3.5 text-surface-content" />
                  <T className="text-sub-6 font-bold text-surface-content leading-none">{item.duration}</T>
                </div>
              </>
            ) : null}
          </div>
        ) : null}
        <div className="flex flex-col gap-1">
          {badge ? (
            <div
              className={`self-start h-6 inline-flex items-center px-2 rounded-sm ${comp ? "" : "bg-surface-high"}`}
              style={comp ? { background: comp.badge } : undefined}
            >
              <T className="text-sub-6 font-bold text-surface-content leading-none">{badge}</T>
            </div>
          ) : null}
          <T className="block text-sub-5 font-bold text-base-black line-clamp-2">{item.title}</T>
          {item.date ? (
            <T className="block text-body-6 font-regular text-surface-content-muted leading-none">{prettyDate(item.date)}</T>
          ) : null}
        </div>
      </Tap>
      {last ? null : <div className="w-full border-t border-border-inverse" />}
    </div>
  );
}

export const MediaList = defineComponent({
  name: "MediaList",
  description:
    "Finished card listing news articles or videos: title band, then one block per item with thumbnail, competition badge, headline and date. A duration makes the item a video (play badge and time pill). The whole item is one tap target when it has a url.",
  props: z.object({
    title: z.string().describe("Two or three words, e.g. Latest Videos, Arsenal News"),
    items: z.array(mediaItem),
    competition: z.string().optional(),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const items = props.items || [];
    return (
      <div className="w-full max-w-[var(--card-w,350px)] rounded-lg overflow-hidden bg-surface-elevated flex flex-col font-sans" style={ROOT_STYLE}>
        <TitleBand title={props.title} centered competition={ds.resolveCompetition(props.competition)} />
        <div className="bg-surface-subtle p-4 flex flex-col gap-4">
          {items.map((item, i) => (
            <MediaCard key={i} item={item} last={i === items.length - 1} />
          ))}
          {items.length === 0 ? <EmptyState title="Nothing here yet" sub="Check back soon for the latest." /> : null}
        </div>
      </div>
    );
  },
});

// ============================================================================
// Stat panels shared by the single-entity shells
// ============================================================================

const statPair = z.object({ label: z.string(), value: strNum });

function StatTileGrid({ stats }: { stats: z.infer<typeof statPair>[] }) {
  return (
    <div className="relative z-10 grid grid-cols-3 gap-2">
      {stats.map((s, i) => (
        <div
          key={i}
          className="min-h-[72px] px-2 py-2 rounded-md bg-base-white flex flex-col items-center justify-center gap-1"
        >
          {/* A long value (a date, a country) steps down in size and may wrap; it never leaves its tile. */}
          <T
            className={`${
              txt(s.value).length > 6 ? "text-h6" : "text-h4"
            } max-w-full font-ciron font-black italic text-base-black text-center leading-none [font-variant-numeric:tabular-nums] [overflow-wrap:anywhere]`}
          >
            {txt(s.value)}
          </T>
          <T className="text-sub-7 font-bold text-surface-content-muted text-center line-clamp-2">{s.label}</T>
        </div>
      ))}
    </div>
  );
}

// ============================================================================
// PlayerHero — one person
// ============================================================================

export const PlayerHero = defineComponent({
  name: "PlayerHero",
  description:
    "Finished hero card for one person: name on the entity's colour, crest, short code, position, country, outlined shirt number, photo, then every supplied stat and an optional profile button. Up to four stats sit in one row; five or more become a three-column grid. Without a photo it becomes a compact identity card. No title band.",
  props: z.object({
    firstName: z.string(),
    lastName: z.string(),
    entity: z.string().describe("Entity key or name; sets the colour and crest"),
    stats: z.array(statPair).describe("Every supplied stat, numbers only"),
    position: z.string().optional(),
    jersey: strNum.optional(),
    photo: z.string().optional().describe("Real photo URL from the data. Omit when there is none"),
    countryShort: z.string().optional().describe("e.g. ENG"),
    flag: z.string().optional().describe("Real flag image URL from the data"),
    profileUrl: z.string().optional().describe("Real profile link; without it the button is not drawn"),
    profileLabel: z.string().optional().describe("Button label, default View Full Profile"),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const { entity, short } = useEntity(props.entity);
    const stats = props.stats || [];
    const photo = safeUrl(props.photo);
    const flag = safeUrl(props.flag);
    const light = entity ? entity.isLight : false;
    const rgb = entity ? entity.rgb : "60,60,60";
    const jersey = txt(props.jersey);
    const hasCountry = !!(flag || props.countryShort);
    return (
      <div className="font-sans w-[var(--card-w,320px)] max-w-full" style={ROOT_STYLE}>
        <div
          className="rounded-2xl overflow-hidden flex flex-col w-full"
          style={{ backgroundColor: entity ? entity.bg : ds.colors.surfaceHigh }}
        >
          <div
            className={
              light
                ? "relative overflow-hidden flex flex-col text-base-black"
                : "relative overflow-hidden flex flex-col text-surface-content"
            }
          >
            <div
              className="absolute inset-0 z-0 bg-cover bg-center bg-no-repeat pointer-events-none"
              style={bgImage(ds.roleAsset("heroBackdrop"))}
            />
            <div className="relative z-20 px-4 pt-5 flex flex-col mb-3">
              <T className="block text-[32px] leading-none font-ciron font-black italic">{props.firstName}</T>
              <T className="block text-[32px] leading-none font-ciron font-black italic mt-1">{props.lastName}</T>
            </div>
            <div className={photo ? "relative z-20 px-4 pt-0 flex flex-col gap-2" : "relative z-20 px-4 pt-0 pb-4 flex flex-col gap-2"}>
              <div className="flex items-center gap-2 min-w-0">
                <Img
                  src={crestOf(ds, entity, true)}
                  fallback={ds.roleAsset("fallbackLogo")}
                  alt={short}
                  className="w-8 h-8 shrink-0 object-contain"
                />
                <T className="text-sub-5 font-bold leading-none shrink-0">{short}</T>
                {props.position ? (
                  <>
                    <div className="w-px h-5 bg-border-inverse mx-1 shrink-0" />
                    <T className="text-h6 font-ciron font-black italic leading-none whitespace-nowrap">
                      {props.position}
                    </T>
                  </>
                ) : null}
              </div>
              {hasCountry ? (
                <div className="flex items-center gap-2">
                  {flag ? (
                    <div className="w-6 h-6 rounded-circle overflow-hidden shrink-0">
                      <Img src={flag} alt={props.countryShort || "Flag"} className="w-full h-full object-cover" />
                    </div>
                  ) : null}
                  {props.countryShort ? (
                    <T className="text-sub-5 font-bold leading-none">{props.countryShort}</T>
                  ) : null}
                </div>
              ) : null}
            </div>
            {photo && jersey ? (
              <T
                className={
                  light
                    ? "absolute left-8 top-[200px] z-0 text-[110px] font-ciron font-black italic leading-none whitespace-nowrap -translate-x-1/2 rotate-90 origin-center text-transparent [-webkit-text-stroke:2px_rgba(0,0,0,0.9)] pointer-events-none"
                    : "absolute left-8 top-[200px] z-0 text-[110px] font-ciron font-black italic leading-none whitespace-nowrap -translate-x-1/2 rotate-90 origin-center text-transparent [-webkit-text-stroke:2px_rgba(255,255,255,0.9)] pointer-events-none"
                }
              >
                {jersey}
              </T>
            ) : null}
            {photo ? (
              <>
                <Img
                  src={photo}
                  fallback={ds.roleAsset("fallbackPhoto")}
                  alt={`${props.firstName} ${props.lastName}`}
                  className="relative z-10 w-full h-[300px] object-cover object-top mt-3"
                />
                <div
                  className="absolute bottom-0 inset-x-0 h-16 z-20 pointer-events-none"
                  style={{
                    backgroundImage: `linear-gradient(to top,rgba(${rgb},0.95) 0%,rgba(${rgb},0.4) 45%,transparent 100%)`,
                  }}
                />
              </>
            ) : null}
          </div>
          {stats.length > 0 || safeUrl(props.profileUrl) ? (
            <div className="relative w-full bg-surface-subtle flex flex-col items-center py-4 gap-3 overflow-hidden">
              <div
                className="absolute inset-0 z-0 bg-cover bg-center bg-no-repeat opacity-[0.24] pointer-events-none"
                style={bgImage(ds.roleAsset("heroTexture"))}
              />
              {/* The single row is for a few short numbers. More stats, or any
                  value with words in it, get the tile grid, which has room. */}
              {stats.length > 4 || stats.some((st) => txt(st.value).length > 6) ? (
                <div className="relative z-10 w-full px-3">
                  <StatTileGrid stats={stats} />
                </div>
              ) : stats.length > 0 ? (
                <div className="relative z-10 w-full px-2 flex items-start">
                  {stats.map((s, i) => (
                    <div key={i} className="flex items-start flex-1 min-w-0">
                      <div
                        className={
                          i === 0
                            ? "w-px h-12 bg-border-inverse rotate-[15deg] shrink-0 opacity-0"
                            : "w-px h-12 bg-border-inverse rotate-[15deg] shrink-0"
                        }
                      />
                      <div className="flex flex-col items-center flex-1 min-w-0">
                        <T className="text-h3 font-ciron font-black italic text-base-black text-center [font-variant-numeric:tabular-nums]">
                          {txt(s.value)}
                        </T>
                        <T className="block text-sub-7 font-bold text-surface-content-muted text-center [word-spacing:9999px]">
                          {s.label}
                        </T>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
              {safeUrl(props.profileUrl) ? (
                <>
                  <div className="relative z-10 w-full border-t border-border-inverse" />
                  <Tap
                    url={props.profileUrl}
                    className="relative z-10 flex items-center justify-center gap-1 w-[168px] h-8 px-3 rounded-pill"
                    style={{ backgroundImage: ds.gradients.horiz1 }}
                  >
                    <T className="text-sub-6 font-bold uppercase text-surface-content leading-none">
                      {props.profileLabel || "View Full Profile"}
                    </T>
                    <Icon role="iconChevron" className="w-5 h-5 text-surface-content" />
                  </Tap>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    );
  },
});

// ============================================================================
// EntitySeason — one club's season summary
// ============================================================================

const factPair = z.object({ label: z.string(), value: z.string() });

export const EntitySeason = defineComponent({
  name: "EntitySeason",
  description:
    "Finished summary card for one club or organisation: name on its own colour with crest, season and position pill, then a three-column grid of number tiles and a list of text facts (stadium, head coach). Numbers go in stats, anything with words goes in facts. No title band.",
  props: z.object({
    entity: z.string().describe("Entity key or name"),
    stats: z.array(statPair).describe("Short numeric values only: 55, +43, 18-1-3"),
    season: z.string().optional().describe("e.g. 2025/2026"),
    positionLabel: z.string().optional().describe("e.g. 1st Place"),
    facts: z.array(factPair).optional().describe("Text facts, one row each"),
  }),
  component: ({ props }) => {
    const ds = useDS();
    const { entity, name } = useEntity(props.entity);
    const light = entity ? entity.isLight : false;
    const facts = props.facts || [];
    const stats = props.stats || [];
    return (
      <div className="w-[var(--card-w,320px)] max-w-full rounded-2xl overflow-hidden flex flex-col font-sans bg-surface-subtle" style={ROOT_STYLE}>
        <div
          className={
            light
              ? "relative overflow-hidden px-4 py-4 flex flex-col gap-3 text-base-black"
              : "relative overflow-hidden px-4 py-4 flex flex-col gap-3 text-surface-content"
          }
          style={{ backgroundColor: entity ? entity.bg : ds.colors.surfaceHigh }}
        >
          <div
            className="absolute inset-0 z-0 bg-cover bg-center bg-no-repeat opacity-10 pointer-events-none"
            style={bgImage(ds.roleAsset("textureOnBrand"))}
          />
          <div className="relative z-10 flex items-start gap-3">
            <div className="flex-1 min-w-0 overflow-hidden pr-1">
              <T className="block text-h2 font-ciron font-black italic">{name}</T>
            </div>
            {props.season ? (
              <T
                className={
                  light
                    ? "text-body-6 font-bold text-base-black whitespace-nowrap shrink-0"
                    : "text-body-6 font-bold text-surface-content whitespace-nowrap shrink-0"
                }
              >
                {props.season}
              </T>
            ) : null}
          </div>
          <div className="relative z-10 flex items-center gap-3">
            <Img
              src={crestOf(ds, entity, true)}
              fallback={ds.roleAsset("fallbackLogo")}
              alt={name}
              className="w-10 h-10 shrink-0 object-contain"
            />
            {props.positionLabel ? (
              <div className="h-7 px-3 inline-flex items-center rounded-pill bg-overlay-black">
                <T className="text-sub-6 font-bold text-surface-content whitespace-nowrap">{props.positionLabel}</T>
              </div>
            ) : null}
          </div>
        </div>
        <div className="relative overflow-hidden p-3 bg-surface-subtle flex flex-col gap-3">
          <div
            className="absolute inset-0 z-0 bg-cover bg-center bg-no-repeat opacity-10 pointer-events-none"
            style={bgImage(ds.roleAsset("heroTexture"))}
          />
          {stats.length > 0 ? <StatTileGrid stats={stats} /> : null}
          {facts.length > 0 ? (
            <div className="relative z-10 rounded-md bg-base-white px-3 flex flex-col">
              {facts.map((f, i) => (
                <div
                  key={i}
                  className={i === 0 ? "h-10 flex items-center gap-3" : "h-10 flex items-center gap-3 border-t border-border-inverse"}
                >
                  <T className="text-sub-7 font-bold uppercase text-surface-content-muted whitespace-nowrap shrink-0">
                    {f.label}
                  </T>
                  <T className="flex-1 min-w-0 text-sub-5 font-bold text-base-black text-right truncate">{f.value}</T>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    );
  },
});

// ============================================================================

export const SHELL_COMPONENTS = [
  MatchList,
  StatLeaderboard,
  CompareTable,
  LeagueTable,
  MediaList,
  PlayerHero,
  EntitySeason,
];

/** Shells are complete cards: the root canvas draws no frame around them. */
export const SHELL_NAMES = new Set(SHELL_COMPONENTS.map((c) => c.name));
