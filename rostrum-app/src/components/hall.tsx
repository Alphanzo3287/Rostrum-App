// =====================================================================
// The Rostrum · src/components/hall.tsx
// Batch C2 — Live Debate Hall (concept panel 1).
// Pure presentational pieces composed by ChamberScreen during the live
// phase: glass competitor cards (prop left / opp right), the center floor
// stage with the amphitheater backdrop, and the gallery / audience-vote /
// judges row + "The Floor" stat strip beneath.
//
// Data only — no fake numbers. Everything maps to real RPCs:
//   profiles            -> win rate / followers / reputation
//   floor_stats         -> speaking seconds, evidence count, next up
//   audience_tally/votes-> the prop vs opp bar
//   debate_segments     -> round label + "has the floor"
// =====================================================================
import React, { useState, useEffect } from 'react';
import { C, ui, mono, display, a, solidGold, ghostBtn, field } from '../lib/theme';
import { VideoTile } from './VideoTile';
import type { RoomMember } from '../lib/useRoom';
import type { Profile, Side, Team } from '../lib/types';
import type { FloorStats } from '../lib/api';
import { getMyTeams, getSideIdentity, setSideCustomIdentity, setSideTeam, type SideIdentity } from '../lib/api';
import { shareOrigin } from '../lib/native';

const STAGE_BACKDROP = '/stage-backdrop.jpg';

/* side palette → emerald for Proposition, coral for Opposition (concept). */
function sideTone(side: Side) {
  return side === 'prop'
    ? { base: C.jade, hi: C.jadeHi, label: 'Proposition' }
    : { base: C.garnet, hi: C.garnetHi, label: 'Opposition' };
}

const fmtN = (n: number) => (n ?? 0).toLocaleString();
const fmtK = (n: number) => {
  n = n ?? 0;
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1).replace(/\.0$/, '') + 'K';
  return String(n);
};
const clock = (secs: number) => {
  secs = Math.max(0, Math.floor(secs ?? 0));
  return `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
};
function hueOf(s: string) { let h = 0; for (let i = 0; i < (s || '').length; i++) h = s.charCodeAt(i) + ((h << 5) - h); return Math.abs(h) % 360; }

/* ---- small initials avatar (members carry no avatar_url) ---- */
export function Initials({ name, size = 30, url }: { name: string; size?: number; url?: string | null }) {
  if (url) return (
    <img src={url} alt={name} style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
  );
  const h = hueOf(name || '?');
  const init = (name || '?').split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div style={{ width: size, height: size, borderRadius: '50%', flexShrink: 0, display: 'grid', placeItems: 'center',
      fontFamily: ui, fontWeight: 700, fontSize: size * 0.38, color: '#0A0E16',
      background: `linear-gradient(145deg, hsl(${h} 45% 62%), hsl(${(h + 38) % 360} 40% 42%))` }}>{init}</div>
  );
}

/* ============================ COMPETITOR CARD ============================ */
export function CompetitorCard({ side, member, profile, hasFloor, speakingSecs, segTotal, onProfile, onContextMenu, bind }: {
  side: Side;
  member?: RoomMember;
  profile?: Profile;
  hasFloor: boolean;
  speakingSecs: number;
  segTotal: number;
  onProfile?: (handle?: string | null) => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  bind?: React.HTMLAttributes<HTMLDivElement>;
}) {
  const t = sideTone(side);
  const name = profile?.display_name || member?.name || t.label;
  const handle = profile?.handle ?? member?.handle ?? null;
  const rank = profile?.rank || 'Debater';
  const pts = profile?.points ?? 0;
  const wins = profile?.wins ?? 0, losses = profile?.losses ?? 0;
  const winRate = wins + losses > 0 ? Math.round((wins / (wins + losses)) * 100) : null;
  const followers = profile?.follower_count ?? 0;
  const fill = segTotal > 0 ? Math.min(1, speakingSecs / segTotal) : 0;
  const interactive = !!(member && bind);

  return (
    <div {...(interactive ? bind : {})} style={{ position: 'relative', display: 'flex', flexDirection: 'column', borderRadius: 20, overflow: 'hidden',
      background: `linear-gradient(180deg, ${a(t.base, '14')}, ${a(C.panel, 'CC')} 42%)`,
      border: `1px solid ${a(t.base, hasFloor ? '66' : '33')}`,
      cursor: interactive ? 'pointer' : 'default',
      boxShadow: hasFloor ? `0 0 0 1px ${a(t.base, '40')}, 0 18px 50px ${a(t.base, '24')}` : `0 14px 40px ${a('#000000', '40')}` }}
      onContextMenu={member && onContextMenu ? (e) => { e.preventDefault(); onContextMenu(e); } : undefined}>

      {/* side eyebrow */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px 8px' }}>
        <span style={{ fontFamily: ui, fontWeight: 800, fontSize: 10.5, letterSpacing: '.16em', textTransform: 'uppercase', color: t.hi }}>
          {t.label}
        </span>
        {member
          ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 9px', borderRadius: 999,
              background: a(C.garnet, '1F'), border: `1px solid ${a(C.garnet, '55')}` }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: C.garnet, animation: 'pulse 1.5s infinite' }} />
              <span style={{ fontFamily: ui, fontWeight: 800, fontSize: 9.5, letterSpacing: '.1em', color: C.garnetHi }}>LIVE</span>
            </span>
          : <span style={{ fontFamily: ui, fontSize: 10, color: C.faint, letterSpacing: '.04em' }}>Waiting</span>}
      </div>

      {/* video / waiting podium */}
      <div style={{ position: 'relative', margin: '0 12px', borderRadius: 14, overflow: 'hidden',
        aspectRatio: '4 / 3', background: C.base2, border: `1px solid ${C.hair}`,
        display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {member
          ? <div style={{ position: 'absolute', inset: 0 }}><VideoTile member={member} active={hasFloor} size="stage" /></div>
          : <WaitingPodium tone={t} />}
      </div>

      {/* identity */}
      <div style={{ padding: '12px 14px 4px', cursor: interactive ? 'pointer' : 'default' }}
        title={interactive ? `${name} — hover or tap for options` : undefined}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <span style={{ fontFamily: ui, fontWeight: 700, fontSize: 17, color: C.ink, whiteSpace: 'nowrap',
            overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>
          <span title="Verified debater" style={{ width: 15, height: 15, flexShrink: 0, borderRadius: '50%',
            background: C.gold, color: '#fff', display: 'grid', placeItems: 'center', fontSize: 9, fontWeight: 900 }}>✓</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginTop: 3, fontFamily: ui, fontSize: 12, color: C.dim }}>
          <span>{rank}</span>
          <span style={{ color: C.warning }}>🏆 {fmtN(pts)}</span>
        </div>
      </div>

      {/* stat chips */}
      <div style={{ display: 'flex', gap: 8, padding: '8px 14px 0' }}>
        <StatChip label="Win Rate" value={winRate == null ? '—' : `${winRate}%`} />
        <StatChip label="Followers" value={fmtK(followers)} />
      </div>

      {/* speaking bar */}
      <div style={{ padding: '12px 14px 14px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 }}>
          <span style={{ fontFamily: ui, fontSize: 12, fontWeight: 600, color: hasFloor ? t.hi : C.faint }}>
            {hasFloor ? 'Speaking' : member ? 'On the bench' : 'Waiting'}
          </span>
          <span style={{ fontFamily: mono, fontSize: 12, color: hasFloor ? C.ink : C.faint }}>{clock(speakingSecs)}</span>
        </div>
        <div style={{ height: 7, borderRadius: 999, background: a(C.faint, '24'), overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${Math.round(fill * 100)}%`,
            background: `linear-gradient(90deg, ${t.base}, ${t.hi})`,
            boxShadow: hasFloor ? `0 0 12px ${a(t.base, '99')}` : 'none', transition: 'width .8s ease' }} />
        </div>
      </div>
    </div>
  );
}

