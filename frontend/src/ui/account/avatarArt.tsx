/**
 * Drawn profile pictures: a food character with a face, colours and an accessory.
 * Stored as small numbers ({char, tint, face, acc, bg}, see backend Profile.js), drawn here as SVG –
 * sharp at every size and nothing to upload.
 */
import type { JSX } from 'preact';
import { useId } from 'preact/hooks';

import type { AvatarParts } from '../../types';

export type { AvatarParts };

/** Body colours (index = tint). */
export const TINTS = ['#ef4444', '#f97316', '#facc15', '#a3e635', '#22c55e', '#2dd4bf', '#60a5fa', '#a78bfa', '#f472b6', '#fde7c4', '#b45309', '#f8fafc'];
/** Background colours (index = bg). */
export const BACKGROUNDS = ['#ffe4d6', '#fef3c7', '#ecfccb', '#d1fae5', '#cffafe', '#dbeafe', '#ede9fe', '#fce7f3', '#fee2e2', '#e7e5e4', '#1f2937', '#d9482b'];

const INK = '#3b2a20';
const LIGHT_INK = '#fff7ed';
const BLUSH = '#fb7185';
const LEAF = '#3f9b3f';

/** Mixes a hex colour with black (amount < 0) or white (amount > 0). */
function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(amount < 0 ? c * (1 + amount) : c + (255 - c) * amount);
  const [r, g, b] = [mix((n >> 16) & 255), mix((n >> 8) & 255), mix(n & 255)];
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

function isDark(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 110;
}

interface Character {
  key: string;
  /** Default body colour (index into TINTS). */
  tint: number;
  /** Where hats sit and where a bow tie goes. */
  top: number;
  neck: number;
  /** The face is drawn this much lower (characters with the face on a stem). */
  fy?: number;
  /** Colour under the face when it isn't the body colour. */
  faceOn?: string;
  draw: (c: string) => JSX.Element;
}

