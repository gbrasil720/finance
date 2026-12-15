/** The welcome and pause screens' fjord at sunrise (from the prototype). */
export function Scene() {
  return (
    <svg
      className="scene"
      aria-hidden="true"
      viewBox="0 0 1600 464"
      width="1600"
      height="464"
    >
      <defs>
        <linearGradient id="onb-sky" x2="0" y2="1">
          <stop offset=".2" stopColor="#f8f6ee" />
          <stop offset="1" stopColor="#ffd2a2" />
        </linearGradient>
        <linearGradient id="onb-water" x2="0" y2="1">
          <stop stopColor="#547c91" />
          <stop offset=".85" stopColor="#142f45" />
        </linearGradient>
        <linearGradient id="onb-texture" x2="0" y2="1">
          <stop stopColor="white" stopOpacity="0" offset=".04" />
          <stop stopColor="white" offset=".38" />
          <stop stopColor="white" offset=".8" />
          <stop stopColor="white" stopOpacity="0" offset="1" />
        </linearGradient>
        <mask id="onb-fade">
          <rect width="1600" height="464" fill="url(#onb-texture)" />
        </mask>
        <filter id="onb-grain">
          <feTurbulence
            baseFrequency=".52"
            numOctaves="3"
            stitchTiles="stitch"
          />
        </filter>
      </defs>
      <path fill="url(#onb-sky)" d="M0 0h1600v302H0z" />
      <circle className="sun" cx="800" cy="255" r="95" fill="#e85622" />
      <path
        fill="#b5bdba"
        d="M0 270L370 145l55 37 66-22 65 50 36-12 55 32 36-6 75 57 90-10 94-47 33 6 80-52 22 3 90-66 433 144v48H0z"
      />
      <path
        fill="#7794a0"
        d="M0 142l326-55 75 47 46 4 88 86 24 4 28 21 52 7 76 43 195-6 86-45 38-5 42-44 32-7 96-93 396 20v184H0z"
      />
      <path
        fill="#3a6077"
        d="M0 0l170 60 46 60 62 22 65 71 70 15 77 47 85 25H0zm1600 24-132-9-92 85-26 6-93 100-49 10-76 51-114 33h582z"
      />
      <path
        fill="#25485f"
        d="M0 0l61 32 93 128 141 75 44 36 101 30H0zm1600 56-79 29-58 74-106 61-56 46-125 35h424z"
      />
      <path fill="url(#onb-water)" d="M0 299h1600v165H0z" />
      <path
        className="light"
        fill="#ffb16c"
        d="M672 300h247l-87 4 59 3-170 3 52-5zm66 16 123-3-23 5-86 1zm-46 10 155-4 54 3-137 4zm74 8 96-1-62 3zm-52 10 154-3-20 4zm41 10 76-2 80 4zm-52 11 116-2-38 4zm55 14 100-4-18 4z"
      />
      <path
        fill="#9fbdc6"
        d="M90 310h536l-118 4zm898 5 466-6-116 5zm-727 15 331-5-92 6zm748 6 243-7-58 5zm-685 16 287-3-97 5zm573 17 461-13-170 9zm-571 4 343-2-178 5zm243 24 305-4-104 4z"
      />
      <path
        fill="#142f45"
        d="M0 114l110 109 85 26 44 30 113 26-111 6 45 12-136 25L0 364zm1600 20-71 67-70 22-54 54-122 33 94 12-33 9 256 60z"
      />
      <g fill="#142f45">
        <path d="M941 260h2v88h-2zM900 344h78l-10 10h-54z" />
        <path d="M629 148q15-1 21 9 5-12 22-16-15 7-21 21-9-11-22-14m47-23q9 0 13 5 5-7 14-8-10 5-13 12-6-6-14-9m-78 51q9-1 14 4 3-7 12-9-8 5-11 13-6-7-15-8" />
      </g>
      <path fill="#fff2cf" d="M938 267v72h-37zM946 282l26 57h-26z" />
      <path
        fill="#f8e3be"
        opacity=".56"
        d="M909 360h56l-30 4zm15 9 41-2-22 4zm-4 7h24l-8 3z"
      />
      <path
        mask="url(#onb-fade)"
        filter="url(#onb-grain)"
        opacity=".13"
        style={{ mixBlendMode: "multiply" }}
        d="M0 0h1600v464H0z"
      />
    </svg>
  );
}