function StatChip({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ flex: 1, padding: '7px 10px', borderRadius: 10, background: C.glass, border: `1px solid ${C.hair}` }}>
      <div style={{ fontFamily: ui, fontSize: 9.5, letterSpacing: '.04em', textTransform: 'uppercase', color: C.faint }}>{label}</div>
      <div style={{ fontFamily: ui, fontSize: 14, fontWeight: 700, color: C.ink, marginTop: 1 }}>{value}</div>
    </div>
  );
}

function WaitingPodium({ tone }: { tone: { base: string; hi: string } }) {
  return (
    <div style={{ display: 'grid', placeItems: 'center', padding: '10px 0',
      background: `radial-gradient(120% 90% at 50% 25%, ${a(tone.base, '1F')}, transparent 70%)` }}>
      <div style={{ textAlign: 'center' }}>
        <div style={{ width: 56, height: 40, margin: '0 auto', borderRadius: '6px 6px 3px 3px',
          background: `linear-gradient(180deg, ${C.panel2}, ${C.base})`, border: `1px solid ${a(tone.base, '55')}`,
          boxShadow: `0 0 26px ${a(tone.base, '40')}`, position: 'relative' }}>
          <span style={{ position: 'absolute', top: -7, left: '50%', transform: 'translateX(-50%)',
            width: 22, height: 7, background: tone.hi, borderRadius: 3, opacity: .85 }} />
        </div>
        <div style={{ fontFamily: ui, fontSize: 11.5, color: C.faint, marginTop: 10 }}>Waiting for speaker</div>
      </div>
    </div>
  );
}

