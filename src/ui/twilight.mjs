// Editorial illustration. Decorative only, no story state.
export function twilight() {
  let seed = 83;
  const rand=()=>((seed=seed*16807%2147483647)/2147483647);
  const times=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
  const short=x=>Math.round(x*10)/10;
  const dots=times(198,i=>{
    const x=short(rand()*1060),y=short(rand()*160),r=short(.3+rand()*1.15);
    return i%13 ? '<circle cx="'+x+'" cy="'+y+'" r="'+r+'" opacity="'+short(.25+rand()*.7)+'"/>'
      : '<path d="M0-5 1-1 4 0 1 1 0 5-1 1-4 0-1-1Z" transform="translate('+x+' '+y+') scale('+r+')"/>';
  });
  const ridge=(base,offset,scale,color,n=112)=> {
    const points=[];for(let i=0;i<=n;i++){
      const y=base+scale*(Math.sin(i*.19+offset)*18+Math.cos(i*.44+offset)*7+rand()*10);
      points.push(short(1100*i/n)+','+short(y));
    }
    return '<polygon points="0,316 '+points.join(' ')+' 1100,316" fill="'+color+'"/>';
  };
  const spire=(x,y,w,h,glow='#ffc48a')=>{
    const cap=Math.round(w*1.55);
    return '<g transform="translate('+x+','+y+')"><path fill="#292449" d="M0 0v-'+h+'h'+w+'v'+h+'Z"/>'+
      '<path fill="#594061" d="M0 0V-'+h+'h'+w*.35+'V0Z"/><path d="M-2 -'+h+' '+w*.5+' -'+(h+cap)+' '+(w+2)+' -'+h+'Z" fill="#191c40" stroke="#ffd7a3" stroke-width=".5"/>'+
      '<path d="M'+w*.5+' -'+(h+cap)+'v-'+Math.round(w*.63)+'" stroke="#ffdd9d" stroke-width=".9"/>'+
      times(Math.min(Math.floor(h/11),4),i=>'<rect x="'+w*.3+'" y="'+(i*9-h+3)+'" width="'+Math.max(w*.12,1)+'" height="4" rx="1" fill="'+glow+'"/>')+'</g>';
  };
  const pines=times(29,i=>{
    const x=928+i*6,y=293-(x-928)*.42+rand()*9,k=.4+rand()*1.2;
    return '<path transform="translate('+x+' '+y+') scale('+k+')" d="M0-54 -5-37 -2-38 -8-25 -4-27 -12-11 -6-15 -15 0H15L7-15 12-11 4-27 8-25 2-38 5-37Z" fill="#10172e"/>';
  });
  return `<svg class="ww-sky" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1100 316" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
    <defs>
     <linearGradient id="ww-sunset" x1="0" y1="0" x2=".12" y2="1">
      <stop stop-color="#101533"/><stop offset=".29" stop-color="#363265"/><stop offset=".5" stop-color="#79639c"/><stop offset=".68" stop-color="#f2a486"/><stop offset="1" stop-color="#39415c"/>
     </linearGradient>
     <linearGradient id="ww-haze" x2="0" y2="1"><stop stop-color="#e49786"/><stop offset="1" stop-color="#484669"/></linearGradient>
     <radialGradient id="ww-glow"><stop stop-color="#fff2b4"/><stop offset=".2" stop-color="#ffd9ab" stop-opacity=".8"/><stop offset="1" stop-color="#ee9e85" stop-opacity="0"/></radialGradient>
     <linearGradient id="ww-moon" x1=".1" y1="0" x2=".7" y2="1"><stop stop-color="#fffbd9"/><stop offset=".55" stop-color="#ffe6b2"/><stop offset="1" stop-color="#e69981"/></linearGradient>
     <radialGradient id="ww-aurora"><stop stop-color="#7dcefc" stop-opacity=".4"/><stop offset="1" stop-color="#9983ee" stop-opacity="0"/></radialGradient>
    </defs>
    <path fill="url(#ww-sunset)" d="M0 0h1100v316H0z"/>
    <ellipse cx="810" cy="140" rx="350" ry="183" fill="url(#ww-glow)" opacity=".55"/>
    <ellipse cx="597" cy="57" rx="380" ry="68" transform="rotate(-13 597 57)" fill="url(#ww-aurora)"/>
    <g fill="#fff0cd">${dots}</g>
    <g fill="none" stroke="#ffdda4" stroke-width=".85">
      <path opacity=".49" d="M380 265Q639-69 1100 15M220 10Q840 159 1110 18"/>
      <path d="M910 16l90 15-37 33 62 20" opacity=".35"/><g fill="#fff3da">${[[910,16],[1000,31],[963,64],[1025,84]].map(([x,y])=>'<circle cx="'+x+'" cy="'+y+'" r="2"/>').join('')}</g>
      <g transform="translate(808,123)">
        <circle r="105" opacity=".58"/><circle r="111" stroke-dasharray="1 5.45" stroke-width="4" opacity=".55"/>
        <circle r="126" opacity=".45"/><ellipse rx="236" ry="58" transform="rotate(-21)" opacity=".67"/>
        <ellipse rx="192" ry="44" transform="rotate(28)" opacity=".47"/>
        <circle cx="-105" r="4" fill="#ffefa8"/><circle cx="103" cy="-67" r="10" fill="#544b7c"/><circle cx="103" cy="-67" r="6" fill="#ffdfa0"/>
        <path fill="#ffedba" d="M0-122 4-108 13-105 4-102 0-88-4-102-13-105-4-108Z"/>
      </g>
    </g>
    <circle cx="808" cy="123" r="114" fill="url(#ww-glow)"/>
    <circle cx="808" cy="123" r="68" fill="url(#ww-moon)"/>
    <path d="M627 207Q820 171 1032 41" fill="none" stroke="#fff3c8" stroke-width="1.45" opacity=".72"/>
    <g fill="#fff0c8" opacity=".44">
      <path d="M523 127l119-7 50 3 33-4 73 6-125 3zM790 141l80-7 23 2 76-4 89 4zM571 146l129-5 62 4z"/>
    </g>
    ${ridge(183,1.3,.95,'#99758d')}${ridge(196,2.7,1.15,'#655983')}
    <path fill="url(#ww-haze)" d="M450 229Q720 207 1090 216V316H450Z"/>
    ${times(72,i=>'<path d="M'+short(610+rand()*359)+' '+short(223+rand()*79)+'h'+short(rand()*32)+'" stroke="#ffe09c" stroke-width=".9" opacity=".42"/>')}
    <path fill="#524a72" d="M478 216 544 182 629 157 722 204 821 230 673 227 573 245Z"/>
    <path d="M886 198Q916 236 948 196M906 213v25M928 210v28" stroke="#352d50" stroke-width="5" fill="none"/>
    <path fill="#353153" d="M759 216 804 178 857 169 886 183 918 223 936 245 859 236Z"/>
    ${times(23,i=>spire(773+i*5.1,201+Math.abs(i-12)*1.7,5+rand()*5,15+rand()*27))}
    ${spire(824,186,17,61)}${spire(806,182,11,40)}${spire(849,188,12,50)}${spire(838,176,10,46)}
    <path fill="#232447" d="M710 234 796 195 827 188 891 203 912 231 945 241 887 238 806 223Z"/>
    ${times(59,i=>'<rect x="'+short(775+rand()*110)+'" y="'+short(207+rand()*10)+'" width="2" height="1.2" fill="#ffdb92"/>')}
    <path fill="#24213f" d="M0 315V115L333 181 444 164 548 185 621 211 689 233 744 240 636 259 798 289 893 315Z"/>
    <path fill="#1a1c3b" d="M0 316V223L495 180 666 244 719 255 595 270 842 316Z"/>
    <path fill="#262747" d="M890 249 966 194 1005 181 1100 148V316H780Z"/>
    ${pines}
    <path fill="#10172e" d="M0 316V252L339 234 582 272 706 316M780 316 928 263 975 254 1100 187V316Z"/>
    <g fill="none" stroke="#201e42" stroke-width="1.9"><path d="M630 96q6-1 9 4 2-6 9-7m7 17q5-2 8 2 3-4 7-4m-45 6q6 1 7 4 2-4 5-4"/></g>
    <g fill="#ffda94">${times(38,i=>'<circle cx="'+short(rand()*1050)+'" cy="'+short(240+rand()*76)+'" r="'+short(.4+rand()*1.5)+'" opacity="'+short(.35+rand()*.6)+'"/>')}</g>
  </svg>`;
}
