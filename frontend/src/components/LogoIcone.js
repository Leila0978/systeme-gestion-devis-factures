/**
 * Logo Anneessens & Co dessiné en SVG (arche, soleil à rayons, panneau en perspective).
 * Vectoriel : net à toutes les tailles, sur Mac, Windows, iPhone et Android.
 */
import React from 'react';

export default function LogoIcone({ taille = 44, titre }) {
  return (
    <svg width={taille} height={taille * 1.1} viewBox="0 0 100 110" role={titre ? 'img' : undefined}
      aria-hidden={titre ? undefined : true} aria-label={titre}>
      <defs>
        <linearGradient id="ciel-jour" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FBF2DC" />
          <stop offset="1" stopColor="#EEF1EA" />
        </linearGradient>
      </defs>
      {/* Arche */}
      <path d="M6 104V50a44 44 0 0 1 88 0v54a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4z"
        fill="url(#ciel-jour)" stroke="#B9DAF0" strokeWidth="2.5" />
      {/* Soleil et rayons */}
      <circle cx="66" cy="34" r="12" fill="#FDC232" />
      <g stroke="#FF8A00" strokeWidth="4" strokeLinecap="round">
        <path d="M64 13l1.5 5" /><path d="M79 16l-3 4.5" /><path d="M88 31l-5.5 1.5" />
        <path d="M85 46l-4.5-2.5" /><path d="M47 21l4.5 2.5" />
      </g>
      {/* Panneau */}
      <path d="M27 56h46l10 30H17z" fill="#2E95E3" stroke="#0E2A4A" strokeWidth="4" strokeLinejoin="round" />
      <path d="M29 58h13.5l-1.5 13H24.5z M58 58h13l4.5 13H59.5z M41 71h18.5l1.5 13H39.5z" fill="#1A6AD6" />
      <path d="M43 58l-3 26M57.5 58l3 26M22 71h56" stroke="#fff" strokeWidth="2.6" />
      <path d="M27 56h46l10 30H17z" fill="none" stroke="#0E2A4A" strokeWidth="4" strokeLinejoin="round" />
      {/* Pied */}
      <path d="M41 86l-3 12M59 86l3 12M30 98h40" stroke="#0E2A4A" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}