/* ============================== FLOOR STAGE ============================== */
export function FloorStage({ roundLabel, countdown, hasFloorSide, assembling, children, presenting, presenterName, spotlight, spotlightName }: {
  roundLabel: string;
  countdown: string;
  hasFloorSide: Side | null;
  assembling?: boolean;
  children?: React.ReactNode;   // WinnerOverlay / voting indicator overlays
  presenting?: React.ReactNode; // slides / screen-share content — takes over the stage when present
  presenterName?: string | null;
  spotlight?: React.ReactNode;  // a spotlighted person's video — takes over the stage for everyone
  spotlightName?: string | null;
}) {
  const tone = hasFloorSide ? sideTone(hasFloorSide) : null;

  if (!presenting && spotlight) {
    return (
      <div style={{ position: 'relative', borderRadius: 18, overflow: 'hidden',
        width: '100%', aspectRatio: '16 / 9', border: `1px solid ${C.hair}`, background: '#000' }}>
        <div style={{ position: 'absolute', inset: 0 }}>{spotlight}</div>
        <span style={{ position: 'absolute', top: 10, left: 10, zIndex: 2, padding: '4px 11px', borderRadius: 999,
          background: a('#000000', 'A6'), border: `1px solid ${C.hairHi}`,
          fontFamily: ui, fontSize: 10.5, fontWeight: 700, color: '#fff', display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: C.warning }} />
          Spotlight{spotlightName ? ` · ${spotlightName}` : ''}
        </span>
        {children}
      </div>
    );
  }

  if (presenting) {
    return (
      <div style={{ position: 'relative', borderRadius: 18, overflow: 'hidden',
        width: '100%', aspectRatio: '16 / 9', border: `1px solid ${C.hair}`, background: '#000' }}>
        <div style={{ position: 'absolute', inset: 0 }}>{presenting}</div>
        <span style={{ position: 'absolute', top: 10, left: 10, zIndex: 2, padding: '4px 11px', borderRadius: 999,
          background: a('#000000', 'A6'), border: `1px solid ${C.hairHi}`,
          fontFamily: ui, fontSize: 10.5, fontWeight: 700, color: '#fff', display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: C.jade }} />
          Presenting{presenterName ? ` · ${presenterName}` : ''}
        </span>
        {children}
      </div>
    );
  }

  return (
    <div style={{ position: 'relative', borderRadius: 18, overflow: 'hidden', minHeight: 0,
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      border: `1px solid ${C.hair}`, background: C.base2 }}>
      {/* amphitheater backdrop — stage only */}
      <div aria-hidden style={{ position: 'absolute', inset: 0,
        backgroundImage: `url(${STAGE_BACKDROP})`, backgroundSize: 'cover', backgroundPosition: 'center 38%' }} />
      <div aria-hidden style={{ position: 'absolute', inset: 0,
        background: `radial-gradient(90% 70% at 50% 30%, ${a(C.base, '40')}, ${a(C.base, 'D9')} 78%)` }} />
      {tone && <div aria-hidden style={{ position: 'absolute', inset: 0,
        background: `radial-gradient(70% 50% at 50% 50%, ${a(tone.base, '1F')}, transparent 70%)` }} />}

      {/* content */}
      <div style={{ position: 'relative', textAlign: 'center', padding: '22px 16px' }}>
        <span style={{ display: 'inline-block', padding: '5px 14px', borderRadius: 999, marginBottom: 16,
          fontFamily: ui, fontWeight: 700, fontSize: 10.5, letterSpacing: '.14em', textTransform: 'uppercase',
          color: C.ink, background: a(C.base, 'B3'), border: `1px solid ${C.hairHi}`, backdropFilter: 'blur(6px)' }}>
          {roundLabel}
        </span>

        <div style={{ fontFamily: mono, fontWeight: 700, fontSize: 'clamp(40px, 7vw, 64px)', lineHeight: 1,
          color: C.ink, letterSpacing: '-.02em', textShadow: `0 6px 30px ${a('#000000', '80')}` }}>
          {countdown}
        </div>
        <div style={{ fontFamily: ui, fontSize: 12, letterSpacing: '.06em', textTransform: 'uppercase',
          color: C.dim, marginTop: 8 }}>{assembling ? 'Debate begins soon' : 'Time Remaining'}</div>

        <div style={{ marginTop: 18, fontFamily: ui, fontWeight: 800, fontSize: 12.5, letterSpacing: '.14em',
          textTransform: 'uppercase', color: tone ? tone.hi : C.warning }}>
          {hasFloorSide ? `${sideTone(hasFloorSide).label} has the floor` : assembling ? 'The hall is filling' : 'The floor is open'}
        </div>

        {/* gold floor emblem */}
        <div style={{ marginTop: 18, display: 'flex', justifyContent: 'center' }}>
          <svg width="62" height="34" viewBox="0 0 62 34" fill="none" aria-hidden>
            <path d="M31 2L58 12H4L31 2Z" fill={C.warning} opacity="0.92" />
            <rect x="10" y="14" width="6" height="14" fill={C.warning} opacity="0.85" />
            <rect x="22" y="14" width="6" height="14" fill={C.warning} opacity="0.85" />
            <rect x="34" y="14" width="6" height="14" fill={C.warning} opacity="0.85" />
            <rect x="46" y="14" width="6" height="14" fill={C.warning} opacity="0.85" />
            <rect x="4" y="30" width="54" height="3" rx="1.5" fill={C.warning} opacity="0.92" />
          </svg>
        </div>
      </div>

      {children}
    </div>
  );
}

/* =========================== HOST / MOD / JUDGE TOP ROW =========================== */
export function HostTopRow({ host, mod, judgeCount, onProfile, right, onModContextMenu, hideJudge, personBind }: {
  host?: RoomMember; mod?: RoomMember; judgeCount: number;
  onProfile?: (handle?: string | null) => void; right?: React.ReactNode;
  onModContextMenu?: (e: React.MouseEvent) => void; hideJudge?: boolean;
  personBind?: (m: RoomMember) => React.HTMLAttributes<HTMLElement>;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 18, padding: '4px 0 12px', flexWrap: 'wrap' }}>
      <SeatPill member={host} label="Host" tone={C.warning} glow onProfile={onProfile}
        bind={host && personBind ? personBind(host) : undefined} />
      <SeatPill member={mod} label="Moderator" tone={C.gold} onProfile={onProfile} onContextMenu={onModContextMenu}
        bind={mod && personBind ? personBind(mod) : undefined} />
      {!hideJudge && (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '6px 12px', borderRadius: 12,
          background: C.glass, border: `1px solid ${C.hair}` }}>
          <span style={{ width: 26, height: 26, borderRadius: '50%', display: 'grid', placeItems: 'center',
            border: `1.5px dashed ${C.hairHi}`, color: C.faint, fontSize: 13 }}>⚖</span>
          <span style={{ fontFamily: ui, fontSize: 11.5, color: C.dim }}>
            {judgeCount > 0 ? `${judgeCount} ${judgeCount === 1 ? 'Judge' : 'Judges'}` : 'Open Judge'}
          </span>
        </span>
      )}
      {right && <div style={{ marginLeft: 6 }}>{right}</div>}
    </div>
  );
}

