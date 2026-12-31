import Image from "next/image";
import type { ReactNode } from "react";

export default function AircraftBanner({ children, runway = false }: { children: ReactNode; runway?: boolean }) {
  return (
    <section className={`aircraft-banner${runway ? " runway" : ""}`}>
      <Image src={runway ? "/runway.webp" : "/airframe.webp"} alt="" fill unoptimized preload />
      <div className="banner-copy">{children}</div>
      <small>Illustration</small>
    </section>
  );
}
