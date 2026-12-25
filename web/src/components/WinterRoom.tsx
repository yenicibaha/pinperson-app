/** The New Year home page: a white room on a snowy evening, one person by the window. */
const FLAKES = Array.from({ length: 46 }, (_, i) => ({
  cx: 752 + ((i * 83) % 356),
  r: 1.2 + ((i * 7) % 5) * 0.55,
  dur: 7 + ((i * 5) % 8),
  delay: -((i * 13) % 15),
  drift: ((i * 29) % 44) - 22,
}));

/** Warm bulbs along the top and sides of the window. */
const BULBS = [
  ...Array.from({ length: 7 }, (_, i) => ({ x: 732, y: 104 + i * 46 })),
  ...Array.from({ length: 11 }, (_, i) => ({ x: 760 + i * 34, y: 66 + Math.sin((i / 10) * Math.PI) * 14 })),
  ...Array.from({ length: 7 }, (_, i) => ({ x: 1128, y: 104 + i * 46 })),
];

const TREE_LIGHTS = [
  [1282, 236], [1262, 276], [1300, 288], [1244, 318], [1280, 330], [1318, 326], [1232, 372], [1268, 384],
  [1306, 378], [1336, 392], [1216, 430], [1252, 444], [1292, 436], [1330, 446], [1352, 434],
];

const pine = (x: number, y: number, h: number) =>
  `M${x} ${y - h} L${x + h * 0.2} ${y - h * 0.55} L${x + h * 0.12} ${y - h * 0.55} L${x + h * 0.28} ${y - h * 0.24} L${x + h * 0.16} ${y - h * 0.24} L${x + h * 0.36} ${y} L${x - h * 0.36} ${y} L${x - h * 0.16} ${y - h * 0.24} L${x - h * 0.28} ${y - h * 0.24} L${x - h * 0.12} ${y - h * 0.55} L${x - h * 0.2} ${y - h * 0.55} Z`;