export const CHARACTERS: Character[] = [
  {
    key: 'tomato',
    tint: 0,
    top: 33,
    neck: 90,
    draw: (c) => (
      <>
        <circle cx="50" cy="62" r="30" fill={c} />
        <ellipse cx="37" cy="49" rx="6" ry="3.5" fill="#fff" opacity=".35" transform="rotate(-35 37 49)" />
        <path d="M50 35 l-11 -4 l6 7 l-9 4 l11 0 l3 6 l3 -6 l11 0 l-9 -4 l6 -7z" fill={LEAF} />
        <rect x="48.5" y="25" width="3" height="9" rx="1.5" fill={LEAF} />
      </>
    ),
  },
  {
    key: 'avocado',
    tint: 3,
    top: 22,
    neck: 88,
    draw: (c) => (
      <>
        <path d="M50 18C35 18 29 37 26 52C22 72 33 92 50 92C67 92 78 72 74 52C71 37 65 18 50 18Z" fill="#3d5a1e" />
        <path d="M50 23C38 23 33 39 31 53C28 70 37 87 50 87C63 87 72 70 69 53C67 39 62 23 50 23Z" fill={c} />
        <circle cx="50" cy="78" r="8" fill="#8b5a2b" />
        <ellipse cx="47" cy="75" rx="2.5" ry="1.6" fill="#fff" opacity=".35" />
      </>
    ),
  },
  {
    key: 'dumpling',
    tint: 9,
    top: 36,
    neck: 82,
    draw: (c) => (
      <>
        <path d="M16 74C16 47 33 34 50 34C67 34 84 47 84 74C84 81 77 85 50 85C23 85 16 81 16 74Z" fill={c} />
        <path d="M39 37q3 6 1 11M50 35v11M61 37q-3 6 -1 11M30 44q4 4 4 9M70 44q-4 4 -4 9" stroke={shade(c, -0.18)} stroke-width="2" fill="none" stroke-linecap="round" />
      </>
    ),
  },
  {
    key: 'onigiri',
    tint: 11,
    top: 26,
    neck: 86,
    draw: (c) => (
      <>
        <path d="M50 23C56 23 60 29 64 36L81 66C87 77 80 89 68 89H32C20 89 13 77 19 66L36 36C40 29 44 23 50 23Z" fill={c} stroke={shade(c, -0.08)} stroke-width="1.5" />
        <rect x="37" y="75" width="26" height="14" rx="2" fill="#1f2a24" />
      </>
    ),
  },
  {
    key: 'egg',
    tint: 11,
    top: 29,
    neck: 90,
    draw: (c) => (
      <>
        <ellipse cx="50" cy="60" rx="26" ry="32" fill={c} stroke={shade(c, -0.08)} stroke-width="1.5" />
        <ellipse cx="39" cy="44" rx="5" ry="8" fill="#fff" opacity=".5" transform="rotate(20 39 44)" />
      </>
    ),
  },
  {
    key: 'broccoli',
    tint: 4,
    top: 25,
    neck: 77,
    draw: (c) => (
      <>
        <path d="M40 66h20l3 26h-26z" fill={shade(c, 0.45)} />
        <g fill={c}>
          <circle cx="32" cy="50" r="15" />
          <circle cx="68" cy="50" r="15" />
          <circle cx="50" cy="40" r="17" />
          <circle cx="40" cy="62" r="14" />
          <circle cx="60" cy="62" r="14" />
          <circle cx="50" cy="58" r="16" />
        </g>
        <g fill={shade(c, -0.2)}>
          <circle cx="30" cy="44" r="2" />
          <circle cx="66" cy="42" r="2" />
          <circle cx="52" cy="31" r="2" />
          <circle cx="72" cy="56" r="1.6" />
        </g>
      </>
    ),
  },
  {
    key: 'pizza',
    tint: 2,
    top: 26,
    neck: 82,
    draw: (c) => (
      <>
        <path d="M18 34Q50 22 82 34L50 95Z" fill={c} />
        <path d="M15 31Q50 17 85 31L82 40Q50 28 18 40Z" fill="#d97706" />
        <g fill="#dc2626">
          <circle cx="29" cy="45" r="4" />
          <circle cx="71" cy="46" r="4" />
          <circle cx="50" cy="83" r="3.4" />
        </g>
      </>
    ),
  },
  {
    key: 'cupcake',
    tint: 8,
    top: 31,
    neck: 74,
    draw: (c) => (
      <>
        <path d="M29 70H71L65 93H35Z" fill="#fcd9a6" />
        <path d="M38 71l1.5 21M50 71v21M62 71l-1.5 21" stroke="#e9b77a" stroke-width="2" />
        <path d="M22 71C15 64 19 52 30 52C28 40 40 33 50 37C58 29 72 34 70 46C81 46 85 61 78 71Z" fill={c} />
        <circle cx="50" cy="29" r="5" fill="#dc2626" />
        <path d="M50 24q1.5 -3.5 5 -4.5" stroke={LEAF} stroke-width="1.6" fill="none" />
      </>
    ),
  },
  {
    key: 'icecream',
    tint: 5,
    top: 30,
    neck: 80,
    draw: (c) => (
      <>
        <path d="M33 70H67L50 97Z" fill="#e8b06a" />
        <path d="M38 74l18 16M47 72l13 11M62 74l-18 16M53 72l-13 11" stroke="#c98b45" stroke-width="1.4" />
        <path d="M25 56C25 40 36 29 50 29C64 29 75 40 75 56C75 64 72 69 68 72C66 77 62 77 61 72C57 74 54 79 50 74C46 77 41 76 39 72C35 76 30 73 31 69C27 66 25 61 25 56Z" fill={c} />
        <ellipse cx="38" cy="40" rx="5" ry="3" fill="#fff" opacity=".4" transform="rotate(-30 38 40)" />
      </>
    ),
  },
  {
    key: 'strawberry',
    tint: 0,
    top: 36,
    neck: 86,
    draw: (c) => (
      <>
        <path d="M50 93C30 85 19 67 21 51C23 38 36 34 50 38C64 34 77 38 79 51C81 67 70 85 50 93Z" fill={c} />
        <g fill="#fde68a">
          {[[31, 47], [69, 47], [45, 44], [56, 44], [27, 59], [73, 59], [36, 78], [64, 78], [50, 85], [44, 77], [57, 77]].map(([x, y]) => (
            <ellipse key={`${x}-${y}`} cx={x} cy={y} rx="1.3" ry="2" />
          ))}
        </g>
        <path d="M50 40l-12 -5 l7 -2 l-5 -6 l10 4 l0 -7 l0 7 l10 -4 l-5 6 l7 2z" fill={LEAF} />
      </>
    ),
  },
  {
    key: 'mushroom',
    tint: 0,
    top: 23,
    neck: 88,
    fy: 14,
    faceOn: '#fdf4e3',
    draw: (c) => (
      <>
        <rect x="33" y="56" width="34" height="37" rx="12" fill="#fdf4e3" />
        <path d="M14 56C14 34 31 21 50 21C69 21 86 34 86 56C86 61 82 63 77 63H23C18 63 14 61 14 56Z" fill={c} />
        <g fill="#fff" opacity=".9">
          <circle cx="34" cy="40" r="5" />
          <circle cx="58" cy="32" r="4" />
          <circle cx="70" cy="48" r="4.5" />
          <circle cx="46" cy="52" r="3" />
        </g>
      </>
    ),
  },
  {
    key: 'tofu',
    tint: 9,
    top: 34,
    neck: 86,
    draw: (c) => (
      <>
        <rect x="20" y="34" width="60" height="56" rx="11" fill={c} stroke={shade(c, -0.12)} stroke-width="1.5" />
        <path d="M27 40h46" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".6" />
      </>
    ),
  },
];