function SeatPill({ member, label, tone, glow, onProfile, onContextMenu, bind }: {
  member?: RoomMember; label: string; tone: string; glow?: boolean; onProfile?: (h?: string | null) => void;
  onContextMenu?: (e: React.MouseEvent) => void; bind?: React.HTMLAttributes<HTMLElement>;
}) {
  const interactive = !!(member && bind);
  return (
    <span {...(interactive ? bind : {})}
      onContextMenu={member && onContextMenu ? (e) => { e.preventDefault(); onContextMenu(e); } : undefined}
      title={member ? `${member.name} — hover or tap for options` : `Open ${label}`}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 9, padding: '6px 12px 6px 6px', borderRadius: 999,
        background: member ? a(tone, '14') : C.glass, border: `1px solid ${member ? a(tone, '55') : C.hair}`,
        cursor: interactive ? 'pointer' : 'default' }}>
      {member
        ? <span style={{ borderRadius: '50%', boxShadow: glow ? `0 0 0 2px ${C.base}, 0 0 14px ${a(tone, '99')}` : 'none' }}>
            <Initials name={member.name} size={28} />
          </span>
        : <span style={{ width: 28, height: 28, borderRadius: '50%', border: `1.5px dashed ${C.hairHi}`,
            display: 'grid', placeItems: 'center', color: C.faint, fontSize: 16, lineHeight: 1 }}>+</span>}
      <span style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.15 }}>
        <span style={{ fontFamily: ui, fontSize: 9, letterSpacing: '.1em', textTransform: 'uppercase', color: tone }}>{label}</span>
        <span style={{ fontFamily: ui, fontSize: 12.5, fontWeight: 600, color: member ? C.ink : C.faint, maxWidth: 120,
          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {member ? member.name.split(' ')[0] : 'Open seat'}{member?.pro ? ' 👑' : ''}</span>
      </span>
    </span>
  );
}

/* ============================== BOTTOM ROW ============================== */
export function GalleryStrip({ audience, onProfile, onMemberContextMenu, personBind }: {
  audience: RoomMember[]; onProfile?: (h?: string | null) => void;
  onMemberContextMenu?: (e: React.MouseEvent, m: RoomMember) => void;
  personBind?: (m: RoomMember) => React.HTMLAttributes<HTMLElement>;
}) {
  const GAL = 9;
  return (
    <Panel title={`Gallery · ${audience.length} watching`}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        {audience.length === 0
          ? <span style={{ fontFamily: ui, fontSize: 12, color: C.faint }}>Empty for now.</span>
          : audience.slice(0, GAL).map(m => (
              <span key={m.identity} {...(personBind ? personBind(m) : {})}
                onContextMenu={onMemberContextMenu ? (e) => { e.preventDefault(); onMemberContextMenu(e, m); } : undefined}
                title={`${m.name} — hover or tap for options`} style={{ cursor: personBind ? 'pointer' : 'default' }}>
                <Initials name={m.name} size={28} />
              </span>
            ))}
        {audience.length > GAL &&
          <span style={{ width: 28, height: 28, borderRadius: '50%', display: 'grid', placeItems: 'center',
            background: C.panel2, color: C.dim, fontFamily: mono, fontSize: 10.5 }}>+{audience.length - GAL}</span>}
      </div>
    </Panel>
  );
}

export function AudienceVoteStrip({ tally, myVote, canVote, onVote, propLabel, oppLabel }: {
  tally: { prop: number; opp: number }; myVote: Side | null; canVote: boolean;
  onVote: (side: Side) => void; propLabel?: string; oppLabel?: string;
}) {
  const total = tally.prop + tally.opp;
  const pp = total > 0 ? Math.round((tally.prop / total) * 100) : 50;
  const op = 100 - pp;
  const Btn = ({ side, pct }: { side: Side; pct: number }) => {
    const t = sideTone(side);
    const mine = myVote === side;
    const label = side === 'prop' ? (propLabel || t.label) : (oppLabel || t.label);
    return (
      <button disabled={!canVote} onClick={() => canVote && onVote(side)}
        style={{ background: 'none', border: 'none', padding: 0, textAlign: side === 'prop' ? 'left' : 'right',
          cursor: canVote ? 'pointer' : 'default', flex: 1, minWidth: 0 }}>
        <span style={{ fontFamily: ui, fontSize: 11, fontWeight: 600, color: t.hi,
          display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {mine ? '✓ ' : ''}{label}</span>
        <div style={{ fontFamily: ui, fontWeight: 800, fontSize: 18, color: C.ink }}>{pct}%</div>
      </button>
    );
  };
  return (
    <Panel title="Audience Vote">
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10 }}>
        <Btn side="prop" pct={pp} />
        <span style={{ fontFamily: ui, fontSize: 11, color: C.faint, paddingBottom: 4 }}>vs</span>
        <Btn side="opp" pct={op} />

      </div>
      <div style={{ display: 'flex', height: 9, borderRadius: 999, overflow: 'hidden', margin: '8px 0 6px', gap: 2 }}>
        <div style={{ width: `${pp}%`, background: `linear-gradient(90deg, ${C.jade}, ${C.jadeHi})`, transition: 'width .8s ease' }} />
        <div style={{ width: `${op}%`, background: `linear-gradient(90deg, ${C.garnetHi}, ${C.garnet})`, transition: 'width .8s ease' }} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: ui, fontSize: 10.5, color: C.faint }}>
        <span>{fmtN(total)} votes</span>
        <span>{myVote ? `You voted ${sideTone(myVote).label}` : canVote ? 'Tap a side to vote' : 'Voting closed'}</span>
      </div>
    </Panel>
  );
}