export function WinterRoom() {
  return (
    <svg className="winter-room" viewBox="0 0 1440 640" preserveAspectRatio="xMaxYMax slice" aria-hidden focusable="false">
      <defs>
        <linearGradient id="wr-wall" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#f7f9fa" /><stop offset=".55" stopColor="#f6f5f2" /><stop offset="1" stopColor="#f3ece1" />
        </linearGradient>
        <linearGradient id="wr-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1d2f4d" /><stop offset=".6" stopColor="#4a6a92" /><stop offset="1" stopColor="#9bb4cd" />
        </linearGradient>
        <linearGradient id="wr-curtain" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ffffff" /><stop offset=".35" stopColor="#e9e8e4" /><stop offset=".6" stopColor="#fdfdfc" /><stop offset="1" stopColor="#e3e2de" />
        </linearGradient>
        <linearGradient id="wr-chair" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#dcdedd" />
        </linearGradient>
        <radialGradient id="wr-glow"><stop offset="0" stopColor="#ffc56b" stopOpacity=".75" /><stop offset="1" stopColor="#ffc56b" stopOpacity="0" /></radialGradient>
        <radialGradient id="wr-globe" cx=".35" cy=".3"><stop offset="0" stopColor="#c9e6f7" /><stop offset="1" stopColor="#6aa9d2" /></radialGradient>
        <clipPath id="wr-glass"><rect x="752" y="86" width="356" height="318" /></clipPath>
        <clipPath id="wr-ball"><circle cx="1068" cy="440" r="31" /></clipPath>
      </defs>

      {/* wall and floor */}
      <rect width="1440" height="560" fill="url(#wr-wall)" />
      <g fill="none" stroke="#e2e4e3" strokeWidth="2">
        <path d="M660 440H1440" strokeWidth="5" stroke="#eceeed" />
        {Array.from({ length: 5 }, (_, i) => <rect key={i} x={676 + i * 146} y="460" width="118" height="66" rx="2" />)}
      </g>
      <rect y="542" width="1440" height="18" fill="#ffffff" /><path d="M0 542H1440" stroke="#dcdfde" strokeWidth="2" />
      <rect y="560" width="1440" height="80" fill="#e4d3bb" />
      <g stroke="#d2bd9f" strokeWidth="2"><path d="M0 584H1440M0 612H1440" />{[90, 330, 610, 880, 1170, 1390].map((x, i) => <path key={x} d={`M${x} ${i % 2 ? 584 : 560}v${i % 2 ? 28 : 24}`} />)}</g>

      {/* window */}
      <g clipPath="url(#wr-glass)">
        <rect x="752" y="86" width="356" height="318" fill="url(#wr-sky)" />
        {[[790, 120], [838, 104], [900, 140], [962, 108], [1088, 122], [1012, 164], [776, 178]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="1.4" fill="#fff" opacity=".8" />)}
        <circle cx="1046" cy="142" r="21" fill="#fdf6e3" /><circle cx="1046" cy="142" r="38" fill="#fdf6e3" opacity=".14" />
        <path d="M752 300 Q820 246 896 284 T1020 266 T1108 290 V404 H752Z" fill="#b9cbdc" />
        <path d={pine(1080, 318, 62)} fill="#5f7f95" /><path d={pine(1048, 314, 44)} fill="#6e8da2" />
        <path d="M752 330 Q850 290 940 322 T1108 316 V404 H752Z" fill="#e3ecf3" />
        <g transform="translate(-68 6)">
          <path d="M876 322v-26l24-18 24 18v26z" fill="#6b5248" /><path d="M868 300l32-26 32 26-5 4-27-20-27 20z" fill="#fff" />
          <rect x="893" y="302" width="14" height="13" fill="#ffd27d" /><circle cx="900" cy="308" r="24" fill="url(#wr-glow)" />
        </g>
        <path d={pine(778, 362, 78)} fill="#37566b" /><path d={pine(1000, 350, 70)} fill="#41627a" />
        <path d="M752 366 Q840 336 930 360 T1108 352 V404 H752Z" fill="#ffffff" />
        {FLAKES.map((f, i) => (
          <circle
            key={i} className="wr-flake" cx={f.cx} cy="80" r={f.r} fill="#fff"
            style={{ animationDuration: `${f.dur}s`, animationDelay: `${f.delay}s`, ['--drift' as string]: `${f.drift}px` }}
          />
        ))}
      </g>
      <g fill="none" stroke="#ffffff" strokeWidth="9"><rect x="750" y="84" width="360" height="322" strokeWidth="14" /><path d="M870 84V406M990 84V406M750 190H1110" strokeWidth="7" /></g>
      <rect x="740" y="74" width="380" height="342" fill="none" stroke="#d9dddd" strokeWidth="2" />
      <path d="M757 397q30-13 62-3 40-10 84 2 50-11 92 1 46-10 108 0v2H757z" fill="#fff" />
      <rect x="722" y="410" width="416" height="15" rx="3" fill="#fff" stroke="#d9dddd" strokeWidth="2" />

      {/* curtains */}
      <path d="M684 48h64q-8 170-22 300-8 110-4 194h-40q8-240 2-494z" fill="url(#wr-curtain)" />
      <path d="M1176 48h-64q8 170 22 300 8 110 4 194h40q-8-240-2-494z" fill="url(#wr-curtain)" />
      <path d="M668 46H1192" stroke="#b99b6b" strokeWidth="6" strokeLinecap="round" /><circle cx="666" cy="46" r="7" fill="#b99b6b" /><circle cx="1194" cy="46" r="7" fill="#b99b6b" />

      {/* string of lights */}
      <path d={`M${BULBS.slice(0, 7).reverse().map((b) => `${b.x} ${b.y}`).join('L')}L${BULBS.slice(7).map((b) => `${b.x} ${b.y}`).join('L')}`} fill="none" stroke="#8d9b8f" strokeWidth="1.6" />
      {BULBS.map((b, i) => <g key={i} className="wr-bulb" style={{ animationDelay: `${-(i % 5) * 0.7}s` }}><circle cx={b.x} cy={b.y} r="13" fill="url(#wr-glow)" /><circle cx={b.x} cy={b.y + 2} r="3.4" fill="#ffd58a" /></g>)}

      {/* tree */}
      <ellipse cx="1284" cy="566" rx="98" ry="11" fill="#b89f7d" opacity=".45" />
      <circle cx="1284" cy="360" r="190" fill="url(#wr-glow)" opacity=".35" />
      <rect x="1274" y="496" width="20" height="50" fill="#8a6a4f" /><path d="M1250 530h68l-8 36h-52z" fill="#fff" stroke="#d5d8d6" strokeWidth="2" />
      {[[1284, 398, 512, 102], [1284, 324, 440, 82], [1284, 256, 366, 62], [1284, 196, 296, 42]].map(([x, top, base, w], i) => (
        <g key={i}>
          <path d={`M${x} ${top - 20}Q${x + w * 0.45} ${top + (base - top) * 0.62} ${x + w} ${base - 8}Q${x} ${base + 20} ${x - w} ${base - 8}Q${x - w * 0.45} ${top + (base - top) * 0.62} ${x} ${top - 20}Z`} fill={['#2c5a4a', '#33664f', '#3b7258', '#457e62'][i]} />
          <path d={`M${x - w} ${base - 8}q${w * 0.12}-26 ${w * 0.3}-40q${w * 0.1} 22 ${w * 0.3} 26q${w * 0.2} 4 ${w * 0.4}-4q${w * 0.2} 14 ${w * 0.4} 0q${w * 0.2}-2 ${w * 0.3}-22q${w * 0.18} 14 ${w * 0.3} 40Q${x} ${base + 20} ${x - w} ${base - 8}z`} fill="#fff" opacity=".88" />
        </g>
      ))}
      {TREE_LIGHTS.map(([x, y], i) => <g key={i} className="wr-bulb" style={{ animationDelay: `${-(i % 7) * 0.5}s` }}><circle cx={x} cy={y} r="11" fill="url(#wr-glow)" /><circle cx={x} cy={y} r="3.6" fill="#ffd27d" /></g>)}
      <path d="M1284 146l7 17 18 1-14 12 5 18-16-10-16 10 5-18-14-12 18-1z" fill="#f2b84b" />
      <g><rect x="1354" y="522" width="52" height="42" rx="3" fill="#b3202e" /><path d="M1380 522v42" stroke="#fff" strokeWidth="7" /><path d="M1380 521q-22-20-24-5 4 7 24 5zm0 0q22-20 24-5-4 7-24 5z" fill="#fff" stroke="#d5d8d6" /></g>

      {/* rug, chair and the one person at home */}
      <ellipse cx="910" cy="588" rx="238" ry="29" fill="#f8f6f1" /><ellipse cx="910" cy="588" rx="216" ry="23" fill="none" stroke="#c9d4d2" strokeWidth="3" strokeDasharray="10 8" />
      <g>
        <path d="M846 566v18M974 566v18" stroke="#a98458" strokeWidth="10" strokeLinecap="round" />
        <path d="M884 372q0-46 26-46t26 46v30h-52z" fill="#b3202e" />
        <path d="M886 330q-4-46 24-46t24 46q0 24-24 24t-24-24z" fill="#5a3a2c" />
        <path d="M881 312q0-42 29-42t29 42z" fill="#f4f1ea" /><rect x="877" y="305" width="66" height="14" rx="7" fill="#fff" stroke="#dcdcd6" /><circle cx="910" cy="266" r="10" fill="#fff" stroke="#dcdcd6" />
        <path d="M836 392q0-38 38-38h72q38 0 38 38v150H836z" fill="url(#wr-chair)" stroke="#cfd3d1" strokeWidth="2" />
        <g fill="#c6cbc8">{[[876, 402], [910, 402], [944, 402], [893, 436], [927, 436], [876, 470], [910, 470], [944, 470]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="3" />)}</g>
        <path d="M800 462q0-22 22-22t22 22v108h-34q-10 0-10-10zM1020 462q0-22-22-22t-22 22v108h34q10 0 10-10z" fill="#fbfbfa" stroke="#cfd3d1" strokeWidth="2" />
        <rect x="838" y="520" width="144" height="50" fill="#eef0ef" stroke="#cfd3d1" strokeWidth="2" />
        <path d="M940 354h30q14 4 14 36l2 116q-26 10-54 0z" fill="#3b7258" /><path d="M944 380l40 4M940 414l44 4M937 448l48 4M934 482l51 4" stroke="#f4f1ea" strokeWidth="5" />
        <path d="M932 506l-2 14M944 509l-1 14M956 510v14M968 509v14M980 507l1 14" stroke="#3b7258" strokeWidth="4" strokeLinecap="round" />
        <rect x="809" y="418" width="25" height="24" rx="4" fill="#b3202e" /><path d="M809 424q-12 0-11 7t11 6" fill="none" stroke="#b3202e" strokeWidth="4" />
        <g className="wr-steam" fill="none" stroke="#b9c0c2" strokeWidth="2.6" strokeLinecap="round"><path d="M817 410q-6-8 0-15t0-15" /><path d="M827 410q-6-8 0-15t0-15" /></g>
      </g>

      {/* side table with the globe */}
      <path d="M1068 498v68M1042 570q26-16 52 0" stroke="#a98458" strokeWidth="7" fill="none" strokeLinecap="round" />
      <ellipse cx="1068" cy="495" rx="50" ry="9" fill="#c9a77c" />
      <path d="M1050 488h36l-8-12h-20z" fill="#a98458" /><path d="M1068 404a36 36 0 1 1 -2 72" fill="none" stroke="#a98458" strokeWidth="4" />
      <circle cx="1068" cy="440" r="31" fill="url(#wr-globe)" />
      <g clipPath="url(#wr-ball)" fill="#dcefd6"><path d="M1040 426q12-18 26-12 8 6-2 12-4 10-12 8-6 12 2 20-10 4-14-28zM1074 420q18-10 28 6-2 16-12 14-2 18-10 18-6-10-4-18-10-8-2-20z" /></g>
      <path d="M1084 398c-7 0-12 5-12 12 0 9 12 20 12 20s12-11 12-20c0-7-5-12-12-12z" fill="#b3202e" stroke="#fff" strokeWidth="2" /><circle cx="1084" cy="410" r="4" fill="#fff" />
    </svg>
  );
}
