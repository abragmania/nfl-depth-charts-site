// Everything outside the field scales with the root font size (styles.css's html clamp); the field scales by its
// own fit. A pixel constant written for a 16px root goes through here so it grows with the chrome around it.
function rootPx() {
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") return 16;
  return parseFloat(getComputedStyle(document.documentElement)?.fontSize) || 16;
}

// A design pixel as a real one; dividing a measured width by remPx(1) turns it back into design pixels.
export const remPx = (px) => (px * rootPx()) / 16;

// An SVG drawn in design pixels, sized so that the whole chart, its own lettering included, grows with the root.
export const svgSize = (width) => `width:${width / 16}rem;height:auto`;