/* ---------- faces (eyes around y 57, mouth around y 67) ---------- */

const heart = (x: number, y: number) => `M${x} ${y + 3}C${x - 5} ${y - 1} ${x - 3} ${y - 5} ${x} ${y - 2}C${x + 3} ${y - 5} ${x + 5} ${y - 1} ${x} ${y + 3}Z`;
const star = (x: number, y: number, r: number) => {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const rr = i % 2 ? r * 0.45 : r;
    pts.push(`${(x + rr * Math.cos(a)).toFixed(2)} ${(y + rr * Math.sin(a)).toFixed(2)}`);
  }
  return `M${pts.join('L')}Z`;
};
const smile = 'M43 65Q50 72 57 65';
const openMouth = (ink: string) => (
  <>
    <path d="M42 64Q50 77 58 64Z" fill={ink} />
    <path d="M46 69.5Q50 72.5 54 69.5Q50 67.5 46 69.5Z" fill="#f87171" />
  </>
);
const dots = (ink: string, r = 3) => (
  <>
    <circle cx="41" cy="57" r={r} fill={ink} />
    <circle cx="59" cy="57" r={r} fill={ink} />
  </>
);
const shiny = (ink: string, r: number) => (
  <>
    {dots(ink, r)}
    <circle cx={41 - r / 3} cy={57 - r / 3} r={r / 3} fill="#fff" />
    <circle cx={59 - r / 3} cy={57 - r / 3} r={r / 3} fill="#fff" />
  </>
);

export const FACES: { key: string; cheeks?: boolean; draw: (ink: string) => JSX.Element }[] = [
  { key: 'happy', cheeks: true, draw: (ink) => <>{dots(ink)}<path d={smile} /></> },
  { key: 'grin', cheeks: true, draw: (ink) => <>{dots(ink)}{openMouth(ink)}</> },
  { key: 'wink', cheeks: true, draw: (ink) => <><circle cx="41" cy="57" r="3" fill={ink} /><path d="M55 57.5Q59 53 63 57.5" /><path d={smile} /></> },
  { key: 'sleepy', draw: (ink) => <><path d="M37 56Q41 60 45 56M55 56Q59 60 63 56" /><circle cx="50" cy="67" r="2.2" fill={ink} /><path d="M66 44h5l-5 5h5" stroke-width="1.6" /></> },
  { key: 'cute', cheeks: true, draw: (ink) => <>{shiny(ink, 4.5)}<path d="M45 66q2.5 3 5 0q2.5 3 5 0" /></> },
  { key: 'surprised', draw: (ink) => <>{shiny(ink, 3.6)}<ellipse cx="50" cy="68" rx="3" ry="4" fill={ink} stroke="none" /></> },
  { key: 'love', cheeks: true, draw: (ink) => <><path d={`${heart(41, 57)}${heart(59, 57)}`} fill="#e11d48" stroke="none" />{openMouth(ink)}</> },
  { key: 'yum', cheeks: true, draw: () => <><path d="M37 58Q41 53 45 58M55 58Q59 53 63 58" /><path d={smile} /><path d="M52 67.5q4 6 7 0.5" fill="#f87171" stroke="none" /></> },
  { key: 'cool', draw: (ink) => <><path d="M37 56h8M55 56h8" /><path d="M37.5 56a3.5 3.5 0 0 0 7 0ZM55.5 56a3.5 3.5 0 0 0 7 0Z" fill={ink} stroke="none" /><path d="M44 67Q52 70 57 63.5" /></> },
  { key: 'laugh', cheeks: true, draw: (ink) => <><path d="M37 54l5 3l-5 3M63 54l-5 3l5 3" />{openMouth(ink)}</> },
  { key: 'starry', draw: (ink) => <><path d={`${star(41, 57, 5)}${star(59, 57, 5)}`} fill="#facc15" stroke={ink} stroke-width="1.2" /><ellipse cx="50" cy="68" rx="4" ry="3" fill={ink} stroke="none" /></> },
  { key: 'silly', cheeks: true, draw: (ink) => <><circle cx="41" cy="57" r="3" fill={ink} /><circle cx="59" cy="56" r="4" fill={ink} /><path d="M43 66h14" /><path d="M47 66q3 8 6 0Z" fill="#f87171" stroke="none" /></> },
];

