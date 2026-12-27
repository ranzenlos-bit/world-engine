// Original vector frontispiece. No remote assets, timers or host information.
export function nightfall(){
  let seed=6119;
  const r=()=>((seed=seed*16807%2147483647)/2147483647);
  const seq=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
  const headland=(level,amp,c,offset)=>{
    const ridge=seq(94,i=>{
      const x=i*14, y=level-amp*(.4*Math.sin(i*.23+offset)+.29*Math.cos(i*.47+offset)+r()*.22+.1*Math.sin(i));
      return 'L'+x+' '+y.toFixed(1);
    });
    return '<path d="M0 337'+ridge+'V340H0Z" fill="'+c+'"/>';
  };
  const trees=seq(48,i=>{
    const x=1035+i*5.5;
    const h=(r()*.8+.3)*(24+Math.max(0,i-18)*2.5);
    const y=277+Math.sin(i*.24)*12-Math.max(0,i-25)*1.8;
    return `<path d="M${x} ${y-h}l${-h/6} ${h*.68}l${h/16} -2l${-h/6} ${h*.44}h${h*.54}l${-h/6} ${-h*.44}l${h/16} 2Z"/>`;
  });
  const homes=seq(27,i=>{
    const x=565+i*10+(r()*7|0),y=322-8*Math.sin(i*.22)-r()*7;
    return `<g transform="translate(${x},${y})"><path d="M-8 12V0L0-7 9 0V12Z" fill="#1d4255"/><path d="M-11 1L0-8 10 1H6L0-4 -7 1Z" fill="#122e44"/><path fill="#ffcb81" d="M-5 3h2v3h-2zM2 3h3v3H2z"/></g>`;
  });
  return `<svg class="voy-coast" viewBox="0 0 1280 464" preserveAspectRatio="xMaxYMid slice" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
   <linearGradient id="vc-sky" x2="0" y2="1"><stop stop-color="#0a233c"/><stop offset=".36" stop-color="#276078"/><stop offset=".63" stop-color="#c78474"/><stop offset=".77" stop-color="#f0bd81"/><stop offset="1" stop-color="#304960"/></linearGradient>
   <radialGradient id="vc-sunset"><stop stop-color="#ffe2a7"/><stop offset=".3" stop-color="#ffc07e" stop-opacity=".88"/><stop offset=".67" stop-color="#ff986a" stop-opacity=".38"/><stop offset="1" stop-color="#ea806c" stop-opacity="0"/></radialGradient>
   <linearGradient id="vc-sea" x2=".06" y2="1"><stop stop-color="#68949a"/><stop offset=".3" stop-color="#32667b"/><stop offset="1" stop-color="#102d45"/></linearGradient>
   <linearGradient id="vc-lens"><stop stop-color="#ffe091" stop-opacity=".02"/><stop offset="1" stop-color="#ffe691" stop-opacity=".65"/></linearGradient>
   <radialGradient id="vc-flare"><stop stop-color="#fff"/><stop offset=".2" stop-color="#fff8c3"/><stop offset=".45" stop-color="#ffbb57" stop-opacity=".55"/><stop offset="1" stop-color="#ff9376" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="1280" height="464" fill="url(#vc-sky)"/>
  <ellipse cx="920" cy="246" rx="423" ry="258" fill="url(#vc-sunset)"/>
  <g fill="#ffebc1">${seq(136,()=>`<circle cx="${Math.floor(r()*1280)}" cy="${Math.floor(r()*214)}" r="${(.4+r()*.85).toFixed(1)}" opacity="${(.35+r()*.65).toFixed(1)}"/>`)}</g>
  <g fill="none" stroke="#f6d590" opacity=".56" stroke-width="1"><circle cx="947" cy="220" r="163"/><circle cx="947" cy="220" r="169" stroke-dasharray="1 5"/><ellipse cx="947" cy="220" rx="340" ry="97" transform="rotate(-22 947 220)"/><path d="M947 35v24M936 47h22M728 153l41-34 64 8 14-31"/></g>
  <g fill="#ffdfa3">${[[947,47],[728,153],[769,119],[833,127],[847,96],[1166,80],[640,173]].map(([x,y],i)=>`<path transform="translate(${x} ${y}) scale(${i?.54:1.25})" d="M0-10Q1-1 7 0Q1 1 0 10Q-1 1-7 0Q-1-1 0-10"/>`).join('')}</g>
  <circle cx="947" cy="220" r="87" fill="#ffebac"/>
  <g fill="#ffdcac" opacity=".45"><path d="M624 206l99-4 18-8 73 3 42 7 60 1-172 8Z M1102 127l26-4 21-6 64-4 61 11-111 5Z M654 249l103-12 51 4 23 5 75 2-113 7Z M902 254l81-3 21-7 118 5 33 3-166 5Z"/></g>
  <g stroke="#693f42" stroke-linecap="round" fill="none" stroke-width="2.5"><path d="M840 170q11-4 16 3 3-10 17-13M892 151q7-2 11 4 3-7 11-8M826 182q5-2 10 2l8-6"/></g>
  ${headland(293,62,'#b17769',1)}${headland(305,49,'#6f6370',4)}${headland(314,43,'#375166',.5)}
  ${homes}
  <path fill="url(#vc-sea)" d="M0 333h1280v131H0z"/>
  <g stroke-linecap="round">${seq(106,i=>{
    const y=337+r()*120,x=460+r()*795;
    return `<path d="M${x|0} ${y|0}h${3+(r()*56|0)}" stroke="${i%2?'#99ccd3':'#ffda9d'}" stroke-opacity=".29" stroke-width="${1+i%2}"/>`;
  })}${seq(38,i=>`<path d="M${913+(r()*60|0)-i} ${333+i*3}h${4+(r()*46|0)+i*.6}" stroke="#ffc479" stroke-opacity="${.8-i*.013}" stroke-width="2"/>`)}</g>
  <g fill="#112b42">${trees}<path d="M965 343l19-19 22-8 11-35 17-7 29-29 39 8 70 13 54-22 54-35v173l-69-7-40-15-73-4-53-13Z"/></g>
  <g fill="#2b4b57"><path d="M995 328l31-38 29-15-17 24 7 9-23 16ZM1058 308l16-30 12-3-9 24 26 16-31-5ZM1130 271l37 9-21 25-42-25Z"/></g>
  <path fill="#d0865b" d="M983 326l34-46 18-8 24-28-5 16-29 26-11 24Z"/>
  <g transform="translate(1084 126)">
    <path fill="#f0d1a3" d="M-15 16L-34 136H30L15 16Z"/>
    <path fill="#9c5152" d="M-22 57h44l5 30h-54z"/>
    <path fill="#162b40" opacity=".75" d="M-1 16H15L32 136H-5L0 91Z"/>
    <path fill="#0b2033" d="M-24 13h48v8h-48zM-17-12v25h34v-25zM-24-12l23-15V-40h2v13l23 15Z"/>
    <path fill="#ffdf93" d="M-14-9h9v19h-9zM-3-9h8v19h-8zM7-9h7v19H7zM-11 34h5v12h-5zM-12 66h6v13h-6zM-12 100h5v12h-5Z"/>
    <path d="M-24 13V3h48v10M-20 3V14M20 3V14" stroke="#162234" stroke-width="2" fill="none"/>
    <path class="voy-beam" fill="url(#vc-lens)" d="M-13 1L-312-72 -376-22 -13 8Z"/>
    <circle cx="-10" cy="2" r="42" fill="url(#vc-flare)"/>
    <path d="M-76 146v-30l22-17 32 19 15-7 42 19v19Z" fill="#0b2238"/>
    <path d="M-71 122l17-13 18 14v22h-35Z" fill="#905453"/>
    <path fill="#ffce79" d="M-62 125h7v9h-7zm13 0h6v9h-6zm24 4h6v9h-6zm25 1h9v8H0z"/>
  </g>
  <g transform="translate(835 356)"><path fill="#122838" d="M-39-1H41L26 8H-25ZM-2-71h2V0h-2Z"/><path fill="#ffd599" d="M-6-58v50h-33Q-20-25-6-58ZM4-69L33-9H4Z"/><path d="M-10 12h30m-45 4h39" stroke="#e79972" stroke-width="2"/></g>
  <path fill="#0b2034" d="M0 311l335-50 161 28 118 56 59 8 57 33-100 11-65 67H0ZM1280 358l-117 34-41 7-29 26-98 25-26 14h311Z"/>
  </svg>`;
}
