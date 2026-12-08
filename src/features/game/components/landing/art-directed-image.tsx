import { DESKTOP_COMPOSITION_MEDIA } from "./landing-assets";

interface ArtSource {
  src: string;
  width: number;
  height: number;
}

interface ArtDirectedImageProps {
  desktop: ArtSource;
  portrait: ArtSource;
  alt: string;
  className?: string;
  eager?: boolean;
  testId?: string;
}

/**
 * Serves the approved desktop or portrait (mobile / tablet-portrait) SVG variant (RPS-010 §6.2 T-07)
 * from one <img>, so the accessible tree is identical in every composition.
 */
export function ArtDirectedImage({ desktop, portrait, alt, className, eager = false, testId }: ArtDirectedImageProps) {
  return (
    <picture className={className} data-testid={testId}>
      <source media={DESKTOP_COMPOSITION_MEDIA} srcSet={desktop.src} width={desktop.width} height={desktop.height} />
      <img
        src={portrait.src}
        width={portrait.width}
        height={portrait.height}
        alt={alt}
        decoding="async"
        loading={eager ? "eager" : "lazy"}
        fetchPriority={eager ? "high" : undefined}
      />
    </picture>
  );
}