/* ---------- accessories ---------- */

interface Spot {
  top: number;
  neck: number;
  fy: number;
}

export const ACCESSORIES: { key: string; draw: (s: Spot) => JSX.Element | null }[] = [
  { key: 'none', draw: () => null },
  {
    key: 'chef',
    draw: ({ top: t }) => (
      <g fill="#fff" stroke="#d6d3d1" stroke-width="1.2">
        <circle cx="39" cy={t - 13} r="9" />
        <circle cx="61" cy={t - 13} r="9" />
        <circle cx="50" cy={t - 18} r="10.5" />
        <rect x="36" y={t - 9} width="28" height="10" rx="2" />
      </g>
    ),
  },
  {
    key: 'sunglasses',
    draw: ({ fy }) => (
      <g transform={`translate(0 ${fy})`}>
        <path d="M33 53h14v5a5 5 0 0 1 -5 5h-4a5 5 0 0 1 -5 -5zM53 53h14v5a5 5 0 0 1 -5 5h-4a5 5 0 0 1 -5 -5z" fill="#111827" />
        <path d="M47 54.5q3 -2 6 0M33 54l-6 -2M67 54l6 -2" stroke="#111827" stroke-width="2" fill="none" />
        <path d="M36 55l3 3M56 55l3 3" stroke="#fff" stroke-width="1.4" opacity=".7" />
      </g>
    ),
  },
  {
    key: 'glasses',
    draw: ({ fy }) => (
      <g transform={`translate(0 ${fy})`} stroke="#1f2937" stroke-width="2" fill="#fff" fill-opacity=".18">
        <circle cx="41" cy="57" r="7" />
        <circle cx="59" cy="57" r="7" />
        <path d="M48 56.5q2 -2 4 0" fill="none" />
      </g>
    ),
  },
  {
    key: 'bowtie',
    draw: ({ neck: n }) => (
      <g fill="#e11d48">
        <path d={`M50 ${n}L39 ${n - 6}V${n + 6}ZM50 ${n}L61 ${n - 6}V${n + 6}Z`} />
        <circle cx="50" cy={n} r="3" fill="#be123c" />
      </g>
    ),
  },
  {
    key: 'crown',
    draw: ({ top: t }) => (
      <g>
        <path d={`M35 ${t}L37 ${t - 15}L44 ${t - 7}L50 ${t - 18}L56 ${t - 7}L63 ${t - 15}L65 ${t}Z`} fill="#facc15" stroke="#ca8a04" stroke-width="1.4" stroke-linejoin="round" />
        <circle cx="50" cy={t - 5} r="2.2" fill="#e11d48" />
        <circle cx="41" cy={t - 4} r="1.6" fill="#3b82f6" />
        <circle cx="59" cy={t - 4} r="1.6" fill="#3b82f6" />
      </g>
    ),
  },
  {
    key: 'headphones',
    draw: ({ top: t, fy }) => {
      const y = 52 + fy;
      return (
        <g>
          <path d={`M26 ${y}C26 ${t - 10} 74 ${t - 10} 74 ${y}`} stroke="#374151" stroke-width="4" fill="none" />
          <rect x="19" y={y - 4} width="11" height="17" rx="5" fill="#ef4444" />
          <rect x="70" y={y - 4} width="11" height="17" rx="5" fill="#ef4444" />
        </g>
      );
    },
  },
  {
    key: 'flower',
    draw: ({ top: t }) => (
      <g transform={`translate(66 ${t + 2})`}>
        {[0, 72, 144, 216, 288].map((a) => (
          <circle key={a} cx={6 * Math.cos((a * Math.PI) / 180)} cy={6 * Math.sin((a * Math.PI) / 180)} r="4.5" fill="#f9a8d4" />
        ))}
        <circle r="3.5" fill="#facc15" />
      </g>
    ),
  },
  {
    key: 'party',
    draw: ({ top: t }) => (
      <g transform={`rotate(-14 50 ${t})`}>
        <path d={`M41 ${t + 1}L50 ${t - 24}L59 ${t + 1}Z`} fill="#60a5fa" />
        <path d={`M45.5 ${t - 11}l9 0M43.5 ${t - 5}l13 0`} stroke="#fff" stroke-width="2.2" />
        <circle cx="50" cy={t - 24} r="3.5" fill="#facc15" />
      </g>
    ),
  },
  {
    key: 'beanie',
    draw: ({ top: t }) => (
      <g>
        <path d={`M29 ${t + 7}C29 ${t - 17} 71 ${t - 17} 71 ${t + 7}Z`} fill="#7c3aed" />
        <rect x="27" y={t + 1} width="46" height="9" rx="4" fill="#5b21b6" />
        <circle cx="50" cy={t - 13} r="5" fill="#fff" />
      </g>
    ),
  },
  {
    key: 'mustache',
    draw: ({ fy }) => (
      <path
        transform={`translate(0 ${fy})`}
        d="M50 62.5C46 58.5 38 58.5 35 64C39 61.5 44 66 50 64C56 66 61 61.5 65 64C62 58.5 54 58.5 50 62.5Z"
        fill="#4a2c1a"
      />
    ),
  },
  {
    key: 'bow',
    draw: ({ top: t }) => (
      <g transform={`translate(36 ${t + 2}) rotate(-20)`} fill="#f43f5e">
        <path d="M0 0L-9 -6V6ZM0 0L9 -6V6Z" />
        <circle r="2.6" fill="#be123c" />
      </g>
    ),
  },
  {
    key: 'cap',
    draw: ({ top: t }) => (
      <g>
        <path d={`M31 ${t + 7}C31 ${t - 13} 69 ${t - 13} 69 ${t + 7}Z`} fill="#ef4444" />
        <path d={`M58 ${t + 4}Q78 ${t + 1} 85 ${t + 8}Q72 ${t + 11} 58 ${t + 9}Z`} fill="#b91c1c" />
        <circle cx="50" cy={t - 9} r="2" fill="#b91c1c" />
      </g>
    ),
  },
  {
    key: 'sprout',
    draw: ({ top: t }) => (
      <g>
        <path d={`M50 ${t + 2}V${t - 12}`} stroke={LEAF} stroke-width="2.4" stroke-linecap="round" />
        <path d={`M50 ${t - 8}C44 ${t - 18} 36 ${t - 14} 37 ${t - 9}C42 ${t - 6} 47 ${t - 6} 50 ${t - 8}Z`} fill="#4ade80" />
        <path d={`M50 ${t - 11}C56 ${t - 21} 64 ${t - 17} 63 ${t - 12}C58 ${t - 9} 53 ${t - 9} 50 ${t - 11}Z`} fill="#22c55e" />
      </g>
    ),
  },
];

