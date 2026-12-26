import type { Guide } from "./types";

const T = "#e2e8f0";
const Label = ({ x, y, children, color = T }: { x: number; y: number; children: string; color?: string }) => (
  <text x={x} y={y} fill={color} fontSize={7} textAnchor="middle" fontFamily="inherit">
    {children}
  </text>
);

/** A small pistol pointing right, centred on (0, 0). */
const Pistol = ({ color }: { color: string }) => (
  <g>
    <rect x="-13" y="-9" width="33" height="10" rx="2" fill={color} />
    <path d="M-13 0 L-2 0 L1 15 L-10 15 Z" fill={color} />
  </g>
);

const KickPicture = (
  <svg viewBox="0 0 220 90" width="100%" role="img" aria-label="Firing sends the bullet along the barrel and kicks the pistol the opposite way">
    <g transform="translate(80 45) rotate(-20)">
      <Pistol color="#38bdf8" />
    </g>
    <path d="M108 34 L196 6" stroke="#38bdf8" strokeWidth="3" strokeLinecap="round" strokeDasharray="1 7" />
    <circle cx="198" cy="5" r="3" fill="#fff" />
    <path d="M60 56 L30 70" stroke="#fde68a" strokeWidth="2.5" markerEnd="url(#kick)" />
    <defs>
      <marker id="kick" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto">
        <path d="M0 0 L10 5 L0 10 Z" fill="#fde68a" />
      </marker>
    </defs>
    <Label x={160} y={52}>Bullet goes where the barrel points</Label>
    <Label x={48} y={86} color="#fde68a">Kick pushes you back</Label>
  </svg>
);

const TwoPlayerPicture = (
  <svg viewBox="0 0 220 100" width="100%" role="img" aria-label="On one phone, red taps the top half and blue taps the bottom half">
    <rect x="70" y="4" width="80" height="92" rx="10" fill="#1b1f33" stroke="#64748b" />
    <rect x="72" y="6" width="76" height="44" rx="8" fill="#f43f5e" fillOpacity="0.15" />
    <rect x="72" y="50" width="76" height="44" rx="8" fill="#38bdf8" fillOpacity="0.15" />
    <path d="M72 50 L148 50" stroke="#fff" strokeOpacity="0.3" strokeDasharray="3 3" />
    <g transform="translate(110 26) scale(0.6) rotate(160)">
      <Pistol color="#f43f5e" />
    </g>
    <g transform="translate(108 74) scale(0.6) rotate(-20)">
      <Pistol color="#38bdf8" />
    </g>
    <Label x={36} y={30} color="#fda4af">Red taps here</Label>
    <Label x={184} y={76} color="#7dd3fc">Blue taps here</Label>
  </svg>
);

const guide: Guide = {
  intro:
    "Two pistols, one arena. Each pistol spins on its own and every shot kicks it backwards. Hit the other pistol 3 times before it hits you 3 times.",
  sections: [
    {
      title: "Shooting",
      body: [
        "Tap the screen to fire. On a computer, click or press space.",
        "The bullet flies straight out of the barrel, so wait until your barrel points at the other pistol, then tap.",
        "After each shot your pistol needs about a third of a second to reload. It glows brighter when it's ready.",
      ],
      picture: KickPicture,
    },
    {
      title: "Moving",
      body: [
        "You can't steer. Your pistol spins by itself, and every shot kicks it back the opposite way from the barrel and spins it faster.",
        "Gravity pulls both pistols down. Shoot while your barrel points at the floor to jump up.",
        "Pistols bounce off the walls. Getting hit knocks you back too.",
      ],
    },
    {
      title: "Winning",
      body: [
        "Each pistol has 3 lives (the hearts). The first one hit 3 times loses.",
        "A duel lasts at most 3 minutes. If time runs out, whoever has more lives left wins; level lives is a draw.",
      ],
    },
    {
      title: "Two players on one phone",
      body: [
        "Open Pistol Duel and press 2 players, one phone. Lay the phone flat between you.",
        "Red taps anywhere in the top half, blue taps anywhere in the bottom half. You can both tap at the same time.",
        "On a computer keyboard, Q fires red and P fires blue.",
        "These games are just for fun: nothing is recorded and nothing is staked.",
      ],
      picture: TwoPlayerPicture,
    },
    {
      title: "The stages",
      body: [
        "Against the computer you are blue. Each stage the red pistol reacts faster and shoots more often.",
        "1. Rookie  2. Deputy (jumps off the floor)  3. Gunslinger  4. Sharpshooter (aims where you're going)  5. Legend.",
        "Points: 100 for every hit, plus 500 × stage and 200 for each life left when you win.",
      ],
    },
  ],
  tips: [
    "Don't spam. Shooting too often sends you flying into a corner and wastes your reload.",
    "Watch the other pistol's spin. When its barrel swings towards you, a quick shot to jump out of the way can save a life.",
    "Near the floor, point down and fire to bounce back up into the middle.",
  ],
};

export default guide;