export function JudgesStrip({ judges, onProfile, onJudgeContextMenu, personBind }: {
  judges: RoomMember[]; onProfile?: (h?: string | null) => void;
  onJudgeContextMenu?: (e: React.MouseEvent, m: RoomMember) => void;
  personBind?: (m: RoomMember) => React.HTMLAttributes<HTMLElement>;
}) {
  return (
    <Panel title={`Judges · ${judges.length}`}>
      <div style={{ display: 'flex', gap: 10 }}>
        {judges.length === 0
          ? <span style={{ fontFamily: ui, fontSize: 12, color: C.faint }}>No judges seated.</span>
          : judges.slice(0, 5).map((j, i) => (
                <div key={j.identity} {...(personBind ? personBind(j) : {})}
                  onContextMenu={onJudgeContextMenu ? (e) => { e.preventDefault(); onJudgeContextMenu(e, j); } : undefined}
                  title={`${j.name} — hover or tap for options`} style={{ textAlign: 'center', cursor: personBind ? 'pointer' : 'default' }}>
                  <div style={{ position: 'relative', display: 'inline-block' }}>
                    <Initials name={j.name} size={34} />
                    <span style={{ position: 'absolute', bottom: -2, right: -2, width: 15, height: 15, borderRadius: '50%',
                      background: C.panel2, border: `2px solid ${C.base}`, color: C.warning, fontSize: 7.5, fontWeight: 800,
                      display: 'grid', placeItems: 'center' }}>J{i + 1}</span>
                  </div>
                </div>
            ))}
      </div>
    </Panel>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ padding: '12px 14px', borderRadius: 16, background: C.panel, border: `1px solid ${C.hair}`,
      minWidth: 0, display: 'flex', flexDirection: 'column' }}>
      <div style={{ fontFamily: ui, fontSize: 10, fontWeight: 700, letterSpacing: '.12em', textTransform: 'uppercase',
        color: C.faint, marginBottom: 10 }}>{title}</div>
      {children}
    </div>
  );
}

/* ============================ THE FLOOR STAT STRIP ============================ */
export function FloorStatStrip({ floor, hasFloorSide, phaseLabel, segTotal }: {
  floor: FloorStats | null; hasFloorSide: Side | null; phaseLabel: string; segTotal: number;
}) {
  const tone = hasFloorSide ? sideTone(hasFloorSide) : null;
  const speaking = !floor ? 0 : hasFloorSide === 'opp' ? floor.opp_speaking : floor.prop_speaking;
  const cell = (label: string, value: React.ReactNode) => (
    <div style={{ padding: '0 18px', borderLeft: `1px solid ${C.hair}` }}>
      <div style={{ fontFamily: ui, fontSize: 9.5, letterSpacing: '.08em', textTransform: 'uppercase', color: C.faint }}>{label}</div>
      <div style={{ fontFamily: ui, fontSize: 15, fontWeight: 700, color: C.ink, marginTop: 3 }}>{value}</div>
    </div>
  );
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 0, padding: '14px 16px', borderRadius: 16,
      background: `linear-gradient(100deg, ${a(tone ? tone.base : C.gold, '14')}, ${a(C.panel, 'CC')} 40%)`,
      border: `1px solid ${C.hair}`, overflowX: 'auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 11, paddingRight: 18, minWidth: 200 }}>
        <span style={{ width: 30, height: 30, borderRadius: '50%', display: 'grid', placeItems: 'center', flexShrink: 0,
          background: a(tone ? tone.base : C.gold, '24'), color: tone ? tone.hi : C.gold, fontSize: 14 }}>🎙</span>
        <div>
          <div style={{ fontFamily: ui, fontSize: 13, fontWeight: 700, color: tone ? tone.hi : C.ink }}>
            {hasFloorSide ? `${sideTone(hasFloorSide).label} has the floor` : 'The floor is open'}</div>
          <div style={{ fontFamily: ui, fontSize: 11, color: C.faint }}>{phaseLabel}</div>
        </div>
      </div>
      {cell('Speaking Time', <span style={{ fontFamily: mono }}>{clock(speaking)}<span style={{ color: C.faint, fontSize: 11 }}> / {clock(segTotal)}</span></span>)}
      {cell('Evidence Used', floor?.evidence_count ?? 0)}
      {cell('Next Up', floor?.next_up
        ? <span style={{ color: floor.next_up.side ? sideTone(floor.next_up.side).hi : C.ink }}>{floor.next_up.label}</span>
        : <span style={{ color: C.faint }}>—</span>)}
    </div>
  );
}

/* =====================================================================
   Batch C3 — The Hall (waiting room, panel 2) + Post-Debate Results
   (panel 7). Same data-only principle: every number traces to a real
   RPC/table. The pre-debate "claim a seat" affordance reuses the app's
   EXISTING invite mechanism (the /debate/:id/join?role=&side= route
   already read by InviteRoute/InviteScreen) rather than inventing new
   self-assignment logic — the host copies a real, working seat link.
   ===================================================================== */

/* ---------------------------- WAITING HALL ---------------------------- */
function useCountdown(target: string | null | undefined) {
  const [secs, setSecs] = useState<number | null>(null);
  useEffect(() => {
    if (!target) { setSecs(null); return; }
    const tick = () => setSecs(Math.max(0, Math.round((new Date(target).getTime() - Date.now()) / 1000)));
    tick();
    const iv = setInterval(tick, 1000);
    return () => clearInterval(iv);
  }, [target]);
  return secs;
}

