// Default driver portrait, drawn in code so it needs no download. Used until a driver uploads a real photo.
export default function DriverAvatar({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label="Zana driver" className="rounded-full border-2 border-white shadow">
      <defs>
        <linearGradient id="zda-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#CDEFE6" /><stop offset="1" stopColor="#8FD8C3" /></linearGradient>
        <clipPath id="zda-clip"><circle cx="50" cy="50" r="50" /></clipPath>
      </defs>
      <g clipPath="url(#zda-clip)">
        <rect width="100" height="100" fill="url(#zda-bg)" />
        <path d="M12 104c2-24 18-34 38-34s36 10 38 34z" fill="#06251F" />
        <path d="M40 72l10 14 10-14z" fill="#00A082" />
        <rect x="43" y="58" width="14" height="14" rx="6" fill="#B9835F" />
        <ellipse cx="50" cy="45" rx="17" ry="19" fill="#C99468" />
        <path d="M31 40c1-15 10-22 19-22s18 7 19 22c-6-8-12-11-19-11s-13 3-19 11z" fill="#1B1B1B" />
        <path d="M30 31c3-11 11-16 20-16s17 5 20 16z" fill="#00A082" />
        <rect x="26" y="29" width="48" height="5" rx="2.5" fill="#00806A" />
        <circle cx="43" cy="46" r="2" fill="#1B1B1B" /><circle cx="57" cy="46" r="2" fill="#1B1B1B" />
        <path d="M43 55c4 4 10 4 14 0" stroke="#7A4B2E" strokeWidth="2" strokeLinecap="round" fill="none" />
      </g>
    </svg>
  );
}
