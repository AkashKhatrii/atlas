/** CSS starfield shown behind the transparent globe map. */
export function Starfield() {
  return (
    <div
      aria-hidden
      className="absolute inset-0 bg-[#02030a]"
      style={{
        backgroundImage:
          "radial-gradient(1px 1px at 20% 30%, #fff 50%, transparent 51%), radial-gradient(1px 1px at 70% 60%, #fff 50%, transparent 51%), radial-gradient(1.5px 1.5px at 40% 80%, #cfd8ff 50%, transparent 51%), radial-gradient(1px 1px at 85% 15%, #fff 50%, transparent 51%), radial-gradient(ellipse 60% 18% at 50% 50%, rgba(140,150,220,0.18), transparent 70%)",
        backgroundSize: "240px 240px, 300px 300px, 360px 360px, 200px 200px, 100% 100%",
      }}
    />
  );
}