function WaitingSeatCard({ side, member, debateId, canInvite, onContextMenu, bind }: {
  side: Side; member?: RoomMember; debateId: string; canInvite: boolean;
  onContextMenu?: (e: React.MouseEvent) => void; bind?: React.HTMLAttributes<HTMLDivElement>;
}) {
  const t = sideTone(side);
  const [copied, setCopied] = useState(false);
  const invite = async () => {
    try {
      const url = `${shareOrigin}/debate/${debateId}/join?role=debater&side=${side}`;
      await navigator.clipboard.writeText(url);
      setCopied(true); setTimeout(() => setCopied(false), 1800);
    } catch { /* clipboard blocked — non-fatal */ }
  };
  const interactive = !!(member && bind);
  return (
    <div {...(interactive ? bind : {})} style={{ flex: '1 1 240px', minWidth: 0, borderRadius: 18, padding: '18px 16px', textAlign: 'center',
      background: `linear-gradient(180deg, ${a(t.base, '12')}, ${a(C.panel, 'CC')})`,
      cursor: interactive ? 'pointer' : 'default',
      border: `1px solid ${a(t.base, member ? '55' : '2E')}` }}
      onContextMenu={member && onContextMenu ? (e) => { e.preventDefault(); onContextMenu(e); } : undefined}>
      <span style={{ fontFamily: ui, fontWeight: 800, fontSize: 10.5, letterSpacing: '.16em',
        textTransform: 'uppercase', color: t.hi }}>{t.label}</span>

      {member ? (
        <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
          <Initials name={member.name} size={52} />
          <div style={{ fontFamily: ui, fontWeight: 700, fontSize: 15, color: C.ink }}>{member.name}</div>
          <span style={{ fontFamily: ui, fontSize: 11, color: t.hi }}>Ready · seated</span>
        </div>
      ) : (
        <div style={{ marginTop: 10 }}>
          <WaitingPodium tone={t} />
          <div style={{ fontFamily: ui, fontSize: 11.5, color: C.faint, marginTop: 2 }}>
            {canInvite ? 'Get ready for a battle of ideas' : 'Awaiting an invite'}
          </div>
          {canInvite && (
            <button onClick={invite} style={{ marginTop: 10, display: 'inline-flex', alignItems: 'center', gap: 6,
              padding: '7px 14px', borderRadius: 999, cursor: 'pointer',
              background: copied ? a(C.jade, '1F') : C.glass, border: `1px solid ${copied ? a(C.jade, '66') : C.hair}`,
              color: copied ? C.jadeHi : C.dim, fontFamily: ui, fontSize: 12, fontWeight: 600 }}>
              {copied ? '✓ Link copied' : `+ Invite ${t.label} speaker`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function WaitingHall({ debateId, members, motion, viewerCount, scheduledAt, role, onProfile, onContextMenu, personBind, format }: {
  debateId: string; members: RoomMember[]; motion: string; viewerCount: number;
  scheduledAt: string | null | undefined; role: string; onProfile?: (h?: string | null) => void;
  onContextMenu?: (e: React.MouseEvent, m: RoomMember) => void;
  personBind?: (m: RoomMember) => React.HTMLAttributes<HTMLElement>; format?: string;
}) {
  const host = members.find(m => m.role === 'host');
  const mod = members.find(m => m.role === 'moderator');
  const judges = members.filter(m => m.role === 'judge');
  const propMember = members.find(m => m.role === 'debater' && m.side === 'prop');
  const oppMember = members.find(m => m.role === 'debater' && m.side === 'opp');
  const audience = members.filter(m => m.role === 'audience');
  const isHost = role === 'host';
  const noSides = format === 'lecture' || format === 'legacy';
  const hideJudge = noSides || format === 'speakers_corner';

  const doorsIn = useCountdown(scheduledAt);
  const clockStr = doorsIn == null ? null
    : `${String(Math.floor(doorsIn / 60)).padStart(2, '0')}:${String(doorsIn % 60).padStart(2, '0')}`;

  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', paddingBottom: 14 }}>
      {/* the hall — center stage */}
      <div style={{ position: 'relative', borderRadius: 20, overflow: 'hidden', padding: '34px 20px',
        textAlign: 'center', border: `1px solid ${C.hair}`, background: C.base2, marginBottom: 16 }}>
        <div aria-hidden style={{ position: 'absolute', inset: 0, backgroundImage: `url(${STAGE_BACKDROP})`,
          backgroundSize: 'cover', backgroundPosition: 'center 34%' }} />
        <div aria-hidden style={{ position: 'absolute', inset: 0,
          background: `radial-gradient(85% 65% at 50% 22%, ${a(C.base, '3D')}, ${a(C.base, 'E3')} 82%)` }} />
        <div style={{ position: 'relative' }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 10 }}>
            <svg width="30" height="26" viewBox="0 0 30 26" fill="none" aria-hidden>
              <path d="M15 1L28 8H2L15 1Z" fill={C.warning} opacity=".9" />
              <rect x="5" y="9" width="4" height="12" fill={C.warning} opacity=".85" />
              <rect x="13" y="9" width="4" height="12" fill={C.warning} opacity=".85" />
              <rect x="21" y="9" width="4" height="12" fill={C.warning} opacity=".85" />
              <rect x="2" y="22" width="26" height="2.4" rx="1.2" fill={C.warning} opacity=".9" />
            </svg>
          </div>
          <div style={{ fontFamily: display, fontWeight: 600, fontSize: 'clamp(26px,4vw,36px)', color: C.ink,
            letterSpacing: '.02em' }}>THE HALL</div>
          <div style={{ fontFamily: ui, fontSize: 12.5, color: C.dim, marginTop: 4 }}>
            {clockStr ? 'Debate begins soon' : 'Waiting for the host to open the doors'}
          </div>
          {clockStr && (
            <div style={{ fontFamily: mono, fontWeight: 700, fontSize: 'clamp(28px,5vw,40px)', color: C.ink, marginTop: 10 }}>
              {clockStr}
            </div>
          )}
        </div>
      </div>

      {/* host / mod / judges */}
      <HostTopRow host={host} mod={mod} judgeCount={judges.length} onProfile={onProfile} hideJudge={hideJudge}
        personBind={personBind}
        onModContextMenu={mod && onContextMenu ? (e) => onContextMenu(e, mod) : undefined} />

      {/* competitor waiting cards — not applicable to Lecture (single presenter, no sides) */}
      {!noSides && (
        <div style={{ display: 'flex', gap: 14, marginTop: 4, marginBottom: 16, flexWrap: 'wrap' }}>
          <WaitingSeatCard side="prop" member={propMember} debateId={debateId} canInvite={isHost && !propMember}
            bind={propMember && personBind ? personBind(propMember) : undefined}
            onContextMenu={propMember && onContextMenu ? (e) => onContextMenu(e, propMember) : undefined} />
          <WaitingSeatCard side="opp" member={oppMember} debateId={debateId} canInvite={isHost && !oppMember}
            bind={oppMember && personBind ? personBind(oppMember) : undefined}
            onContextMenu={oppMember && onContextMenu ? (e) => onContextMenu(e, oppMember) : undefined} />
        </div>
      )}

      {/* gallery */}
      <div style={{ marginTop: 'auto' }}>
        <GalleryStrip audience={audience.length ? audience : members.filter(m => m.role === 'audience')} onProfile={onProfile}
          personBind={personBind} onMemberContextMenu={onContextMenu} />
        {viewerCount > members.length && (
          <div style={{ fontFamily: ui, fontSize: 11, color: C.faint, marginTop: 6 }}>
            {fmtN(viewerCount)} total watching</div>
        )}
      </div>
    </div>
  );
}

/* ------------------------- POST-DEBATE RESULTS ------------------------- */
export function ResultCompetitorCard({ side, name, avatarUrl, score, isWinner }: {
  side: Side; name: string; avatarUrl?: string | null; score: number; isWinner: boolean;
}) {
  const t = sideTone(side);
  return (
    <div style={{ position: 'relative', borderRadius: 18, padding: '20px 18px', textAlign: 'center',
      background: isWinner ? `linear-gradient(180deg, ${a(t.base, '1F')}, ${a(C.panel, 'CC')})` : C.panel,
      border: `1px solid ${isWinner ? a(t.base, '66') : C.hair}`,
      boxShadow: isWinner ? `0 16px 46px ${a(t.base, '28')}` : 'none' }}>
      <span style={{ fontFamily: ui, fontWeight: 800, fontSize: 10.5, letterSpacing: '.14em',
        textTransform: 'uppercase', color: t.hi }}>{t.label}</span>
      <div style={{ display: 'flex', justifyContent: 'center', margin: '12px 0 8px' }}>
        <Initials name={name} url={avatarUrl} size={64} />
      </div>
      <div style={{ fontFamily: ui, fontWeight: 700, fontSize: 15, color: C.ink }}>{name}</div>
      <div style={{ fontFamily: mono, fontWeight: 800, fontSize: 40, color: C.ink, margin: '8px 0 2px' }}>{score}</div>
      {isWinner && (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginTop: 6, padding: '4px 12px',
          borderRadius: 999, background: C.warning, color: '#241A00', fontFamily: ui, fontWeight: 800, fontSize: 11 }}>
          🏆 Winner
        </span>
      )}
    </div>
  );
}

export function JudgesDecisionCard({ propWins, oppWins, judgeCount }: { propWins: number; oppWins: number; judgeCount: number }) {
  return (
    <div style={{ borderRadius: 18, padding: '20px 18px', textAlign: 'center', background: C.panel, border: `1px solid ${C.hair}` }}>
      <span style={{ fontFamily: ui, fontWeight: 700, fontSize: 10.5, letterSpacing: '.14em', textTransform: 'uppercase', color: C.faint }}>
        Judges Decision</span>
      <div style={{ fontFamily: mono, fontWeight: 800, fontSize: 36, margin: '10px 0 4px' }}>
        <span style={{ color: C.jadeHi }}>{propWins}</span>
        <span style={{ color: C.faint, fontSize: 22 }}> – </span>
        <span style={{ color: C.garnetHi }}>{oppWins}</span>
      </div>
      <div style={{ fontFamily: ui, fontSize: 11.5, color: C.faint }}>
        {judgeCount > 0 ? `${judgeCount} judge${judgeCount === 1 ? '' : 's'} scored this debate` : 'No judges scored this debate'}
      </div>
    </div>
  );
}
export function AudienceVerdictCard({ propVotes, oppVotes }: { propVotes: number; oppVotes: number }) {
  const total = propVotes + oppVotes;
  const propPct = total > 0 ? Math.round((propVotes / total) * 100) : 50;
  const oppPct = 100 - propPct;
  return (
    <div style={{ borderRadius: 18, padding: '20px 18px', textAlign: 'center', background: C.panel, border: `1px solid ${C.hair}` }}>
      <span style={{ fontFamily: ui, fontWeight: 700, fontSize: 10.5, letterSpacing: '.14em', textTransform: 'uppercase', color: C.faint }}>
        Audience Verdict</span>
      <div style={{ fontFamily: mono, fontWeight: 800, fontSize: 36, margin: '10px 0 4px' }}>
        <span style={{ color: C.jadeHi }}>{propPct}%</span>
        <span style={{ color: C.faint, fontSize: 22 }}> – </span>
        <span style={{ color: C.garnetHi }}>{oppPct}%</span>
      </div>
      <div style={{ fontFamily: ui, fontSize: 11.5, color: C.faint }}>
        {total > 0 ? `${total.toLocaleString()} audience vote${total === 1 ? '' : 's'}` : 'No audience votes cast'}
      </div>
    </div>
  );
}

export function DebateSummaryPanel({ summary }: { summary: { total_time_secs: number; evidence_count: number; audience_votes: number; chat_count: number } }) {
  const totalTime = (() => {
    const m = Math.floor(summary.total_time_secs / 60), s = summary.total_time_secs % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  })();
  const Row = ({ label, value }: { label: string; value: React.ReactNode }) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 0', borderBottom: `1px solid ${C.hair}` }}>
      <span style={{ fontFamily: ui, fontSize: 12.5, color: C.dim }}>{label}</span>
      <span style={{ fontFamily: mono, fontSize: 13, color: C.ink, fontWeight: 600 }}>{value}</span>
    </div>
  );
  return (
    <div style={{ borderRadius: 18, padding: '18px 18px 6px', background: C.panel, border: `1px solid ${C.hair}` }}>
      <div style={{ fontFamily: ui, fontWeight: 700, fontSize: 10.5, letterSpacing: '.14em', textTransform: 'uppercase',
        color: C.faint, marginBottom: 4 }}>Debate Summary</div>
      <Row label="Total Time" value={totalTime} />
      <Row label="Evidence Used" value={summary.evidence_count} />
      <Row label="Audience Votes" value={fmtN(summary.audience_votes)} />
      <Row label="Chat Messages" value={fmtN(summary.chat_count)} />
    </div>
  );
}

/* =====================================================================
   Speakers' Corner — custom side identity. Any seated speaker on a side
   can set a name + logo for that side, either a one-off for this event
   or pulled from a real team they belong to. Falls back to the plain
   "Proposition"/"Opposition" label wherever nothing's been set.
   ===================================================================== */
export function useSideIdentity(debateId: string, enabled: boolean) {
  const [identity, setIdentity] = useState<{ prop: SideIdentity | null; opp: SideIdentity | null }>({ prop: null, opp: null });
  const reload = () => { if (enabled) getSideIdentity(debateId).then(setIdentity).catch(() => {}); };
  useEffect(() => { reload(); const iv = enabled ? setInterval(reload, 8000) : undefined; return () => { if (iv) clearInterval(iv); }; }, [debateId, enabled]);
  return { identity, reload };
}

export function sideLabelFor(side: Side, identity: SideIdentity | null): string {
  return identity?.label || (side === 'prop' ? 'Proposition' : 'Opposition');
}

export function SideIdentityModal({ debateId, side, onClose, onSaved }: {
  debateId: string; side: Side; onClose: () => void; onSaved: () => void;
}) {
  const [myTeams, setMyTeams] = useState<Team[]>([]);
  const [name, setName] = useState('');
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const t = sideTone(side);

  useEffect(() => { getMyTeams().then(setMyTeams).catch(() => {}); }, []);

  async function useTeam(teamId: string) {
    setBusy(true);
    try { await setSideTeam(debateId, side, teamId); onSaved(); }
    catch (e: any) { alert(e?.message ?? 'Could not set team'); }
    finally { setBusy(false); }
  }
  async function saveCustom() {
    if (!name.trim()) { alert('Give this side a name first.'); return; }
    setBusy(true);
    try { await setSideCustomIdentity(debateId, side, name.trim(), logoFile); onSaved(); }
    catch (e: any) { alert(e?.message ?? 'Could not save'); }
    finally { setBusy(false); }
  }

  return (
    <div style={{ position:'fixed', inset:0, zIndex:250, display:'grid', placeItems:'center',
      background:a(C.base,'CC'), backdropFilter:'blur(6px)', padding:20 }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{ width:400, maxWidth:'100%', borderRadius:16, background:C.panel, border:`1px solid ${C.hair}`,
        padding:24, boxShadow:'0 20px 60px rgba(0,0,0,.5)' }}>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:6 }}>
          <h3 style={{ fontFamily:display, fontSize:19, color:C.ink, margin:0 }}>
            Name your side</h3>
          <button onClick={onClose} style={{ background:'none', border:'none', color:C.faint, fontSize:20, cursor:'pointer' }}>×</button>
        </div>
        <p style={{ fontFamily:ui, fontSize:12, color:t.hi, margin:'0 0 18px', fontWeight:700, textTransform:'uppercase', letterSpacing:'.06em' }}>
          {side === 'prop' ? 'Proposition' : 'Opposition'} side</p>

        {myTeams.length > 0 && (
          <div style={{ marginBottom:18 }}>
            <div style={{ fontFamily:ui, fontSize:11.5, fontWeight:600, color:C.dim, marginBottom:8 }}>Use one of your teams</div>
            <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
              {myTeams.map(team => (
                <button key={team.id} onClick={() => useTeam(team.id)} disabled={busy}
                  style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 10px', borderRadius:10, cursor:'pointer',
                    background:C.panel2, border:`1px solid ${C.hair}`, textAlign:'left' }}>
                  {team.crest_url
                    ? <img src={team.crest_url} alt="" style={{ width:28, height:28, borderRadius:7, objectFit:'cover' }} />
                    : <span style={{ width:28, height:28, borderRadius:7, display:'grid', placeItems:'center',
                        background:`${team.color}22`, color:team.color, fontFamily:display, fontWeight:700, fontSize:11 }}>{team.tag}</span>}
                  <span style={{ fontFamily:ui, fontSize:13.5, fontWeight:600, color:C.ink }}>{team.name}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div style={{ fontFamily:ui, fontSize:11.5, fontWeight:600, color:C.dim, marginBottom:8 }}>
          {myTeams.length > 0 ? 'Or, just for this event' : 'Name this side just for this event'}</div>
        <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Team Falcons" style={field} />
          <label style={{ display:'flex', alignItems:'center', gap:8, cursor:'pointer' }}>
            <span style={{ ...ghostBtn, fontSize:12, padding:'7px 12px' }}>{logoFile ? '✓ Logo selected' : 'Add a logo (optional)'}</span>
            <input type="file" accept="image/*" style={{ display:'none' }} onChange={e => setLogoFile(e.target.files?.[0] ?? null)} />
          </label>
          <button onClick={saveCustom} disabled={busy} style={{ ...solidGold, opacity: busy ? .6 : 1 }}>
            {busy ? 'Saving…' : 'Save for this event'}
          </button>
        </div>
      </div>
    </div>
  );
}
