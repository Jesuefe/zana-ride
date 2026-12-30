/** Small Zana mark for the top of the rental shop screens. */
export default function RentalBrand({ light = false }: { light?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/zana-mark.png" alt="Zana" className="h-7 w-9 object-contain rounded-lg bg-white p-0.5" />
      <span className={`text-[13px] font-extrabold tracking-[3px] ${light ? 'text-white' : 'text-[#17342b]'}`}>ZANA</span>
    </div>
  );
}
