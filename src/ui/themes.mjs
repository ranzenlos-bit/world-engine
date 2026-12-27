// The former CSS base stays readable. Never migrate or erase a stored skin
// when opening a panel, including values from another installation.
export const DEFAULT_THEME='obsidian-gold';
const appearance=Object.freeze({id:DEFAULT_THEME,isClassical:false});
export const normalizeThemeId=()=>DEFAULT_THEME;
export const getThemeMeta=()=>appearance;

// Single original seal. Draw the strokes in paths so rare fallback fonts,
// line height and font downloads cannot change the mark in a mobile dock.
export function sealArt(){
 return `<svg class="folio-signet" aria-hidden="true" focusable="false" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
  <path fill="#171e27" stroke="#b18b4d" stroke-width="2" d="M50 2 69 6 84 16 94 31 98 50 94 69 84 84 69 94 50 98 31 94 16 84 6 69 2 50 6 31 16 16 31 6Z"/>
  <g fill="none" stroke="#d9b877"><circle cx="50" cy="50" r="44" stroke-width="1.4"/><circle cx="50" cy="50" r="40" stroke-width="2.5" stroke-dasharray="1 4.236"/>
   <path d="M14 50Q14 23 42 15M58 15Q86 23 86 50M14 50Q14 77 42 85M58 85Q86 77 86 50"/></g>
  <path fill="#883f34" d="M50 17A33 33 0 1 0 82 59Q66 87 43 77Q16 65 24 41Q29 24 50 17Z"/>
  <path fill="#ffdf9b" d="M50 1 53 10 61 12 53 14 50 23 47 14 39 12 47 10ZM50 79 53 86 61 88 53 90 50 99 47 90 39 88 47 86ZM5 50 11 46 17 50 11 54ZM83 50 89 46 95 50 89 54Z"/>
  <g class="folio-glyph" fill="#f8d998">
   <path d="M34 24Q45 24 41 31Q33 44 18 52Q28 42 34 24ZM31 42 37 39 36 58Q36 73 32 74Q28 72 30 61Z"/>
   <path d="M43 29Q56 30 52 40L48 39Z M57 21Q69 22 66 28L60 44Q54 63 36 74Q48 60 53 44L57 28Z"/>
   <path d="M38 46Q55 42 70 38L75 37 80 42Q76 46 75 54Q72 71 64 74L55 66 64 67Q69 61 71 44L49 49 42 51Z M56 51Q68 54 64 61Q60 62 56 51Z"/>
  </g>
  <path fill="#fff0ba" d="M79 19 81 24 86 26 81 28 79 33 77 28 72 26 77 24Z"/>
 </svg>`;
}
