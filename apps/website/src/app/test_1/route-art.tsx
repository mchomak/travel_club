const routes: Record<string, string> = {
  "01": "M-4 104Q44 44 92 100T187 68Q206 28 245 51T364 26",
  "02": "M-6 145C50 99 56 155 96 101S148 41 178 75S237 152 274 89S315 61 366 27",
  "03": "M-4 29Q18 18 70 58T161 100T244 116T370 70",
  "04": "M-8 156L66 127L51 92L100 71L118 110L201 74L213 98L305 54L337 120L372 103",
};

export function RouteArt({ id, overlay }: { id: string; overlay: boolean }) {
  return <svg viewBox="0 0 360 180" preserveAspectRatio="xMidYMid slice" fill="none"
    stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
    <g stroke={overlay ? "var(--tc-paper)" : "var(--tc-red)"}>
      <path d={routes[id]} strokeDasharray="5 4" strokeWidth="2" />
      {[0.16, 0.78].map(offset => <path key={offset} d={routes[id]} pathLength="1"
        strokeDasharray={`0 ${offset} 0.001 1`} strokeLinecap="round" strokeWidth="8" />)}
    </g>
    {!overlay && <>
      <g opacity=".24" strokeWidth=".65">
        {Array.from({ length: 22 }, (_, i) =>
          <path key={i} transform={`translate(${i * 6} ${i * 8})`}
            d="M-170 36C-94-65-63 99-12 37S21-7 78-47S139 4 180-51S300-132 408-69" />)}
        {Array.from({ length: 14 }, (_, i) =>
          <path key={i} transform={`translate(${i * 4} ${i * 6})`}
            d="M78 204C123 142 174 208 219 153S240 84 290 98S355 76 385 65" />)}
        <path d="M36 0v180M108 0v180M180 0v180M252 0v180M324 0v180M0 54h360M0 126h360" strokeDasharray="2 3" />
      </g>
      <g transform="translate(180 90) rotate(-12)">
        <circle r="65" strokeDasharray="1 5.8" />
        <circle r="59" strokeWidth=".65" />
        <circle r="54" strokeWidth="1.6" fill="var(--tc-paper)" />
        {id === "01" && <path d="M-28-9h50q0 26-14 30h-22q-14-4-14-30ZM22-6c22-6 17 20-5 18M-36 22q32 13 66 0ZM-12-16c9-8-9-11 1-21M2-16c12-9-8-12 3-24M-22-4q0 13 9 19" />}
        {id === "02" && <>
          <circle r="41" strokeDasharray="1 2.22" strokeWidth="4" />
          <circle r="35" strokeWidth=".65" />
          <path d="M0-49L7-7L33 0L7 7L0 48L-7 7L-33 0L-7-7ZM-23-23L23 23M-23 23L23-23" />
          <path d="M0-49L7-7L0 0L-7-7ZM0 0V48L-7 7Z" fill="var(--tc-red)" stroke="none" />
          <circle r="3" fill="currentColor" />
        </>}
        {id === "03" && <path d="M-32-20l22-9 20 9 22-9v49l-22 9-20-9-22 9ZM-10-29v49m20-40v49M-23 15Q-14-9-3-2T22-13m-6 0h12m-6-6v12" />}
        {id === "04" && <path d="M-38 29H38M-34 26V-1h19v27M15 26V-1h19v27M-36-1l12-15 11 15M13-1l11-15L36-1M-12 28V-7h24v35M-14-7L0-38L14-7ZM0-38v-7M-8-11H8M-5 28v-9a5 5 0 0 1 10 0v9M-26 7h4v9h-4ZM22 7h4v9h-4ZM5 3a5 5 0 1 1-10 0a5 5 0 1 1 10 0M0 0v3h3" />}
      </g>
    </>}
  </svg>;
}
