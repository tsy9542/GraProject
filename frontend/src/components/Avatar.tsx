// 原創的面試官頭像：說話時嘴巴跟著開合，等待作答時會眨眼。
export default function Avatar({ mouth, listening }: { mouth: number; listening: boolean }) {
  const open = 2.5 + mouth * 9
  return (
    <svg className={`avatar${listening ? ' is-listening' : ''}`} viewBox="0 0 200 220" role="img" aria-label="面試官頭像">
      <rect className="av-bg" width="200" height="220" rx="24" />
      <path className="av-body" d="M28 220c4-46 34-70 72-70s68 24 72 70z" />
      <path className="av-collar" d="M78 154l22 26 22-26" />
      <rect className="av-neck" x="88" y="126" width="24" height="30" rx="8" />
      <ellipse className="av-face" cx="100" cy="92" rx="44" ry="50" />
      <path className="av-hair" d="M56 88c-2-36 20-56 46-56 28 0 46 20 44 50-12-16-36-22-60-20-12 1-21 11-30 26z" />
      <g className="av-eyes">
        <ellipse cx="83" cy="97" rx="4.2" ry="5" />
        <ellipse cx="117" cy="97" rx="4.2" ry="5" />
      </g>
      <path className="av-brow" d="M73 84q10-6 20 0M107 84q10-6 20 0" />
      <path className="av-glasses" d="M70 97a13 11 0 1 0 26 0a13 11 0 1 0-26 0M104 97a13 11 0 1 0 26 0a13 11 0 1 0-26 0M96 96h8" />
      <ellipse className="av-mouth" cx="100" cy="123" rx={10 - mouth * 2} ry={open} />
    </svg>
  )
}
