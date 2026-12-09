import type { CSSProperties } from "react";
import { DESKTOP_COMPOSITION_MEDIA, TABLET_PORTRAIT_MEDIA } from "./landing-assets";

export interface ResponsiveWebPVariants {
  desktop: string;
  tablet: string;
  mobile: string;
}

interface ResponsiveWebPImageProps {
  variants: ResponsiveWebPVariants;
  /** The replaced SVG's intrinsic size: kept on the <img> so the box and aspect ratio are unchanged. */
  width: number;
  height: number;
  ariaHidden?: boolean;
}

const HIDDEN: CSSProperties = { display: "none" };

/**
 * RPS-017: serves the responsive raster variants as-is (no next/image re-encoding) chosen by the
 * existing composition breakpoints — desktop composition, tablet portrait, and all other viewports (sizes in
 * landing-assets.ts). <picture> is display: contents and its <source> elements display: none, so the <img> is laid out
 * exactly where the replaced next/image <img> was, under the same CSS selectors. aspect-ratio is pinned to
 * the SVG's width:height because the raster pixel sizes are rounded.
 */
export function ResponsiveWebPImage({ variants, width, height, ariaHidden }: ResponsiveWebPImageProps) {
  return (
    <picture style={{ display: "contents" }}>
      <source media={DESKTOP_COMPOSITION_MEDIA} srcSet={variants.desktop} style={HIDDEN} />
      <source media={TABLET_PORTRAIT_MEDIA} srcSet={variants.tablet} style={HIDDEN} />
      <img
        src={variants.mobile}
        width={width}
        height={height}
        alt=""
        aria-hidden={ariaHidden || undefined}
        loading="eager"
        decoding="async"
        style={{ aspectRatio: `${width} / ${height}` }}
        data-rps017-webp=""
      />
    </picture>
  );
}

interface Size {
  width: number;
  height: number;
}

interface ResponsiveWebPArtDirectedImageProps {
  variants: ResponsiveWebPVariants;
  /** Intrinsic sizes of the replaced desktop and portrait SVGs (as ArtDirectedImage puts on <source> / <img>). */
  desktop: Size;
  portrait: Size;
  alt: string;
  className?: string;
  eager?: boolean;
  testId?: string;
}

/**
 * RPS-017 twin of ArtDirectedImage (same <picture> element, class, test id, alt and loading) with a
 * third, tablet-portrait source. Desktop composition → desktop raster (from the desktop SVG); tablet portrait →
 * tablet raster and all other viewports → mobile raster (both from the portrait SVG, which those viewports show
 * today). When desktop and portrait share one aspect ratio it is pinned, as the raster pixel sizes are rounded.
 */
export function ResponsiveWebPArtDirectedImage({ variants, desktop, portrait, alt, className, eager = false, testId }: ResponsiveWebPArtDirectedImageProps) {
  const sameRatio = desktop.width * portrait.height === portrait.width * desktop.height;
  return (
    <picture className={className} data-testid={testId}>
      <source media={DESKTOP_COMPOSITION_MEDIA} srcSet={variants.desktop} width={desktop.width} height={desktop.height} />
      <source media={TABLET_PORTRAIT_MEDIA} srcSet={variants.tablet} width={portrait.width} height={portrait.height} />
      <img
        src={variants.mobile}
        width={portrait.width}
        height={portrait.height}
        alt={alt}
        decoding="async"
        loading={eager ? "eager" : "lazy"}
        fetchPriority={eager ? "high" : undefined}
        style={sameRatio ? { aspectRatio: `${portrait.width} / ${portrait.height}` } : undefined}
        data-rps017-webp=""
      />
    </picture>
  );
}
