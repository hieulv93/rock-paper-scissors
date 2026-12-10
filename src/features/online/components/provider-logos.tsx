/**
 * Provider brand marks for the Login Screen, inlined as SVG (no dependency, no network request).
 * Google: the standard multicolour "G" used on Google sign-in buttons. Facebook: the blue circular "f" mark.
 * Decorative: each button's text names the provider, so the marks are hidden from assistive technology.
 */
export function GoogleLogo({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

export function FacebookLogo({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 1024 1024" aria-hidden="true" focusable="false">
      <path
        fill="#0866FF"
        d="M1024 512C1024 229.23 794.77 0 512 0S0 229.23 0 512c0 240.11 165.31 441.59 388.31 496.92V668.46H282.74V512h105.57v-67.42c0-174.27 78.87-255.05 249.96-255.05 32.44 0 88.41 6.37 111.31 12.73v141.83c-12.08-1.27-33.07-1.91-59.15-1.91-83.95 0-116.39 31.8-116.39 114.47V512h167.26l-28.69 156.46H574.04v351.8C833.48 988.92 1024 772.53 1024 512z"
      />
      <path
        fill="#FFFFFF"
        d="M712.61 668.46 741.3 512H574.04v-55.65c0-82.67 32.44-114.47 116.39-114.47 26.08 0 47.07.64 59.15 1.91V202.26c-22.9-6.36-78.87-12.73-111.31-12.73-171.09 0-249.96 80.78-249.96 255.05V512H282.74v156.46h105.57v340.46A515.9 515.9 0 0 0 512 1024c21.03 0 41.74-1.29 62.04-3.74v-351.8h138.57z"
      />
    </svg>
  );
}
