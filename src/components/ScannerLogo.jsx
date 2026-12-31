import React from "react";

export default function ScannerLogo({
  size = 22,
  bracketColor = "currentColor",
  beamColor = "#FF6800",
  className = "",
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Viewfinder scanner brackets */}
      <path
        d="M4 8.5V5.8A1.8 1.8 0 0 1 5.8 4H8.5M15.5 4h2.7A1.8 1.8 0 0 1 20 5.8v2.7M20 15.5v2.7a1.8 1.8 0 0 1-1.8 1.8h-2.7M8.5 20H5.8A1.8 1.8 0 0 1 4 18.2v-2.7"
        stroke={bracketColor}
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Scanned document strokes */}
      <path
        d="M8 8.5h8M8 15.5h5.2"
        stroke={bracketColor}
        strokeOpacity="0.68"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      {/* Signature orange optical scan beam */}
      <path
        d="M2.5 12h19"
        stroke={beamColor}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
