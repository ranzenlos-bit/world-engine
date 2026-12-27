// A small original panorama. One deterministic print per panel. No timers, images or fonts to fetch.
export function nightfall(){
 let seed=707;
 const rnd=()=>((seed=(seed*48271)%2147483647)/2147483647);
 const seq=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('');
 const star=(x,y,r)=>`<path transform="translate(${x} ${y}) scale(${r})" d="M0-1Q.07-.1.75 0Q.07.1 0 1Q-.07.1-.75 0Q-.07-.1 0-1" fill="#fff7c7"/>`;
 const ridge=(y,h,f,paint)=>`<path fill="${paint}" d="M0 334V${y} ${seq(151,i=>{
   const x=8*i;
   return 'L'+x+' '+Math.round(y-h*(.53+.28*Math.sin(i*f)+.15*Math.sin(i*.29)+.08*Math.cos(i*.12)+.076*rnd()))
 })}V334Z"/>`;
 const pine=(x,y,h,fill)=>`<path fill="${fill}" transform="translate(${x} ${y}) scale(${h/100})" d="M-2 4V-13L-24-8L-12-21L-19-20L-9-36L-16-33L-7-51L-13-49L-5-69L-9-66L0-100L9-66L5-68L14-48L8-50L17-33L10-36L21-19L13-21L25-7L2-13V4Z"/>`;
 const village=seq(46,i=>{
   const x=702+i*10,y=222+Math.round(8*Math.sin(i*.21)-28*Math.exp(-((i-30)**2)/35)+rnd()*10);
   return `<g transform="translate(${x},${y}) scale(${.55+rnd()*.7})"><path d="M-8 2V-9L-1-17L8-9V4Z" fill="${i%2?'#263558':'#263e61'}"/><path d="M-9-8L-2-18L9-9L-1-13Z" fill="#191f3f"/><path d="M-5-8v4M0-7v3M4-8v4" stroke="#ffcf80" stroke-width="1.6" opacity="${.4+rnd()*.6}"/></g>`
 });
 return `<svg class="jr-art" viewBox="0 0 1200 330" preserveAspectRatio="xMaxYMid slice" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
 <defs>
  <linearGradient id="jr-s" x2="0" y2="1"><stop stop-color="#101934"/><stop offset=".35" stop-color="#344878"/><stop offset=".57" stop-color="#9e7999"/><stop offset=".72" stop-color="#fabc99"/><stop offset="1" stop-color="#12213a"/></linearGradient>
  <radialGradient id="jr-fire"><stop stop-color="#ffedb9"/><stop offset=".37" stop-color="#ffcb9f" stop-opacity=".6"/><stop offset="1" stop-color="#ffb492" stop-opacity="0"/></radialGradient>
  <linearGradient id="jr-sea" x2="0" y2="1"><stop stop-color="#5e7198"/><stop offset=".48" stop-color="#334772"/><stop offset="1" stop-color="#101c33"/></linearGradient>
  <linearGradient id="jr-tide"><stop stop-color="#6accdf" stop-opacity="0"/><stop offset=".56" stop-color="#96ebee" stop-opacity=".33"/><stop offset="1" stop-color="#c4a9e4" stop-opacity="0"/></linearGradient>
  <linearGradient id="jr-fade"><stop stop-color="#10192e" stop-opacity=".96"/><stop offset=".37" stop-color="#13223d" stop-opacity=".82"/><stop offset=".69" stop-color="#192340" stop-opacity="0"/></linearGradient>
 </defs>
 <rect width="1200" height="330" fill="url(#jr-s)"/>
 <path d="M125 80 Q410 50 540 88T839 55T1290 18Q970 16 891 92T557 127T125 80" fill="url(#jr-tide)"/>
 <path d="M240 128Q420 30 646 81T981 0Q816 134 622 98T240 128" fill="url(#jr-tide)"/>
 <circle cx="926" cy="146" r="201" fill="url(#jr-fire)"/>
 <g fill="#fcf5cf">${seq(185,i=>`<circle cx="${Math.round(rnd()*1199)}" cy="${Math.round(170*rnd())}" r="${(.36+rnd()*.86).toFixed(1)}" opacity="${(.25+rnd()*.7).toFixed(2)}"/>`)}</g>
 <g stroke="#fce6aa" fill="none" stroke-width=".85" opacity=".54">
 <circle cx="926" cy="144" r="84"/><circle cx="926" cy="144" r="92" stroke-dasharray="1 6"/><path d="M443 0Q735 230 1200 16M580 200Q820 8 1120 0M926 25V67"/></g>
 <g class="jr-gleam">${star(926,37,12)+star(746,83,7)+star(798,31,4)+star(1069,60,7)+star(635,117,6)+star(563,42,5)+star(331,32,7)}</g>
 <circle cx="926" cy="144" r="60" fill="#fff2cd"/>
 <path d="M866 149Q900 159 967 148L989 178L949 215L880 194Z" fill="#ffe1b5" opacity=".45"/>
 <g fill="#ffead0" opacity=".35">${seq(15,i=>`<path d="M${Math.round(494+rnd()*680)} ${Math.round(95+rnd()*90)}q68 -5 122 -2q-50 3 -122 2"/>`)}</g>
 <g stroke="#333559" stroke-width="1.7" fill="none"><path d="M845 135q6-1 10 4q2-7 7-7m-32 18q3-2 7 2q2-5 6-6m14 19q5-1 8 2q1-5 6-7"/></g>
 ${ridge(241,80,.19,'#685d86')+ridge(260,76,.234,'#47537a')+ridge(257,55,.153,'#30466d')}
 ${village}
 <path d="M0 235H1200V330H0Z" fill="url(#jr-sea)"/>
 ${seq(115,i=>{const y=236+Math.floor(rnd()*90),x=Math.floor(590+rnd()*601);return `<path d="M${x} ${y}h${Math.round(3+rnd()*49)}" stroke="${Math.abs(x-907)<64?'#ffcd94':'#9cbfec'}" opacity="${(.15+rnd()*.36).toFixed(2)}"/>`})}
 ${seq(31,i=>`<path d="M${Math.round(914+(rnd()-.5)*(52+i*3))} ${237+i*2}h${Math.round(6+rnd()*26)}" stroke="#ffe6ad" opacity=".74" stroke-width="1.4"/>`)}
 <g transform="translate(842 264)"><path d="M-27-3H25L17 3H-19Z" fill="#111831"/><path d="M0 0V-47" stroke="#15213b" stroke-width="1.8"/><path d="M-3-43Q-4-15-2-6L-23-6Q-10-28-3-43M3-32L18-6L3-6Z" fill="#172545"/><path d="M1-45l10 4-10 2" fill="#ffc483"/></g>
 <path fill="#172846" d="M920 269L961 244L986 234L1000 219L1047 194L1088 212L1131 196L1200 203V330H1022Z"/>
 <g transform="translate(1025 197)">
 <path d="M-8-73L-256-113L-235-76L-9-62Z" fill="#fff3bc" opacity=".19"/>
 <path d="M-15 6L-9-60H9L16 6Z" fill="#14223e"/><path d="M-15 5L-9-59H-3L-5 4Z" fill="#f6b287"/>
 <path d="M-13-59h26v-6h-26ZM-11-79L0-92L11-79Z" fill="#111c39"/>
 <path d="M-8-65v-13H8v13Z" fill="#ffebb6"/><path d="M0-78v14M0-92v-9M-12-64v-14h24v14" stroke="#1c2441" stroke-width="2" fill="none"/>
 <circle cy="-70" r="29" fill="url(#jr-fire)"/>${star(-4,-71,11)}
 <path d="M2-26v7M2-48v6" stroke="#ffc37f" stroke-width="3"/>
 <path d="M14-2v-15l14-10 22 11V4L-21 8l-16 7v-19l13-9 12 7Z" fill="#111c33"/><path d="M24-12v6m7-6v6m7-6v6m-66 4v4" stroke="#ffda99" stroke-width="3"/>
 </g>
 ${seq(23,i=>pine(1092+5*i,230-30*Math.sin(i*.06),30+rnd()*75,'#132340'))}
 <path d="M0 230Q400 192 682 236L782 284L637 322H0Z" fill="#17233d"/>
 ${seq(42,i=>pine(326+10*i,254+i*.52,31+rnd()*63,'#17233d'))}
 <path d="M0 278L353 235L790 314L880 336L994 284L1095 239L1200 222V330H0Z" fill="#0b162c"/>
 ${seq(18,i=>pine(1077+8*i,285-i*1.8,40+rnd()*117,'#0b162c'))}
 <rect width="1200" height="330" fill="url(#jr-fade)"/>
 </svg>`;
}
