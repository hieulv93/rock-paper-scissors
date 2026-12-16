import { homepageV3 } from "./landing-assets";

/** Landing H1 "Rock Paper Scissors": the approved title artwork (crown, cloud and burst included). */
export function LandingLogo() {
  const { small, large, width, height } = homepageV3.logo;
  return (
    <h1 className="landing-logo">
      {/* Pre-sized WebP, served as-is like the other Landing artwork. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={large}
        srcSet={`${small} 1100w, ${large} 1580w`}
        sizes="(min-width: 768px) and (orientation: landscape) min(790px, 47.3vw, 84vh), min(85.1vw, 47.9vh)"
        width={width}
        height={height}
        alt="Rock Paper Scissors"
        decoding="async"
        loading="eager"
        fetchPriority="high"
      />
    </h1>
  );
}