const pick = <T,>(list: T[], i: number) => list[((i % list.length) + list.length) % list.length];

export function randomAvatar(): AvatarParts {
  const r = (n: number) => Math.floor(Math.random() * n);
  const char = r(CHARACTERS.length);
  return { char, tint: Math.random() < 0.6 ? CHARACTERS[char].tint : r(TINTS.length), face: r(FACES.length), acc: r(ACCESSORIES.length), bg: r(BACKGROUNDS.length) };
}

/** The drawn avatar as an SVG element (decorative). */
export function AvatarArt({ parts, size, class: cls }: { parts: AvatarParts; size: number; class?: string }) {
  const ch = pick(CHARACTERS, parts.char);
  const tint = pick(TINTS, parts.tint);
  const face = pick(FACES, parts.face);
  const acc = pick(ACCESSORIES, parts.acc);
  const bg = pick(BACKGROUNDS, parts.bg);
  const fy = ch.fy ?? 0;
  const ink = isDark(ch.faceOn ?? tint) ? LIGHT_INK : INK;
  const clip = `av${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <svg class={cls} width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <clipPath id={clip}>
        <circle cx="50" cy="50" r="50" />
      </clipPath>
      <g clip-path={`url(#${clip})`}>
        <rect width="100" height="100" fill={bg} />
        {ch.draw(tint)}
        <g transform={`translate(0 ${fy})`} stroke={ink} stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none">
          {face.cheeks && (
            <g fill={BLUSH} stroke="none" opacity=".45">
              <circle cx="33" cy="64" r="4" />
              <circle cx="67" cy="64" r="4" />
            </g>
          )}
          {face.draw(ink)}
        </g>
        {acc.draw({ top: ch.top, neck: ch.neck, fy })}
      </g>
    </svg>
  );
}

export function isAvatarParts(v: unknown): v is AvatarParts {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return ['char', 'tint', 'face', 'acc', 'bg'].every((k) => Number.isInteger(o[k]) && (o[k] as number) >= 0 && (o[k] as number) < 32);
}
