// src/ui/graph_canvas.mjs
// 零外部依赖交互式星图引擎：
//   1. 「人物关系」模式（默认）：仿王者荣耀英雄关系网星盘——以焦点角色为中心，
//      四周环绕关联角色星徽、双层发光贝塞尔弧线、线上关系标签胶囊，支持点击看双人关系档案与切换焦点中心。
//   2. 「知情星轨」模式：地点-角色-事实三环知识溯源图，排查谁知道/不知道哪些秘密事实。
import { knowledgeView } from '../core/knowledge.mjs';
import { nameMark, closeView, playChart } from './star_chart.mjs';
import { renderBook, bookCommand, paintBook } from './star-reader.mjs';
import { observatory, observeCommand } from './observatory.mjs';
import { mountCalendar } from './calendar-editor.mjs';
export { nameMark };

const VIEW_W = 720;
const VIEW_H = 440;
const CX = VIEW_W / 2;
const CY = VIEW_H / 2;

const viewStates = new WeakMap();

// Keep the same chart mounted while its owner is unchanged. Match people
// by id, never by their position or display name. Renderer inputs are still
// the newly filtered view: unreferenced nodes must disappear in this turn.
const brokenAvatar=new WeakMap();
const chartKeys=['skyNode','nid','obPerson','obFact','obRelated','obList','ob','orbitGo','sky','act','linkTo','to'];
function childKey(el){
  if(el.nodeType!==1)return '#'+el.nodeType;
  if(el.localName==='img')return 'img:'+el.getAttribute('src');
  if(el.localName==='image')return 'image:'+el.getAttribute('href');
  const role=el.getAttribute('class')?.split(/\s+/)[0]||'';
  const type=el.localName+'.'+role;
  for(const key of chartKeys){
    const value=el.dataset?.[key];
    if(value!==undefined)return type+':'+key+':'+value;
  }
  return type;
}

function patchChart(el,next){
  if(el.nodeType!==1){
    if(el.nodeValue!==next.nodeValue)el.nodeValue=next.nodeValue;
    return;
  }
  // No write to an unchanged src/href. In particular do not restart avatar
  // decoding, the star dial, the focus ring or the surrounding panel.
  for(const attr of Array.from(el.attributes)){
    if(!next.hasAttribute(attr.name))el.removeAttribute(attr.name);
  }
  for(const a of next.attributes){
    if(el.getAttribute(a.name)!==a.value)el.setAttribute(a.name,a.value);
  }
  // These plates are constant SVG, omitted by same-view renders. They stay
  // attached to the original document, including both responsive horizons.
  const permanent=n=>n?.localName==='svg'&&n.matches('.we-sk-night,.we-sk-dial,.ob-horizon');
  // A failed SVG portrait already revealed its glyph. A normal repaint
  // must not hide it again when there is no new image load to fire an error.
  const failed=brokenAvatar.get(el);
  if(failed){
    const img=next.querySelector('img,image');
    if(img&&childKey(img)===failed){
      if(img.localName==='img')img.remove();
      else {
        img.style.display='none';
        const glyph=next.querySelector('.we-hero-glyph-fallback');
        if(glyph)glyph.style.display='';
      }
    }else brokenAvatar.delete(el);
  }
  const pool=new Map();
  for(const child of el.childNodes){
    if(permanent(child))continue;
    const key=childKey(child);
    if(!pool.has(key))pool.set(key,[]);
    pool.get(key).push(child);
  }
  let at=el.firstChild;
  for(const item of Array.from(next.childNodes)){
    while(permanent(at))at=at.nextSibling;
    const same=pool.get(childKey(item));
    // Only the moving sparks need a fresh CSS animation when replay is hit.
    const old=item.nodeType===1&&item.classList.contains('ob-flow')?null:same?.shift();
    if(!old){el.insertBefore(item,at);continue}
    if(old!==at){
      if(el.moveBefore&&el.isConnected&&old.nodeType===1)el.moveBefore(old,at);
      else el.insertBefore(old,at);
    }
    if(!old.isEqualNode(item)||item.nodeType===1&&item.querySelector('.ob-flow')||
       old.localName==='select'||old.localName==='input')patchChart(old,item);
    at=old.nextSibling;
  }
  for(const left of pool.values())for(const child of left)child.remove();
  // Changing defaultSelected alone does not reset a user's live selection.
  if(el.localName==='select'){
    const i=Array.from(el.options).findIndex(option=>option.defaultSelected);
    const index=i<0&&el.options.length?0:i;
    if(el.selectedIndex!==index)el.selectedIndex=index;
  }
  if(el.localName==='input'&&el.value!==next.value)el.value=next.value;
}

// Animate the same bounded set of at most seven seals. Positions and rays
// share normalized coordinates, so a frame never reads browser geometry.
const flights=new WeakMap();
const point=n=>[parseFloat(n.style.left),parseFloat(n.style.top)];
function seats(wrap){
  const plot=wrap?.querySelector('.we-sk[data-view="ties"] .we-sk-plot');
  if(!plot)return null;
  const nodes=Array.from(plot.querySelectorAll('.we-sk-node'));
  return {hub:nodes.find(n=>n.classList.contains('is-hub'))?.dataset.skyNode,
    points:new Map(nodes.map(n=>[n.dataset.skyNode,point(n)]))};
}
function shiftCenter(container,wrap,was){
  if(!was?.hub)return;
  const plot=wrap.querySelector('.we-sk[data-view="ties"] .we-sk-plot');
  const hub=plot?.querySelector('.is-hub')?.dataset.skyNode;
  if(!hub||hub===was.hub)return;
  const doc=container.ownerDocument,win=doc.defaultView;
  const quiet=win?.matchMedia?.('(prefers-reduced-motion: reduce)');
  if(doc.hidden||quiet?.matches||!win?.requestAnimationFrame||!container.isConnected)return;
  const nodes=new Map();
  for(const el of plot.querySelectorAll('.we-sk-node')){
    const key=el.dataset.skyNode,to=point(el),from=was.points.get(key)||to;
    const dx=to[0]-from[0],dy=to[1]-from[1];
    const bow=key===hub||key===was.hub ? 0.29 : 0.13;
    const label=(dx||dy)&&el.querySelector('.we-sk-label');
    nodes.set(key,{el,from,dx,dy,bow,label,style:el.getAttribute('style'),at:from});
  }
  // The incoming seal always passes in front. Only labels on moving
  // seals recede during the crossing, then return at their final position.
  nodes.get(hub).el.style.zIndex='4';
  const edges=[];
  for(const line of plot.querySelectorAll('.we-sk-ray')){
    const tip=nodes.get(line.dataset.to);
    if(!tip)continue;
    const bend=Number(line.dataset.bend);
    const [glow,,arrow]=line.parentNode.children;
    if(!arrow||!glow||!Number.isFinite(bend))continue;
    edges.push({line,tip,bend,glow,arrow,path:line.getAttribute('d'),mark:arrow.getAttribute('transform')});
  }
  function paint(t){
    const curve=4*t*(1-t);
    for(const n of nodes.values()){
      const {el,from,dx,dy,bow}=n;
      if(!dx&&!dy)continue;
      const x=from[0]+dx*t-dy*curve*bow,y=from[1]+dy*t+dx*curve*bow;
      n.at=[x,y];
      if(n.label)n.label.style.opacity=String(Math.max(0,1-curve*1.45));
      el.style.left=x+'%';el.style.top=y+'%';
    }
    const [u,v]=nodes.get(hub).at;
    for(const {tip,bend,line,glow,arrow} of edges){
      const [x,y]=tip.at;
      const cx=(x+u)/2+(v-y)*bend,cy=(v+y)/2+(x-u)*bend;
      const path='M'+u+' '+v+'Q'+cx+' '+cy+' '+x+' '+y;
      line.setAttribute('d',path);glow.setAttribute('d',path);
      arrow.setAttribute('transform','translate('+((x+u+2*cx)/4)+' '+((y+v+2*cy)/4)+') rotate('+(Math.atan2(y-v,x-u)*180/Math.PI)+')');
    }
  }
  let frame;
  const finish=()=>{
    win.cancelAnimationFrame(frame);
    flights.delete(container);
    for(const [id,n] of nodes){
      if(n.dx||n.dy||id===hub)n.el.setAttribute('style',n.style);
      if(n.label)n.label.style.removeProperty('opacity');
    }
    for(const e of edges){
      e.line.setAttribute('d',e.path);e.glow.setAttribute('d',e.path);e.arrow.setAttribute('transform',e.mark);
    }
  };
  const start=win.performance.now();
  function step(now){
    if(!wrap.isConnected||quiet?.matches||doc.hidden||now-start>=290){finish();return}
    const f=Math.max(0,(now-start)/290);
    paint(f*f*(3-2*f));frame=win.requestAnimationFrame(step);
  }
  flights.set(container,finish);
  paint(0);frame=win.requestAnimationFrame(step);
}

const HOSTILE_RE = /(敌|恨|怨|仇|杀|怀疑|猜忌|忌惮|防备|监视|背叛|决裂|对立|试探|暗算)/;

const REL_META = Object.freeze({
  bond:    { label: '羁绊', priority: 70 },
  hostile: { label: '敌对', priority: 72 },
  secret:  { label: '共密', priority: 64 },
  blind:   { label: '秘密差', priority: 58 },
  rumor:   { label: '传谣', priority: 55 },
  intel:   { label: '传话', priority: 50 },
  coact:   { label: '共历', priority: 44 },
  arc:     { label: '同暗线', priority: 36 },
  place:   { label: '同在', priority: 26 },
});

function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, ch => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

function shortLabel(s, max = 7) {
  const txt = String(s ?? '').trim();
  if (txt.length <= max) return txt;
  return `${txt.slice(0, max - 1)}…`;
}

const heroGlyph = nameMark;

function hashStr(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function normalizeQuery(q) {
  return String(q || '').trim().toLowerCase();
}

function matchesText(q, ...parts) {
  if (!q) return false;
  return parts.filter(Boolean).join(' ').toLowerCase().includes(q);
}

function buildStars(count = 36) {
  const stars = [];
  for (let i = 0; i < count; i++) {
    // 确定性 Halton/LCG 伪随机分布，避免重绘时星空跳动
    const s1 = ((i * 7919 + 104729) % 1000) / 1000;
    const s2 = ((i * 6271 + 32452843) % 1000) / 1000;
    const s3 = ((i * 3571 + 15485863) % 1000) / 1000;
    stars.push({
      x: Math.round((24 + s1 * (VIEW_W - 48)) * 10) / 10,
      y: Math.round((18 + s2 * (VIEW_H - 36)) * 10) / 10,
      r: s3 > 0.78 ? 1.5 : (s3 > 0.35 ? 1.0 : 0.7),
      opacity: Math.round((0.18 + s3 * 0.52) * 100) / 100,
    });
  }
  return stars;
}

const DECOR_STARS = buildStars(38);

function resolveActorVisual(actor, resolver) {
  if (!resolver || typeof resolver.resolve !== 'function') {
    const url = typeof resolver?.getAvatar === 'function' ? resolver.getAvatar(actor) : null;
    const color = typeof resolver?.getColor === 'function' ? resolver.getColor(actor) : null;
    const source = typeof resolver?.sourceOf === 'function' ? resolver.sourceOf(actor) : null;
    return { url: url || null, color: color || null, source: source || null };
  }
  return resolver.resolve(actor) || { url: null, color: null, source: null };
}

const AVATAR_SOURCE_LABEL = {
  custom: '自定义头像',
  card: '大卡内置头像',
  dom: '页面立绘/头像',
  st: '酒馆角色/Persona',
};

function renderDetailAvatarThumb(node) {
  if (!node) return '';
  if (node.avatarUrl) {
    return `<img class="we-av-thumb" src="${escHtml(node.avatarUrl)}" alt="${escHtml(node.name || node.label || '')}">`;
  }
  return `<span class="we-av-thumb we-av-fallback">${escHtml(node.glyph || heroGlyph(node.name || node.label))}</span>`;
}

function pillWidthPx(text) {
  let w = 0;
  for (const ch of String(text || '')) {
    w += ch.charCodeAt(0) > 127 ? 10.5 : 6.2;
  }
  return Math.max(44, Math.min(104, Math.round(w + 16)));
}

function curveGeometry(x1, y1, x2, y2, bend = 22, pillT = 0.56) {
  const mx0 = (x1 + x2) / 2;
  const my0 = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy) || 1;
  const nx = -dy / dist;
  const ny = dx / dist;
  const cx = Math.round((mx0 + nx * bend) * 10) / 10;
  const cy = Math.round((my0 + ny * bend) * 10) / 10;
  // 按 pillT 在二次贝塞尔曲线上定位关系胶囊锚点（偏离中心铭牌）
  const t = Math.max(0.25, Math.min(0.8, Number(pillT) || 0.56));
  const u = 1 - t;
  const mx = Math.round((u * u * x1 + 2 * u * t * cx + t * t * x2) * 10) / 10;
  const my = Math.round((u * u * y1 + 2 * u * t * cy + t * t * y2) * 10) / 10;
  return {
    d: `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`,
    cx,
    cy,
    mx,
    my,
  };
}

/** 轻量 2D 包围盒防碰撞，把彼此压字的关系胶囊沿垂直方向轻推开 */
function resolvePillCollisions(links) {
  const inner = (links || []).filter(l => l && l.ring !== 2);
  const boxH = 22;
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < inner.length; i++) {
      for (let j = i + 1; j < inner.length; j++) {
        const a = inner[i];
        const b = inner[j];
        const minDx = (a.pillW + b.pillW) / 2 + 6;
        const dx = Math.abs(a.mx - b.mx);
        const dy = a.my - b.my;
        if (dx < minDx && Math.abs(dy) < boxH) {
          const push = (boxH - Math.abs(dy)) / 2 + 2;
          const dir = dy >= 0 ? 1 : -1;
          a.my = Math.round((a.my + dir * push) * 10) / 10;
          b.my = Math.round((b.my - dir * push) * 10) / 10;
        }
      }
    }
  }
}

function actorMatchesFlag(actor, token) {
  if (!token || !actor) return false;
  const t = String(token).trim();
  if (actor.id === t || actor.name === t) return true;
  return Array.isArray(actor.aliases) && actor.aliases.some(al => String(al).trim() === t);
}

function parseTableRelations(actor) {
  if (!actor?.relation) return [];
  return String(actor.relation)
    .split(/[；;\n]+/)
    .map(x => x.trim())
    .filter(Boolean);
}

/**
 * 聚合焦点角色与单个目标角色之间在图谱中的多维关系与秘密信息差。
 */
function summarizePairRelation(state, centerActor, otherActor, helpers) {
  const { centerKnown, otherKnown, placeById, actorGrantsMap, factById, knowledge } = helpers;
  const explicitRels = [];
  const sharedFacts = [];
  const sharedSecrets = [];
  const hiddenByCenter = [];
  const hiddenFromCenter = [];
  const hearsayItems = [];
  const sharedArcs = [];

  // 1) 显式 flags 关系（delta r 或脚本预设）
  for (const fl of state.flags || []) {
    if (!fl?.a || !fl?.b || !fl?.chg) continue;
    const hitForward = actorMatchesFlag(centerActor, fl.a) && actorMatchesFlag(otherActor, fl.b);
    const hitBackward = actorMatchesFlag(centerActor, fl.b) && actorMatchesFlag(otherActor, fl.a);
    if (hitForward || hitBackward) {
      explicitRels.push(String(fl.chg).trim());
    }
  }
  // 表格/角色卡自带 relation 文本若提及对方名字
  for (const line of parseTableRelations(centerActor)) {
    if (line.includes(otherActor.name)) explicitRels.push(line);
  }
  for (const line of parseTableRelations(otherActor)) {
    if (line.includes(centerActor.name)) explicitRels.push(line);
  }

  // 2) 传话 / 传谣（sourceNpcId 定向关联）
  const seenHearsay = new Set();
  for (const g of actorGrantsMap.get(otherActor.id) || []) {
    if (g.sourceNpcId !== centerActor.id) continue;
    if (g.sourceType !== 'HEARSAY' && g.sourceType !== 'RUMOR_FALSE') continue;
    const f = factById.get(g.factId);
    if (!f) continue;
    const key = `out:${g.factId}:${g.sourceType}`;
    if (seenHearsay.has(key)) continue;
    seenHearsay.add(key);
    hearsayItems.push({
      dir: 'to_other',
      isRumor: g.sourceType === 'RUMOR_FALSE',
      text: knowledge.forGrant(g)?.content || '转述内容未确认',
    });
  }
  for (const g of actorGrantsMap.get(centerActor.id) || []) {
    if (g.sourceNpcId !== otherActor.id) continue;
    if (g.sourceType !== 'HEARSAY' && g.sourceType !== 'RUMOR_FALSE') continue;
    const f = factById.get(g.factId);
    if (!f) continue;
    const key = `in:${g.factId}:${g.sourceType}`;
    if (seenHearsay.has(key)) continue;
    seenHearsay.add(key);
    hearsayItems.push({
      dir: 'to_center',
      isRumor: g.sourceType === 'RUMOR_FALSE',
      text: knowledge.forGrant(g)?.content || '转述内容未确认',
    });
  }

  // 3) 共同经历 / 秘密共知（先集齐直接事实，再单独判定秘密差）
  const pendingSecrets = [];
  for (const f of state.facts || []) {
    const cHas = centerKnown.has(f.id);
    const oHas = otherKnown.has(f.id);
    if (cHas && oHas) {
      if (f.isSecret) sharedSecrets.push(f.content);
      else if (f.origin !== 'worldbook') sharedFacts.push(f.content);
      continue;
    }
    if (f.isSecret && (cHas !== oHas)) {
      pendingSecrets.push({ f, cHas, oHas });
    }
  }

  // 4) 共同活跃暗线
  for (const arc of state.arcs || []) {
    if (arc.status === 'abandoned') continue;
    const list = arc.actors || [];
    if (list.includes(centerActor.id) && list.includes(otherActor.id)) {
      sharedArcs.push(arc.title);
    }
  }

  // 5) 当前同处一地
  const samePlace = (centerActor.place && otherActor.place && centerActor.place === otherActor.place)
    ? (placeById.get(centerActor.place)?.name || centerActor.place)
    : '';

  // 只有对方确实涉事（entHitOther）或双方已存在其他真实交互时，才计入秘密信息差；严禁把全地图 400 个路人都算进中心秘密差！
  const hasDirectTie = explicitRels.length > 0 || hearsayItems.length > 0
    || sharedFacts.length > 0 || sharedSecrets.length > 0
    || sharedArcs.length > 0 || Boolean(samePlace);
  for (const { f, cHas, oHas } of pendingSecrets) {
    const entHitCenter = (f.entities || []).includes(centerActor.id);
    const entHitOther = (f.entities || []).includes(otherActor.id);
    if (cHas && !oHas && (entHitOther || (entHitCenter && hasDirectTie))) {
      hiddenByCenter.push(f.content);
    } else if (oHas && !cHas && (entHitCenter || (entHitOther && hasDirectTie))) {
      hiddenFromCenter.push(f.content);
    }
  }

  // 按语义优先级判定主关系类型与线上短胶囊文案
  let relType = null;
  let relLabel = '';
  let score = 0;

  const uniqueExplicit = [...new Set(explicitRels)];
  if (uniqueExplicit.length) {
    const first = uniqueExplicit[0];
    relType = HOSTILE_RE.test(first) ? 'hostile' : 'bond';
    relLabel = shortLabel(first.replace(/^关系[:：]?/, ''), 6);
    score = 90 + uniqueExplicit.length * 10;
  } else if (sharedSecrets.length) {
    relType = 'secret';
    relLabel = sharedSecrets.length > 1 ? `共密×${sharedSecrets.length}` : '共知秘密';
    score = 72 + sharedSecrets.length * 8;
  } else if (hearsayItems.some(h => h.isRumor)) {
    relType = 'rumor';
    relLabel = '传谣';
    score = 64 + hearsayItems.length * 6;
  } else if (hearsayItems.length) {
    relType = 'intel';
    relLabel = hearsayItems.length > 1 ? `传话×${hearsayItems.length}` : '暗中传话';
    score = 56 + hearsayItems.length * 5;
  } else if (sharedFacts.length) {
    relType = 'coact';
    relLabel = sharedFacts.length > 1 ? `共历×${sharedFacts.length}` : '同场共历';
    score = 48 + Math.min(20, sharedFacts.length * 4);
  } else if (hiddenByCenter.length || hiddenFromCenter.length) {
    relType = 'blind';
    const cnt = hiddenByCenter.length + hiddenFromCenter.length;
    relLabel = hiddenByCenter.length ? `瞒密×${hiddenByCenter.length}` : `藏密×${cnt}`;
    score = 42 + cnt * 4;
  } else if (sharedArcs.length) {
    relType = 'arc';
    relLabel = '同在暗线';
    score = 34 + sharedArcs.length * 5;
  } else if (samePlace) {
    relType = 'place';
    relLabel = shortLabel(`同在·${samePlace}`, 6);
    score = 22;
  }

  return {
    relType,
    relLabel,
    score,
    linked: Boolean(relType),
    details: {
      explicitRels: uniqueExplicit,
      sharedFacts,
      sharedSecrets,
      hiddenByCenter,
      hiddenFromCenter,
      hearsayItems,
      sharedArcs,
      samePlace,
    },
  };
}

/**
 * 王者荣耀风人物关系星盘数据与几何布局引擎（纯函数）。
 * @returns {{ width, height, focusActor, nodes, links, stars, stats }}
 */
export function buildHeroStarMap(state, options = {}) {
  const showUnlinked = options.showUnlinked === true;
  const maxInner = Number(options.maxInner) > 0 ? Number(options.maxInner) : 6;
  const maxOuter = Number(options.maxOuter) > 0 ? Number(options.maxOuter) : 6;
  const q = normalizeQuery(options.query);

  const rawActors = Array.isArray(state?.actors) ? state.actors : [];
  const rawPlaces = Array.isArray(state?.places) ? state.places : [];
  const rawFacts = Array.isArray(state?.facts) ? state.facts : [];
  const rawGrants = Array.isArray(state?.grants) ? state.grants : [];

  const stats = {
    totalActors: rawActors.length,
    totalFacts: rawFacts.length,
    linkedCount: 0,
    shownActors: 0,
    secretFacts: rawFacts.filter(f => f?.isSecret).length,
  };

  if (!state || !rawActors.length) {
    return { width: VIEW_W, height: VIEW_H, focusActor: null, nodes: [], links: [], stars: DECOR_STARS, stats };
  }

  const placeById = new Map(rawPlaces.map(p => [p.id, p]));
  const factById = new Map(rawFacts.map(f => [f.id, f]));
  const actorGrantsMap = new Map();
  for (const g of rawGrants) {
    if (!actorGrantsMap.has(g.actorId)) actorGrantsMap.set(g.actorId, []);
    actorGrantsMap.get(g.actorId).push(g);
  }

  const knowledge = knowledgeView(state);
  const actorKnownMap = new Map();
  const actorBlindMap = new Map();
  for (const a of rawActors) {
    const known = new Set();
    for (const [fid,v] of knowledge.forActor(a.id)) if (v.original) known.add(fid);
    actorKnownMap.set(a.id, known);
    let blind = 0;
    for (const f of rawFacts) {
      if (f?.isSecret && !known.has(f.id)) blind++;
    }
    actorBlindMap.set(a.id, blind);
  }

  // Only promote an existing, uniquely identified actor. No synthetic graph
  // node or grant, and no implicit change to the user's chosen perspective.
  const persona=normalizeQuery(options.personaName);
  const matches=persona?rawActors.filter(a=>[a.name,...(Array.isArray(a.aliases)?a.aliases:[])].some(n=>normalizeQuery(n)===persona)):[];
  const self=matches.length===1?matches[0]:null;
  // 决定焦点中心人物
  let focusActor = options.focusActorId
    ? rawActors.find(a => a.id === options.focusActorId) || null
    : null;

  if (!focusActor && q) {
    const exact=rawActors.filter(a=>[a.name,...(Array.isArray(a.aliases)?a.aliases:[])].some(n=>normalizeQuery(n)===q));
    if(exact.length===1)focusActor=exact[0];
    else if(!exact.length)focusActor = rawActors.find(a => matchesText(q, a.name, (a.aliases || []).join(' '))) || null;
  }

  if (!focusActor) {
    // 自动选择交互边/共历最多且非纯冷门世界书的角色为中心
    let best = rawActors[0];
    let bestScore = -1;
    for (const a of rawActors) {
      const kCount = actorKnownMap.get(a.id)?.size || 0;
      const gCount = actorGrantsMap.get(a.id)?.length || 0;
      const flagHits = (state.flags || []).filter(fl => actorMatchesFlag(a, fl.a) || actorMatchesFlag(a, fl.b)).length;
      const s = kCount * 5 + gCount * 3 + flagHits * 8 + (a.fromWorldbook ? 0 : 12) + (a.goal ? 4 : 0);
      if (s > bestScore) {
        bestScore = s;
        best = a;
      }
    }
    focusActor = best;
  }

  const centerKnown = actorKnownMap.get(focusActor.id) || new Set();
  const helpers = { centerKnown, otherKnown: new Set(), placeById, actorGrantsMap, factById, knowledge };

  const others = rawActors
    .filter(a => a.id !== focusActor.id)
    .map((a, idx) => {
      helpers.otherKnown = actorKnownMap.get(a.id) || new Set();
      const rel = summarizePairRelation(state, focusActor, a, helpers);
      const matched = matchesText(q, a.name, (a.aliases || []).join(' '), placeById.get(a.place)?.name, rel.relLabel);
      const rankScore = (matched ? 500 : 0) + rel.score + (actorKnownMap.get(a.id)?.size || 0) * 1.5 - idx * 0.01;
      return { actor: a, rel, matched, rankScore };
    })
    .filter(item => item.rel.linked || showUnlinked || item.matched || (rawActors.length <= 8 && !item.actor.fromWorldbook));

  others.sort((a, b) => b.rankScore - a.rankScore);

  const linkedAll = others.filter(x => x.rel.linked);
  const innerList = linkedAll.slice(0, maxInner);
  const outerCandidates = [
    ...linkedAll.slice(maxInner),
    ...others.filter(x => !x.rel.linked),
  ];
  const outerList = outerCandidates.slice(0, maxOuter);

  const avResolver = options.avatarResolver || null;
  const centerVis = resolveActorVisual(focusActor, avResolver);

  const centerNode = {
    id: `actor:${focusActor.id}`,
    rawId: focusActor.id,
    kind: 'actor',
    ring: 0,
    isCenter: true,
    name: focusActor.name,
    short: shortLabel(focusActor.name, 7),
    glyph: heroGlyph(focusActor.name),
    hueSlot: hashStr(focusActor.id || focusActor.name) % 6,
    avatarUrl: centerVis.url,
    avatarSource: centerVis.source,
    customColor: centerVis.color,
    x: CX,
    y: CY,
    r: 38,
    placeName: placeById.get(focusActor.place)?.name || '',
    goal: focusActor.goal || '',
    knownCount: centerKnown.size,
    blindSecretCount: actorBlindMap.get(focusActor.id) || 0,
    matched: matchesText(q, focusActor.name, (focusActor.aliases || []).join(' ')),
  };

  const nodes = [centerNode];
  const links = [];

  const placeOrbitNodes = (list, ring, rx, ry, rOrb, angleOffset) => {
    const n = list.length;
    if (!n) return;
    list.forEach((item, i) => {
      const a = item.actor;
      const angle = angleOffset + (i / n) * Math.PI * 2;
      const x = Math.round((CX + Math.cos(angle) * rx) * 10) / 10;
      const y = Math.round((CY + Math.sin(angle) * ry) * 10) / 10;
      const nid = `actor:${a.id}`;
      const vis = resolveActorVisual(a, avResolver);
      const node = {
        id: nid,
        rawId: a.id,
        kind: 'actor',
        ring,
        isCenter: false,
        name: a.name,
        short: shortLabel(a.name, 6),
        glyph: heroGlyph(a.name),
        hueSlot: hashStr(a.id || a.name) % 6,
        avatarUrl: vis.url,
        avatarSource: vis.source,
        customColor: vis.color,
        x,
        y,
        r: rOrb,
        angle,
        placeName: placeById.get(a.place)?.name || '',
        goal: a.goal || '',
        knownCount: actorKnownMap.get(a.id)?.size || 0,
        blindSecretCount: actorBlindMap.get(a.id) || 0,
        matched: item.matched,
        rel: item.rel,
      };
      nodes.push(node);

      if (item.rel.linked) {
        const bend = (i % 2 === 0 ? 1 : -1) * (ring === 1 ? 22 : 28);
        const geom = curveGeometry(centerNode.x, centerNode.y, x, y, bend, ring === 1 ? 0.56 : 0.62);
        links.push({
          id: `link:${focusActor.id}->${a.id}`,
          ring,
          fromNodeId: centerNode.id,
          toNodeId: nid,
          targetActorId: a.id,
          targetName: a.name,
          relType: item.rel.relType,
          relLabel: item.rel.relLabel,
          pillW: pillWidthPx(item.rel.relLabel),
          details: item.rel.details,
          ...geom,
        });
      }
    });
  };

  // 内环与外环角偏移错开，避免连线压到同一位置
  placeOrbitNodes(innerList, 1, 204, 136, 24, -Math.PI * 0.42);
  const outerOffset = innerList.length ? (-Math.PI * 0.42 + Math.PI / Math.max(4, innerList.length)) : -Math.PI * 0.42;
  placeOrbitNodes(outerList, 2, 304, 178, 18, outerOffset);
  resolvePillCollisions(links);

  // 下拉列表排序（活跃交互角色排在最前，确保中心人物绝不会掉出下拉框）
  const dropdownActors = [...rawActors]
    .sort((a, b) => {
      if (a.id === focusActor.id) return -1;
      if (a===self) return -1;
      if (b===self) return 1;
      if (b.id === focusActor.id) return 1;
      const sa = (actorKnownMap.get(a.id)?.size || 0) * 5 + (actorGrantsMap.get(a.id)?.length || 0) * 3 + (a.fromWorldbook ? 0 : 12);
      const sb = (actorKnownMap.get(b.id)?.size || 0) * 5 + (actorGrantsMap.get(b.id)?.length || 0) * 3 + (b.fromWorldbook ? 0 : 12);
      return sb - sa;
    })
    .slice(0, 80);

  stats.linkedCount = linkedAll.length;
  stats.shownActors = nodes.length;

  return {
    width: VIEW_W,
    height: VIEW_H,
    focusActor: centerNode,
    personaId:self?.id??null,
    dropdownActors,
    nodes,
    links,
    stars: DECOR_STARS,
    stats,
  };
}

/**
 * 知情星轨模式数据布局（兼容既有单测与知识溯源排错）。
 * @returns {{ width:number, height:number, nodes:Array, edges:Array, stats:Object }}
 */
export function buildGraphLayout(state, options = {}, sharedKnowledge) {
  const showPlaces = options.showPlaces !== false;
  const onlySecret = options.onlySecret === true;
  const maxPlaces = Number(options.maxPlaces) > 0 ? Number(options.maxPlaces) : 10;
  const maxActors = Number(options.maxActors) > 0 ? Number(options.maxActors) : 18;
  const maxFacts = Number(options.maxFacts) > 0 ? Number(options.maxFacts) : 20;
  const q = normalizeQuery(options.query);

  const rawActors = Array.isArray(state?.actors) ? state.actors : [];
  const rawPlaces = Array.isArray(state?.places) ? state.places : [];
  const rawFacts = Array.isArray(state?.facts) ? state.facts : [];
  const rawGrants = Array.isArray(state?.grants) ? state.grants : [];

  const totalSecret = rawFacts.filter(f => f?.isSecret).length;
  const stats = {
    totalActors: rawActors.length,
    totalPlaces: rawPlaces.length,
    totalFacts: rawFacts.length,
    secretFacts: totalSecret,
    shownActors: 0,
    shownPlaces: 0,
    shownFacts: 0,
  };

  if (!state || (!rawActors.length && !rawPlaces.length && !rawFacts.length)) {
    return { width: VIEW_W, height: VIEW_H, nodes: [], edges: [], stats };
  }

  const placeById = new Map(rawPlaces.map(p => [p.id, p]));
  const actorById = new Map(rawActors.map(a => [a.id, a]));

  const knowledge = sharedKnowledge || knowledgeView(state);
  const actorKnownMap = new Map();
  const actorBlindMap = new Map();
  for (const a of rawActors) {
    const known = new Set();
    for (const [fid,v] of knowledge.forActor(a.id)) if (v.original) known.add(fid);
    actorKnownMap.set(a.id, known);
    let blind = 0;
    for (const f of rawFacts) {
      if (f?.isSecret && !known.has(f.id)) blind++;
    }
    actorBlindMap.set(a.id, blind);
  }

  const factCandidates = rawFacts
    .map((f, idx) => {
      const pName = placeById.get(f.placeId)?.name || '';
      const matched = matchesText(q, f.content, (f.keywords || []).join(' '), pName);
      const priority = (matched ? 1000 : 0) + (f.isSecret ? 200 : 0) + (f.isFalse ? 120 : 0) + idx;
      return { fact: f, matched, priority };
    })
    .filter(x => !onlySecret || x.fact.isSecret || x.fact.isFalse);

  factCandidates.sort((a,b)=>Number(b.fact.id===options.eventId)-Number(a.fact.id===options.eventId)
    || Number(b.matched)-Number(a.matched) || b.priority-a.priority);
  const pickedFacts = factCandidates.slice(0, maxFacts);
  const pickedFactIds = new Set(pickedFacts.map(x => x.fact.id));

  const boostActorIds = new Set();
  for (const g of rawGrants) {
    if (pickedFactIds.has(g.factId)) boostActorIds.add(g.actorId);
  }

  const actorCandidates = rawActors.map((a, idx) => {
    const pName = placeById.get(a.place)?.name || '';
    const matched = matchesText(q, a.name, (a.aliases || []).join(' '), pName, a.goal);
    const knownCount = actorKnownMap.get(a.id)?.size || 0;
    const score = (matched ? 1000 : 0)
      + (boostActorIds.has(a.id) ? 180 : 0)
      + knownCount * 8
      + (a.goal ? 4 : 0)
      - idx * 0.01;
    return { actor: a, matched, knownCount, score };
  });
  actorCandidates.sort((a, b) => b.score - a.score);
  const pickedActors = actorCandidates.slice(0, maxActors);
  const pickedActorIds = new Set(pickedActors.map(x => x.actor.id));

  let pickedPlaces = [];
  if (showPlaces && rawPlaces.length) {
    const placeUseCount = new Map();
    for (const x of pickedActors) {
      if (x.actor.place) placeUseCount.set(x.actor.place, (placeUseCount.get(x.actor.place) || 0) + 3);
    }
    for (const x of pickedFacts) {
      if (x.fact.placeId) placeUseCount.set(x.fact.placeId, (placeUseCount.get(x.fact.placeId) || 0) + 2);
    }
    const placeCandidates = rawPlaces.map((p, idx) => {
      const matched = matchesText(q, p.name, p.region, p.faction, p.scale);
      const score = (matched ? 1000 : 0) + (placeUseCount.get(p.id) || 0) * 10 - idx * 0.01;
      return { place: p, matched, score };
    });
    placeCandidates.sort((a, b) => b.score - a.score);
    pickedPlaces = placeCandidates.slice(0, maxPlaces);
  }
  const pickedPlaceIds = new Set(pickedPlaces.map(x => x.place.id));

  const nodes = [];
  const nodePos = new Map();

  const pCount = pickedPlaces.length;
  pickedPlaces.forEach((item, i) => {
    const p = item.place;
    const angle = pCount === 1 ? 0 : (-Math.PI / 2) + (i / pCount) * Math.PI * 2;
    const rx = pCount === 1 ? 0 : 94;
    const ry = pCount === 1 ? 0 : 70;
    const x = Math.round((CX + Math.cos(angle) * rx) * 10) / 10;
    const y = Math.round((CY + Math.sin(angle) * ry) * 10) / 10;
    const nid = `place:${p.id}`;
    const actorsHere = rawActors.filter(a => a.place === p.id).map(a => a.name);
    const factHereCount = rawFacts.filter(f => f.placeId === p.id).length;
    const node = {
      id: nid,
      rawId: p.id,
      kind: 'place',
      label: p.name,
      short: shortLabel(p.name, 6),
      x,
      y,
      angle,
      matched: item.matched,
      region: p.region || '',
      faction: p.faction || '',
      scale: p.scale || '',
      actorsHere,
      factHereCount,
    };
    nodes.push(node);
    nodePos.set(nid, node);
  });

  const actorSorted = [...pickedActors].sort((a, b) => {
    const pa = a.actor.place ? nodePos.get(`place:${a.actor.place}`) : null;
    const pb = b.actor.place ? nodePos.get(`place:${b.actor.place}`) : null;
    const angA = pa ? pa.angle : 99;
    const angB = pb ? pb.angle : 99;
    if (angA !== angB) return angA - angB;
    return a.actor.name.localeCompare(b.actor.name, 'zh');
  });
  const avResolver = options.avatarResolver || null;
  const aCount = actorSorted.length;
  actorSorted.forEach((item, i) => {
    const a = item.actor;
    const angle = (aCount === 1 && !pCount)
      ? 0
      : (-Math.PI / 2) + (i / Math.max(1, aCount)) * Math.PI * 2;
    const rx = (aCount === 1 && !pCount) ? 0 : (pCount ? 196 : 148);
    const ry = (aCount === 1 && !pCount) ? 0 : (pCount ? 128 : 104);
    const x = Math.round((CX + Math.cos(angle) * rx) * 10) / 10;
    const y = Math.round((CY + Math.sin(angle) * ry) * 10) / 10;
    const nid = `actor:${a.id}`;
    const placeName = placeById.get(a.place)?.name || '';
    const vis = resolveActorVisual(a, avResolver);
    const node = {
      id: nid,
      rawId: a.id,
      kind: 'actor',
      label: a.name,
      short: shortLabel(a.name, 6),
      glyph: heroGlyph(a.name),
      avatarUrl: vis.url,
      avatarSource: vis.source,
      customColor: vis.color,
      x,
      y,
      angle,
      matched: item.matched,
      placeId: a.place || null,
      placeName,
      goal: a.goal || '',
      aliases: a.aliases || [],
      knownCount: item.knownCount,
      blindSecretCount: actorBlindMap.get(a.id) || 0,
    };
    nodes.push(node);
    nodePos.set(nid, node);
  });

  const grantEdgeMap = new Map();
  const grantPriority = { ACTOR: 4, WITNESS: 3, HEARSAY: 2, INFERRED: 2, RUMOR_FALSE: 1 };
  for (const g of rawGrants) {
    if (!pickedActorIds.has(g.actorId) || !pickedFactIds.has(g.factId)) continue;
    const key = `${g.actorId}=>${g.factId}`;
    const prev = grantEdgeMap.get(key);
    const curRank = grantPriority[g.sourceType] || 1;
    const prevRank = prev ? (grantPriority[prev.sourceType] || 1) : 0;
    if (!prev || curRank > prevRank) grantEdgeMap.set(key, g);
  }

  const factWithAngle = pickedFacts.map((item, idx) => {
    const f = item.fact;
    const anchorAngles = [];
    for (const aItem of actorSorted) {
      if (grantEdgeMap.has(`${aItem.actor.id}=>${f.id}`)) {
        const an = nodePos.get(`actor:${aItem.actor.id}`);
        if (an) anchorAngles.push(an.angle);
      }
    }
    if (!anchorAngles.length && f.placeId && pickedPlaceIds.has(f.placeId)) {
      const pn = nodePos.get(`place:${f.placeId}`);
      if (pn) anchorAngles.push(pn.angle);
    }
    let avgAngle = idx;
    if (anchorAngles.length) {
      const sx = anchorAngles.reduce((acc, ang) => acc + Math.cos(ang), 0);
      const sy = anchorAngles.reduce((acc, ang) => acc + Math.sin(ang), 0);
      avgAngle = Math.atan2(sy, sx);
    }
    return { ...item, avgAngle };
  });
  factWithAngle.sort((a, b) => a.avgAngle - b.avgAngle);

  const fCount = factWithAngle.length;
  factWithAngle.forEach((item, i) => {
    const f = item.fact;
    const angle = (-Math.PI / 2) + (i / Math.max(1, fCount)) * Math.PI * 2;
    const rx = 304;
    const ry = 182;
    const x = Math.round((CX + Math.cos(angle) * rx) * 10) / 10;
    const y = Math.round((CY + Math.sin(angle) * ry) * 10) / 10;
    const nid = `fact:${f.id}`;
    const knowers = (rawGrants || [])
      .filter(g => g.factId === f.id)
      .map(g => actorById.get(g.actorId)?.name || g.actorId)
      .filter((v, idx2, arr) => v && arr.indexOf(v) === idx2);

    const kwHead = (f.keywords && f.keywords[0]) ? f.keywords[0] : f.content;
    const node = {
      id: nid,
      rawId: f.id,
      kind: 'fact',
      label: f.content,
      short: shortLabel(kwHead, 6),
      x,
      y,
      angle,
      matched: item.matched,
      isSecret: Boolean(f.isSecret),
      isFalse: Boolean(f.isFalse),
      isSim: f.origin === 'sim',
      floor: Number.isFinite(f.floor) ? f.floor : null,
      placeName: placeById.get(f.placeId)?.name || '',
      knowers,
    };
    nodes.push(node);
    nodePos.set(nid, node);
  });

  const edges = [];
  if (showPlaces) {
    for (const x of actorSorted) {
      if (x.actor.place && pickedPlaceIds.has(x.actor.place)) {
        edges.push({ from: `actor:${x.actor.id}`, to: `place:${x.actor.place}`, kind: 'loc', sourceType: 'LOC' });
      }
    }
    for (const x of factWithAngle) {
      if (x.fact.placeId && pickedPlaceIds.has(x.fact.placeId)) {
        edges.push({ from: `fact:${x.fact.id}`, to: `place:${x.fact.placeId}`, kind: 'at', sourceType: 'AT' });
      }
    }
  }
  for (const g of grantEdgeMap.values()) {
    edges.push({
      from: `actor:${g.actorId}`,
      to: `fact:${g.factId}`,
      kind: 'grant',
      sourceType: g.sourceType || 'ACTOR',
    });
  }

  stats.shownActors = actorSorted.length;
  stats.shownPlaces = pickedPlaces.length;
  stats.shownFacts = factWithAngle.length;

  return { width: VIEW_W, height: VIEW_H, nodes, edges, stats };
}

function renderStarDefs(extraClips = '') {
  return `
    <defs>
      <radialGradient id="we-sg-nebula" cx="50%" cy="50%" r="55%">
        <stop offset="0%" stop-color="var(--we-accent)" stop-opacity="0.22"></stop>
        <stop offset="55%" stop-color="var(--we-gold, var(--we-accent))" stop-opacity="0.06"></stop>
        <stop offset="100%" stop-color="transparent" stop-opacity="0"></stop>
      </radialGradient>
      <radialGradient id="we-sg-hue-0" cx="35%" cy="30%" r="72%">
        <stop offset="0%" stop-color="#8b5246"></stop><stop offset="100%" stop-color="#2e1916"></stop>
      </radialGradient>
      <radialGradient id="we-sg-hue-1" cx="35%" cy="30%" r="72%">
        <stop offset="0%" stop-color="#8b6f38"></stop><stop offset="100%" stop-color="#2c2212"></stop>
      </radialGradient>
      <radialGradient id="we-sg-hue-2" cx="35%" cy="30%" r="72%">
        <stop offset="0%" stop-color="#3c6d7a"></stop><stop offset="100%" stop-color="#14272f"></stop>
      </radialGradient>
      <radialGradient id="we-sg-hue-3" cx="35%" cy="30%" r="72%">
        <stop offset="0%" stop-color="#5e4c85"></stop><stop offset="100%" stop-color="#211936"></stop>
      </radialGradient>
      <radialGradient id="we-sg-hue-4" cx="35%" cy="30%" r="72%">
        <stop offset="0%" stop-color="#3f7358"></stop><stop offset="100%" stop-color="#152b20"></stop>
      </radialGradient>
      <radialGradient id="we-sg-hue-5" cx="35%" cy="30%" r="72%">
        <stop offset="0%" stop-color="#4e638c"></stop><stop offset="100%" stop-color="#182238"></stop>
      </radialGradient>
      ${extraClips}
    </defs>
  `;
}

function renderDialTicks() {
  const parts = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const x1 = Math.round((CX + Math.cos(a) * 192) * 10) / 10;
    const y1 = Math.round((CY + Math.sin(a) * 126) * 10) / 10;
    const x2 = Math.round((CX + Math.cos(a) * 201) * 10) / 10;
    const y2 = Math.round((CY + Math.sin(a) * 133) * 10) / 10;
    parts.push(`<line class="we-star-tick" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"></line>`);
  }
  return parts.join('');
}

function formatHeroDetailHtml(map, selectedNode, selectedLink) {
  const center = map.focusActor;
  if (!center) return '<div class="we-canvas-hint">当前图谱暂无角色数据。</div>';

  // 若选中了外围角色（或关系胶囊），展示王者荣耀风格「双人关系档案卡」
  if (selectedNode && !selectedNode.isCenter) {
    const link = selectedLink || map.links.find(l => l.toNodeId === selectedNode.id);
    const d = link?.details || selectedNode.rel?.details || {};
    const relTag = link
      ? `<span class="we-chip we-rel-tag-${escHtml(link.relType)}">${escHtml(link.relLabel)}</span>`
      : '<span class="we-chip">尚无直接交集</span>';

    const sections = [];
    if (d.explicitRels?.length) {
      sections.push(`<div class="we-det-sec"><span class="we-kv-k">关系羁绊：</span>${d.explicitRels.slice(0, 4).map(t => `<span class="we-chip we-chip-accent">${escHtml(t)}</span>`).join('')}</div>`);
    }
    if (d.sharedSecrets?.length) {
      sections.push(`<div class="we-det-sec"><span class="we-kv-k">共知秘密：</span><span>${escHtml(d.sharedSecrets[0])}</span>${d.sharedSecrets.length > 1 ? ` <span class="we-chip">共 ${d.sharedSecrets.length} 条</span>` : ''}</div>`);
    }
    if (d.hiddenByCenter?.length) {
      sections.push(`<div class="we-det-sec"><span class="we-kv-k">${escHtml(center.name)} 隐瞒于 TA：</span><span>${escHtml(d.hiddenByCenter[0])}</span></div>`);
    }
    if (d.hiddenFromCenter?.length) {
      sections.push(`<div class="we-det-sec"><span class="we-kv-k">TA 隐瞒于 ${escHtml(center.name)}：</span><span class="we-chip we-chip-secret">🔒 未知秘密 ${d.hiddenFromCenter.length} 条</span></div>`);
    }
    if (d.hearsayItems?.length) {
      const h = d.hearsayItems[0];
      const dirTxt = h.dir === 'to_other' ? `${center.name} → ${selectedNode.name}` : `${selectedNode.name} → ${center.name}`;
      sections.push(`<div class="we-det-sec"><span class="we-kv-k">${h.isRumor ? '传谣' : '传话'}（${escHtml(dirTxt)}）：</span><span>${escHtml(h.text)}</span></div>`);
    }
    if (d.sharedFacts?.length) {
      sections.push(`<div class="we-det-sec"><span class="we-kv-k">同场共历（${d.sharedFacts.length}）：</span><span>${escHtml(d.sharedFacts[d.sharedFacts.length - 1])}</span></div>`);
    }
    if (d.sharedArcs?.length) {
      sections.push(`<div class="we-det-sec"><span class="we-kv-k">共同暗线：</span>${d.sharedArcs.map(t => `<span class="we-chip">${escHtml(t)}</span>`).join('')}</div>`);
    }
    if (!sections.length) {
      sections.push(`<div class="we-canvas-hint">${d.samePlace ? `两人当前同在「${escHtml(d.samePlace)}」，尚未触发深层交集事件。` : '这两位角色目前尚未产生交集事件。'}</div>`);
    }

    const srcTag = selectedNode.avatarSource && AVATAR_SOURCE_LABEL[selectedNode.avatarSource]
      ? `<span class="we-chip">${AVATAR_SOURCE_LABEL[selectedNode.avatarSource]}</span>`
      : '';

    return `
      <div class="we-canvas-det-row">
        <div class="we-canvas-det-main">
          ${renderDetailAvatarThumb(selectedNode)}
          <strong>${escHtml(center.name)}</strong>
          <span class="we-kv-k">⇄</span>
          <strong>${escHtml(selectedNode.name)}</strong>
          ${relTag}
          ${selectedNode.placeName ? `<span class="we-chip">${escHtml(selectedNode.placeName)}</span>` : ''}
          ${srcTag}
        </div>
        <div class="we-canvas-det-acts">
          <button type="button" class="menu_button menu_button_small we-btn-primary" data-focus-actor="${escHtml(selectedNode.rawId)}">设为星图中心 ✦</button>
          <button type="button" class="menu_button menu_button_small" data-edit-avatar="${escHtml(selectedNode.rawId)}">📷 换头像</button>
          <button type="button" class="we-jump-btn we-canvas-inspect" data-inspect-actor="${escHtml(selectedNode.rawId)}">查视角 →</button>
          <button type="button" class="menu_button menu_button_small we-btn-danger" data-delete-actor="${escHtml(selectedNode.rawId)}">删除角色</button>
        </div>
      </div>
      <div class="we-det-list">${sections.join('')}</div>
    `;
  }

  // 默认或点中中心人物时：显示焦点人物总览卡
  const blindChip = center.blindSecretCount > 0
    ? `<span class="we-chip we-chip-secret">秘密盲区 ${center.blindSecretCount} 条</span>`
    : '<span class="we-chip we-chip-ok">暂无秘密盲区</span>';
  const centerSrcTag = center.avatarSource && AVATAR_SOURCE_LABEL[center.avatarSource]
    ? `<span class="we-chip">${AVATAR_SOURCE_LABEL[center.avatarSource]}</span>`
    : '';
  return `
    <div class="we-canvas-det-row">
      <div class="we-canvas-det-main">
        ${renderDetailAvatarThumb(center)}
        <span class="we-chip we-chip-accent">✦ 中心焦点</span>
        <strong>${escHtml(center.name)}</strong>
        ${center.placeName ? `<span class="we-chip">${escHtml(center.placeName)}</span>` : ''}
        <span class="we-chip we-chip-ok">已知 ${center.knownCount} 条</span>
        ${blindChip}
        ${centerSrcTag}
      </div>
      <div class="we-canvas-det-acts">
        <button type="button" class="menu_button menu_button_small" data-edit-avatar="${escHtml(center.rawId)}">📷 换头像</button>
        <button type="button" class="we-jump-btn we-canvas-inspect" data-inspect-actor="${escHtml(center.rawId)}">查视角 →</button>
        <button type="button" class="menu_button menu_button_small we-btn-danger" data-delete-actor="${escHtml(center.rawId)}">删除角色</button>
      </div>
    </div>
    <div class="we-canvas-hint">${center.goal ? `当前目标：${escHtml(center.goal)} ｜ ` : ''}点击外围任意角色星徽或连线标签查看双人关系详情；双击可将其设为新中心。</div>
  `;
}

function formatEpistemicDetailHtml(node, stats) {
  if (!node) {
    const blindNote = stats.secretFacts
      ? `（当前共 ${stats.secretFacts} 条秘密事实；点击角色可即时查看其知情范围与秘密盲区）`
      : '（点击任意角色、地点或事实节点，可高亮关联连线并查看详情）';
    return `<div class="we-canvas-hint">${escHtml(blindNote)}</div>`;
  }

  if (node.kind === 'actor') {
    const placeTag = node.placeName
      ? `<span class="we-chip we-chip-accent">${escHtml(node.placeName)}</span>`
      : '<span class="we-chip">位置未知</span>';
    const blindTag = node.blindSecretCount > 0
      ? `<span class="we-chip we-chip-secret">秘密盲区 ${node.blindSecretCount} 条</span>`
      : '<span class="we-chip we-chip-ok">暂无秘密盲区</span>';
    return `
      <div class="we-canvas-det-row">
        <div class="we-canvas-det-main">
          ${renderDetailAvatarThumb(node)}
          <strong>${escHtml(node.label)}</strong>
          ${placeTag}
          <span class="we-chip we-chip-ok">已知 ${node.knownCount} 条</span>
          ${blindTag}
        </div>
        <div class="we-canvas-det-acts">
          <button type="button" class="menu_button menu_button_small" data-focus-actor="${escHtml(node.rawId)}">切入关系星图 ✦</button>
          <button type="button" class="menu_button menu_button_small" data-edit-avatar="${escHtml(node.rawId)}">📷 换头像</button>
          <button type="button" class="we-jump-btn we-canvas-inspect" data-inspect-actor="${escHtml(node.rawId)}">查视角 →</button>
          <button type="button" class="menu_button menu_button_small we-btn-danger" data-delete-actor="${escHtml(node.rawId)}">删除角色</button>
        </div>
      </div>
      ${node.goal ? `<div class="we-note">当前目标：${escHtml(node.goal)}</div>` : ''}
    `;
  }

  if (node.kind === 'place') {
    const here = node.actorsHere.length
      ? node.actorsHere.slice(0, 8).map(n => `<span class="we-chip we-chip-ok">${escHtml(n)}</span>`).join('')
      : '<span class="we-chip">暂无角色在此</span>';
    return `
      <div class="we-canvas-det-row">
        <div class="we-canvas-det-main">
          <strong>${escHtml(node.label)}</strong>
          ${node.region ? `<span class="we-chip">${escHtml(node.region)}</span>` : ''}
          ${node.faction ? `<span class="we-chip we-chip-accent">${escHtml(node.faction)}</span>` : ''}
          <span class="we-chip">本地事实 ${node.factHereCount}</span>
        </div>
      </div>
      <div class="we-item-meta" style="margin-top:4px"><span class="we-kv-k">在场：</span>${here}</div>
    `;
  }

  const chips = [
    Number.isFinite(node.floor) ? `<span class="we-chip">#${node.floor}</span>` : '<span class="we-chip">全局</span>',
    node.isSecret ? '<span class="we-chip we-chip-secret">🔒 秘密</span>' : '',
    node.isSim ? '<span class="we-chip we-chip-accent">后台推演</span>' : '',
    node.isFalse ? '<span class="we-chip we-chip-warn">谣言</span>' : '',
    node.placeName ? `<span class="we-chip">${escHtml(node.placeName)}</span>` : '',
  ].filter(Boolean).join('');
  const knowers = node.knowers.length
    ? node.knowers.slice(0, 8).map(n => `<span class="we-chip we-chip-ok">${escHtml(n)}</span>`).join('')
    : '<span class="we-chip we-chip-secret">无人获知</span>';
  return `
    <div class="we-item-meta" style="margin-bottom:4px">${chips}</div>
    <div class="we-item-body">${escHtml(node.label)}</div>
    <div class="we-item-meta" style="margin-top:4px"><span class="we-kv-k">知情人：</span>${knowers}</div>
  `;
}

/**
 * 在容器内渲染交互式 SVG 星图（支持「人物关系」星盘与「知情星轨」双模式）。
 * 严禁调用 getBBox() 等依赖真实浏览器排版的 API，确保测试沙盒也可稳定渲染。
 */
export function renderGraphCanvas(containerEl, state, options = {}) {
  if (!containerEl) return null;

  const rawActors = Array.isArray(state?.actors) ? state.actors : [];
  let vs = viewStates.get(containerEl);
  if (vs && Object.hasOwn(options,'owner') && vs.owner !== options.owner) vs = null;
  const mounted=vs && (vs.owner || containerEl.__weCanvasRenderArgs?.state===state)
    && containerEl.firstElementChild?.classList?.contains('we-canvas-wrap') ? containerEl.firstElementChild : null;
  const template=mounted&&containerEl.ownerDocument?.createElement?.('template');
  const current=template?.content?.querySelector&&mounted;
  const was=seats(current);
  flights.get(containerEl)?.();
  if (!vs) {
    const defaultMode = options.mode
      || (options.onlySecret === true ? 'epistemic' : options.focusActorId ? 'relations' :
        state?.facts?.length?'chronicle':rawActors.length===0&&state?.places?.length?'epistemic':'relations');
    vs = {
      owner: options.owner, leaf: 0, wide: false, event: null,
      mode: defaultMode,
      focusActorId: options.focusActorId || null,
      showUnlinked: options.showUnlinked === true,
      showPlaces: options.showPlaces !== false,
      onlySecret: options.onlySecret === true,
      selectedId: options.selectedId || null,
      zoom: 1,
      panX: 0,
      panY: 0,
    };
    viewStates.set(containerEl, vs);
  } else {
    if (options.mode) vs.mode = options.mode;
    if (options.focusActorId !== undefined) vs.focusActorId = options.focusActorId;
    if (typeof options.showUnlinked === 'boolean') vs.showUnlinked = options.showUnlinked;
    if (typeof options.showPlaces === 'boolean') vs.showPlaces = options.showPlaces;
    if (typeof options.onlySecret === 'boolean') vs.onlySecret = options.onlySecret;
    if (options.selectedId !== undefined) vs.selectedId = options.selectedId;
  }
  if(options.fromJournal){vs.leaf=0;vs.wide=false;vs.onlySecret=false;}
  const queryKey=normalizeQuery(options.query);
  if(vs.queryKey!==queryKey) {
    if(vs.obs)vs.obs={floor:vs.obs.floor,...(vs.obs.ledger?{ledger:{...vs.obs.ledger,page:0}}:{})};
    vs.queryKey=queryKey;vs.leaf=0;vs.event=null;vs.selectedId=options.selectedId||null;
  }
  const evidence=vs.mode==='epistemic'?knowledgeView(state):null;
  const computeViewBox = () => {
    const w = Math.round((VIEW_W / vs.zoom) * 10) / 10;
    const h = Math.round((VIEW_H / vs.zoom) * 10) / 10;
    const x = Math.round(((VIEW_W - w) / 2 + vs.panX) * 10) / 10;
    const y = Math.round(((VIEW_H - h) / 2 + vs.panY) * 10) / 10;
    return `${x} ${y} ${w} ${h}`;
  };

  let stageHtml = '';
  let countText = '';
  let legendHtml = '';
  let detailHtml = '';
  let barFiltersHtml = '';
  let layoutResult = null;

  let journal=null;
  if(vs.mode==='chronicle'){
    const actors=new Map(rawActors.map(a=>[a.id,a]));
    if(vs.reader&&options.readBook){
      journal=renderBook(vs,options.readBook,id=>resolveActorVisual(actors.get(id),options.avatarResolver).url,options.query);
      journal.filters='<button type="button" data-rd="leave">返回原星图筛选</button>';
    }else journal=observatory(state,vs,options.query||'',knowledgeView,id=>resolveActorVisual(actors.get(id),options.avatarResolver).url,
      !!current?.querySelector('.ob-night .ob-horizon'),options.readMemoryTimes,options.readBook?options.personaName??'':undefined);
    if(!vs.reader&&options.readBook&&!vs.obs?.ledger)
      journal.html='<button type="button" class="we-start-book" data-rd="enter"><b>✦　群星会记住你的故事</b><span>'+(vs.obs?.focus?'从这件事读起':vs.obs?.actor?'翻开人物列传':'世界纪事 · 人物列传')+'　›</span></button>'+journal.html;
    layoutResult={nodes:[],edges:[],stats:{shownFacts:journal.count}};
    barFiltersHtml=journal.filters;
    countText=journal.count+(vs.reader?' 篇故事':vs.obs?.ledger?' 条记录':' 件记录');
  } else if (vs.mode === 'relations') {
    const query=normalizeQuery(options.query);
    const searchChanged=query&&query!==vs.lastQuery;
    vs.lastQuery=query;
    const map = buildHeroStarMap(state, {
      personaName: options.personaName,
      focusActorId: searchChanged && options.focusActorId===undefined ? null : vs.focusActorId,
      query: options.query || '',
      showUnlinked: vs.showUnlinked,
      avatarResolver: options.avatarResolver || null,
    });
    layoutResult = map;
    if (map.focusActor) vs.focusActorId = map.focusActor.rawId;

    if (vs.selectedId && !map.nodes.some(n => n.id === vs.selectedId)) {
      vs.selectedId = null;
    }

    const selIsOrb = Boolean(vs.selectedId && map.focusActor && vs.selectedId !== map.focusActor.id);
    const selLink = selIsOrb ? map.links.find(l => l.toNodeId === vs.selectedId) : null;
    const selNode = vs.selectedId ? map.nodes.find(n => n.id === vs.selectedId) : null;

    const focusPool = Array.isArray(map.dropdownActors) && map.dropdownActors.length
      ? map.dropdownActors
      : rawActors.slice(0, 80);
    const focusOptions = focusPool
      .map(a => `<option value="${escHtml(a.id)}" ${a.id === map.focusActor?.rawId ? 'selected' : ''}>${a.id===map.personaId?'自己':'中心'}：${escHtml(a.name)}</option>`)
      .join('');

    barFiltersHtml = `
      <select class="text_pole we-canvas-focus-sel" aria-label="选择星图中心角色">
        ${focusOptions || '<option value="">（无角色）</option>'}
      </select>
      <button type="button" class="menu_button menu_button_small we-canvas-toggle ${vs.showUnlinked ? 'we-active' : ''}" data-act="toggle-unlinked" title="显示暂未与中心角色产生交集的角色">含无交集</button>
    `;
    const shownLinked = map.links.length;
    countText = map.focusActor
      ? (map.stats.linkedCount > shownLinked
        ? `以「${map.focusActor.short}」为中心 · 显示前 ${shownLinked} / ${map.stats.linkedCount} 条关联（共 ${map.stats.totalActors} 人）`
        : `以「${map.focusActor.short}」为中心 · ${map.stats.linkedCount} 条关联 / 共 ${map.stats.totalActors} 人`)
      : '暂无角色';

    if (!map.nodes.length) {
      stageHtml = `<div class="we-canvas-empty"><div class="we-empty">${state ? '当前筛选下没有可展示的角色。' : '当前还没有图谱数据，可开启自动建图、导入世界书或载入测试场景。'}</div></div>`;
    } else {
      const starsSvg = map.stars
        .map(s => `<circle class="we-star-dust" cx="${s.x}" cy="${s.y}" r="${s.r}" opacity="${s.opacity}"></circle>`)
        .join('');

      const linkSvg = map.links.map(l => {
        const isHi = selIsOrb && l.toNodeId === vs.selectedId;
        const isDim = selIsOrb && l.toNodeId !== vs.selectedId;
        const arcCls = [
          'we-star-link',
          l.ring === 2 ? 'we-star-link-outer' : '',
          `we-rel-${l.relType}`,
          isHi ? 'we-g-hi' : '',
          isDim ? 'we-g-dim' : '',
        ].filter(Boolean).join(' ');
        const pillX = Math.round((l.mx - l.pillW / 2) * 10) / 10;
        const pillY = Math.round((l.my - 10) * 10) / 10;
        return `
          <g class="${arcCls}" data-link-to="${escHtml(l.toNodeId)}">
            <path class="we-star-arc-glow" d="${l.d}"></path>
            <path class="we-star-arc" d="${l.d}"></path>
            <circle class="we-star-anchor" cx="${l.mx}" cy="${l.my}" r="2"></circle>
            <g class="we-rel-pill" data-link-to="${escHtml(l.toNodeId)}">
              <rect x="${pillX}" y="${pillY}" width="${l.pillW}" height="20" rx="10"></rect>
              <text x="${l.mx}" y="${l.my + 3.5}" text-anchor="middle">${escHtml(l.relLabel)}</text>
            </g>
          </g>
        `;
      }).join('');

      const clips = [];
      const renderDiscVisual = (n, idx, isBig) => {
        const clipId = `we-clip-rel-${idx}`;
        const ringStyle = n.customColor ? ` style="stroke:${escHtml(n.customColor)}"` : '';
        if (n.avatarUrl) {
          const imgR = Math.max(8, n.r - 1.5);
          clips.push(`<clipPath id="${clipId}"><circle cx="${n.x}" cy="${n.y}" r="${imgR}"></circle></clipPath>`);
          return `
            <circle class="we-hero-disc" cx="${n.x}" cy="${n.y}" r="${n.r}" fill="url(#we-sg-hue-${n.hueSlot})"></circle>
            <image class="we-hero-img" href="${escHtml(n.avatarUrl)}" x="${n.x - imgR}" y="${n.y - imgR}" width="${imgR * 2}" height="${imgR * 2}" clip-path="url(#${clipId})" preserveAspectRatio="xMidYMid slice"></image>
            <text class="we-hero-glyph ${isBig ? 'we-hero-glyph-lg' : ''} we-hero-glyph-fallback" style="display:none;font-size:${n.glyph.length>2?9:isBig?24:14}px" x="${n.x}" y="${n.y + (isBig ? 6 : 4.5)}" text-anchor="middle">${escHtml(n.glyph)}</text>
            <circle class="we-hero-ring-top" cx="${n.x}" cy="${n.y}" r="${n.r}"${ringStyle}></circle>
          `;
        }
        return `
          <circle class="we-hero-disc" cx="${n.x}" cy="${n.y}" r="${n.r}" fill="url(#we-sg-hue-${n.hueSlot})"${ringStyle}></circle>
          <text class="we-hero-glyph ${isBig ? 'we-hero-glyph-lg' : ''}" x="${n.x}" y="${n.y + (isBig ? 6 : 4.5)}" style="font-size:${n.glyph.length>2?(isBig?16:9):isBig?24:14}px" text-anchor="middle">${escHtml(n.glyph)}</text>
        `;
      };

      const nodeSvg = map.nodes.map((n, idx) => {
        const isSel = vs.selectedId === n.id || (!vs.selectedId && n.isCenter && options.selectedId === n.id);
        const isDim = selIsOrb && !n.isCenter && n.id !== vs.selectedId;
        if (n.isCenter) {
          const cCls = ['we-g-node', 'we-hero-center', isSel ? 'we-g-selected' : '', n.matched ? 'we-g-matched' : ''].filter(Boolean).join(' ');
          const tagW = Math.max(58, Math.min(110, pillWidthPx(n.short) + 8));
          const haloStyle = n.customColor ? ` style="stroke:${escHtml(n.customColor)}"` : '';
          return `
            <g class="${cCls}" data-nid="${escHtml(n.id)}" data-actor-id="${escHtml(n.rawId)}" data-kind="actor">
              <circle class="we-hero-aura" cx="${n.x}" cy="${n.y}" r="${n.r + 14}"></circle>
              <circle class="we-hero-halo" cx="${n.x}" cy="${n.y}" r="${n.r + 6}"${haloStyle}></circle>
              ${renderDiscVisual(n, idx, true)}
              <rect class="we-hero-plate" x="${n.x - tagW / 2}" y="${n.y + n.r - 4}" width="${tagW}" height="20" rx="10"></rect>
              <text class="we-hero-name" x="${n.x}" y="${n.y + n.r + 10}" text-anchor="middle">${escHtml(n.short)}</text>
            </g>
          `;
        }

        const oCls = [
          'we-g-node',
          'we-hero-orb',
          `we-hero-ring-${n.ring}`,
          n.rel?.relType ? `we-rel-${n.rel.relType}` : 'we-rel-none',
          isSel ? 'we-g-selected' : '',
          n.matched ? 'we-g-matched' : '',
          isDim ? 'we-g-dim' : '',
        ].filter(Boolean).join(' ');
        const tagW = Math.max(46, Math.min(92, pillWidthPx(n.short)));
        const blindBadge = n.blindSecretCount > 0
          ? `<circle class="we-hero-blind-dot" cx="${n.x + n.r * 0.72}" cy="${n.y - n.r * 0.72}" r="4.2"></circle>`
          : '';
        const haloStyle = n.customColor ? ` style="stroke:${escHtml(n.customColor)}"` : '';
        return `
          <g class="${oCls}" data-nid="${escHtml(n.id)}" data-actor-id="${escHtml(n.rawId)}" data-kind="actor">
            <circle class="we-hero-halo" cx="${n.x}" cy="${n.y}" r="${n.r + 4.5}"${haloStyle}></circle>
            ${renderDiscVisual(n, idx, false)}
            ${blindBadge}
            <rect class="we-hero-plate" x="${n.x - tagW / 2}" y="${n.y + n.r - 3}" width="${tagW}" height="17" rx="8.5"></rect>
            <text class="we-hero-name" x="${n.x}" y="${n.y + n.r + 9}" text-anchor="middle">${escHtml(n.short)}</text>
          </g>
        `;
      }).join('');

      stageHtml = `
        <svg class="we-canvas-svg we-canvas-hero-svg" viewBox="${computeViewBox()}" role="img" aria-label="人物关系星盘">
          ${renderStarDefs(clips.join(''))}
          <g class="we-star-bg">
            <circle cx="${CX}" cy="${CY}" r="220" fill="url(#we-sg-nebula)"></circle>
            ${starsSvg}
            <ellipse class="we-star-orbit" cx="${CX}" cy="${CY}" rx="204" ry="136"></ellipse>
            <ellipse class="we-star-orbit we-star-orbit-outer" cx="${CX}" cy="${CY}" rx="304" ry="178"></ellipse>
            ${renderDialTicks()}
          </g>
          <g class="we-star-links">${linkSvg}</g>
          <g class="we-g-nodes">${nodeSvg}</g>
        </svg>
      `;
    }

    legendHtml = `
      <span class="we-leg-item"><i class="we-leg-line we-leg-bond"></i>羁绊/关系</span>
      <span class="we-leg-item"><i class="we-leg-line we-leg-hostile"></i>敌对/猜忌</span>
      <span class="we-leg-item"><i class="we-leg-line we-leg-secret"></i>共知秘密</span>
      <span class="we-leg-item"><i class="we-leg-line we-leg-blind"></i>秘密隐瞒</span>
      <span class="we-leg-item"><i class="we-leg-line we-leg-coact"></i>同场共历</span>
      <span class="we-leg-item"><i class="we-leg-line we-leg-intel"></i>传话/传谣</span>
    `;
    detailHtml = formatHeroDetailHtml(map, selNode, selLink);
  } else {
    // 「知情星轨」模式：地点 + 角色 + 事实三环排查
    const layout = buildGraphLayout(state, {
      eventId:vs.event,
      query: options.query || '',
      showPlaces: vs.showPlaces,
      onlySecret: vs.onlySecret,
      avatarResolver: options.avatarResolver || null,
    }, evidence);
    layoutResult = layout;

    if (vs.selectedId && !layout.nodes.some(n => n.id === vs.selectedId)) {
      vs.selectedId = null;
    }

    const neighborSet = new Set();
    if (vs.selectedId) {
      neighborSet.add(vs.selectedId);
      for (const e of layout.edges) {
        if (e.from === vs.selectedId) neighborSet.add(e.to);
        else if (e.to === vs.selectedId) neighborSet.add(e.from);
      }
    }

    const nodeById = new Map(layout.nodes.map(n => [n.id, n]));
    const hasSel = Boolean(vs.selectedId && nodeById.has(vs.selectedId));
    const selectedNode = hasSel ? nodeById.get(vs.selectedId) : null;

    barFiltersHtml = `
      <button type="button" class="menu_button menu_button_small we-canvas-toggle ${vs.showPlaces ? 'we-active' : ''}" data-act="toggle-places">地点</button>
      <button type="button" class="menu_button menu_button_small we-canvas-toggle ${vs.onlySecret ? 'we-active' : ''}" data-act="toggle-secret">仅秘密</button>
    `;
    countText = `角色 ${layout.stats.shownActors}/${layout.stats.totalActors} · 地点 ${layout.stats.shownPlaces}/${layout.stats.totalPlaces} · 事实 ${layout.stats.shownFacts}/${layout.stats.totalFacts}`;

    if (!layout.nodes.length) {
      stageHtml = `<div class="we-canvas-empty"><div class="we-empty">${state ? '当前筛选条件下没有可展示的节点（可取消“仅秘密”或清空搜索框）。' : '当前还没有图谱数据。'}</div></div>`;
    } else {
      const edgeSvg = layout.edges.map(e => {
        const a = nodeById.get(e.from);
        const b = nodeById.get(e.to);
        if (!a || !b) return '';
        const touched = hasSel && (e.from === vs.selectedId || e.to === vs.selectedId);
        const cls = [
          'we-g-edge',
          `we-g-edge-${e.kind}`,
          `we-g-src-${String(e.sourceType || 'ACTOR').toLowerCase()}`,
          hasSel ? (touched ? 'we-g-hi' : 'we-g-dim') : '',
        ].filter(Boolean).join(' ');
        return `<line class="${cls}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" data-from="${escHtml(e.from)}" data-to="${escHtml(e.to)}"></line>`;
      }).join('');

      const epClips = [];
      const nodeSvg = layout.nodes.map((n, idx) => {
        const isSel = hasSel && n.id === vs.selectedId;
        const isNeighbor = hasSel && neighborSet.has(n.id);
        const cls = [
          'we-g-node',
          `we-g-${n.kind}`,
          n.isSecret ? 'we-g-secret' : '',
          n.isFalse ? 'we-g-false' : '',
          n.isSim ? 'we-g-sim' : '',
          n.matched ? 'we-g-matched' : '',
          isSel ? 'we-g-selected' : '',
          (hasSel && !isNeighbor) ? 'we-g-dim' : '',
        ].filter(Boolean).join(' ');

        let shape = '';
        if (n.kind === 'place') {
          const r = 11;
          shape = `<polygon class="we-g-shape" points="${n.x},${n.y - r} ${n.x + r},${n.y} ${n.x},${n.y + r} ${n.x - r},${n.y}"></polygon>`;
        } else if (n.kind === 'actor') {
          const halo = n.blindSecretCount > 0
            ? `<circle class="we-g-blind-ring" cx="${n.x}" cy="${n.y}" r="18"></circle>`
            : '';
          if (n.avatarUrl) {
            const clipId = `we-clip-ep-${idx}`;
            const imgR = 12;
            epClips.push(`<clipPath id="${clipId}"><circle cx="${n.x}" cy="${n.y}" r="${imgR}"></circle></clipPath>`);
            shape = `${halo}<circle class="we-g-shape" cx="${n.x}" cy="${n.y}" r="13"></circle><image class="we-hero-img" href="${escHtml(n.avatarUrl)}" x="${n.x - imgR}" y="${n.y - imgR}" width="${imgR * 2}" height="${imgR * 2}" clip-path="url(#${clipId})" preserveAspectRatio="xMidYMid slice"></image><text class="we-hero-glyph we-hero-glyph-fallback" style="display:none;font-size:${n.glyph.length>2?5:9}px" x="${n.x}" y="${n.y+3}" text-anchor="middle">${escHtml(n.glyph)}</text><circle class="we-hero-ring-top" cx="${n.x}" cy="${n.y}" r="13"></circle>`;
          } else {
            shape = `${halo}<circle class="we-g-shape" cx="${n.x}" cy="${n.y}" r="13"></circle><text class="we-hero-glyph" style="font-size:${n.glyph.length>2?5:9}px" x="${n.x}" y="${n.y+3}" text-anchor="middle">${escHtml(n.glyph)}</text>`;
          }
        } else {
          const r = n.isSecret ? 9.5 : 8;
          shape = `<circle class="we-g-shape" cx="${n.x}" cy="${n.y}" r="${r}"></circle>`;
        }
        const labelY = n.kind === 'actor' ? n.y + 24 : (n.kind === 'place' ? n.y + 21 : n.y + 18);
        return `<g class="${cls}" data-nid="${escHtml(n.id)}" data-kind="${escHtml(n.kind)}">${shape}<text class="we-g-label" x="${n.x}" y="${labelY}" text-anchor="middle">${escHtml(n.short)}</text></g>`;
      }).join('');

      stageHtml = `
        <svg class="we-canvas-svg" viewBox="${computeViewBox()}" role="img" aria-label="知情星轨图谱">
          ${renderStarDefs(epClips.join(''))}
          <g class="we-g-orbits">
            ${vs.showPlaces && layout.stats.shownPlaces ? `<ellipse class="we-g-orbit" cx="${CX}" cy="${CY}" rx="94" ry="70"></ellipse>` : ''}
            <ellipse class="we-g-orbit" cx="${CX}" cy="${CY}" rx="${vs.showPlaces && layout.stats.shownPlaces ? 196 : 148}" ry="${vs.showPlaces && layout.stats.shownPlaces ? 128 : 104}"></ellipse>
            <ellipse class="we-g-orbit we-g-orbit-outer" cx="${CX}" cy="${CY}" rx="304" ry="182"></ellipse>
          </g>
          <g class="we-g-edges">${edgeSvg}</g>
          <g class="we-g-nodes">${nodeSvg}</g>
        </svg>
      `;
    }

    legendHtml = `
      <span class="we-leg-item"><i class="we-leg-dot we-leg-actor"></i>角色（外红环=有盲区）</span>
      <span class="we-leg-item"><i class="we-leg-dot we-leg-place"></i>地点</span>
      <span class="we-leg-item"><i class="we-leg-dot we-leg-fact"></i>事实</span>
      <span class="we-leg-item"><i class="we-leg-dot we-leg-secret"></i>秘密</span>
      <span class="we-leg-item"><i class="we-leg-line"></i>实线亲历 / 虚线听传</span>
    `;
    detailHtml = formatEpistemicDetailHtml(selectedNode, layout.stats);
  }

  const sky=journal?journal.html:vs.wide?'':closeView(layoutResult,state,vs,evidence,
    !!current?.querySelector('.we-sk-plot .we-sk-dial'));
  const hasFocus=vs.mode==='relations'?!!layoutResult.focusActor:layoutResult.nodes.some(n=>n.kind==='fact');
  const zoomTools=!journal&&(vs.wide||!sky);
  const inChart=containerEl.ownerDocument?.activeElement;
  const refocus=inChart&&containerEl.contains?.(inChart)?inChart:null;
  const markup = `
    <div class="we-canvas-wrap ${sky?'we-sk-active':'we-sk-overview'}">
      <div class="we-canvas-bar">
        <div class="we-canvas-modes">
          <button type="button" class="menu_button menu_button_small we-canvas-toggle ${journal?'we-active':''}" data-act="mode-chronicle">群星纪事</button>
          <button type="button" class="menu_button menu_button_small we-canvas-toggle ${vs.mode === 'relations' ? 'we-active' : ''}" data-act="mode-relations">✦ 人物关系</button>
          <button type="button" class="menu_button menu_button_small we-canvas-toggle ${vs.mode === 'epistemic' ? 'we-active' : ''}" data-act="mode-epistemic">知情星轨</button>
          <details class="we-sk-filters" ${vs.filtersOpen?'open':''}><summary aria-label="筛选与搜索">筛选</summary><div>${barFiltersHtml}</div></details>
        </div>
        <div class="we-canvas-right">
          <span class="we-canvas-count">${escHtml(countText)}</span>
          ${hasFocus&&vs.wide?'<button type="button" data-sky="full">返回近景</button>':''}
          <div class="we-canvas-zoom" ${zoomTools?'':'hidden'}>
            <button type="button" class="menu_button menu_button_small" data-act="zoom-out" title="缩小">−</button>
            <button type="button" class="menu_button menu_button_small" data-act="zoom-reset" title="重置视图">${Math.round(vs.zoom * 100)}%</button>
            <button type="button" class="menu_button menu_button_small" data-act="zoom-in" title="放大">+</button>
          </div>
        </div>
      </div>
      ${sky||`<div class="we-canvas-stage we-mode-${escHtml(vs.mode)}">${stageHtml}</div>
      <div class="we-canvas-legend">${legendHtml}</div>`}
      ${journal?'':sky?`<details class="we-sk-extra"><summary>查看完整档案与操作</summary><div class="we-canvas-detail">${detailHtml}</div></details>`:`<div class="we-canvas-detail">${detailHtml}</div>`}
    </div>
  `;
  if(current){
    template.innerHTML=markup;
    patchChart(current,template.content.firstElementChild);
    shiftCenter(containerEl,current,was);
  }else containerEl.innerHTML=markup;
  if(journal?.links)paintBook(containerEl,journal.links);
  if(journal?.calendar){
    mountCalendar(containerEl.querySelector?.('[data-cal-host]'),journal.calendar,message=>{
      renderGraphCanvas(containerEl,state,{...options,fromJournal:false,mode:vs.mode});
      const note=containerEl.querySelector?.('[data-cal-note]');
      if(note)note.textContent=message+' '+note.textContent;
    });
  }
  if(current&&refocus&&!refocus.isConnected){
    const id=refocus.dataset;
    const target=Array.from(containerEl.querySelectorAll('button,select')).find(b=>
      ['act','sky','skyNode','skyEvent','ob','obPerson','obFact','obList'].some(k=>id?.[k]!==undefined&&id[k]===b.dataset?.[k]));
    const promoted=id?.focusActor&&current.querySelector('.we-sk-node.is-hub');
    (target||promoted)?.focus?.({preventScroll:true});
  }
  if (!containerEl.__weCanvasBound) {
    containerEl.__weCanvasBound = true;
    let panDragging = false;
    let panMoved = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let originPanX = 0;
    let originPanY = 0;

    const rerender = (closeFilters=false) => {
      const ctx = containerEl.__weCanvasRenderArgs;
      const cur = viewStates.get(containerEl);
      if (!ctx || !cur) return;
      cur.filtersOpen=!closeFilters&&!!containerEl.querySelector?.('.we-sk-filters')?.open;
      renderGraphCanvas(containerEl, ctx.state, {
        ...ctx.options,
        fromJournal:false,
        mode: cur.mode,
        focusActorId: cur.focusActorId,
        showUnlinked: cur.showUnlinked,
        showPlaces: cur.showPlaces,
        onlySecret: cur.onlySecret,
        selectedId: cur.selectedId,
      });
    };

    containerEl.addEventListener('pointerdown', e => {
      const stage = e.target?.closest?.('.we-canvas-stage');
      if (!stage || e.target?.closest?.('.we-g-node') || e.target?.closest?.('.we-rel-pill')) return;
      panDragging = true;
      panMoved = false;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      const cur = viewStates.get(containerEl);
      originPanX = cur?.panX || 0;
      originPanY = cur?.panY || 0;
    });

    containerEl.addEventListener('pointermove', e => {
      if (!panDragging) return;
      const cur = viewStates.get(containerEl);
      if (!cur) return;
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;
      if (Math.hypot(dx, dy) > 4) panMoved = true;
      if (panMoved) {
        cur.panX = Math.max(-240, Math.min(240, originPanX - dx / cur.zoom));
        cur.panY = Math.max(-180, Math.min(180, originPanY - dy / cur.zoom));
        const svg = containerEl.querySelector('.we-canvas-svg');
        if (svg) svg.setAttribute('viewBox', computeViewBoxForState(cur));
      }
    });

    const endPan = () => { panDragging = false; };
    containerEl.addEventListener('pointerup', endPan);
    containerEl.addEventListener('pointercancel', endPan);

    containerEl.addEventListener('toggle', e => {
      const cur=viewStates.get(containerEl);
      if(cur && e.target?.classList?.contains('we-sk-filters'))cur.filtersOpen=e.target.open;
    },true);
    containerEl.addEventListener('change', e => {
      const observer=e.target?.closest?.('[data-ob-list],[data-ob-time]');
      if(observer){
        const cur=viewStates.get(containerEl);
        if(cur?.mode==='chronicle'){
          observeCommand(cur,observer);rerender(observer.dataset.obList==='story');
          if(observer.dataset.obTime!==undefined)containerEl.querySelector?.('[data-ob-time]')?.focus?.({preventScroll:true});
        }
        return;
      }
      if(e.target?.closest?.('[data-sky-event]')){
        const cur=viewStates.get(containerEl);
        cur.event=e.target.value;cur.leaf=0;cur.selectedId=null;
        rerender();return;
      }
      const sel = e.target?.closest?.('.we-canvas-focus-sel');
      if (!sel) return;
      const cur = viewStates.get(containerEl);
      if (!cur) return;
      if(cur.focusActorId===sel.value&&!cur.selectedId&&!cur.leaf)return;
      cur.leaf=0;cur.focusActorId = sel.value || null;
      cur.selectedId = null;
      rerender();
    });

    containerEl.addEventListener('dblclick', e => {
      const orb = e.target?.closest?.('.we-hero-orb');
      if (!orb) return;
      const cur = viewStates.get(containerEl);
      const aid = orb.dataset?.actorId;
      if (!cur || !aid) return;
      cur.focusActorId = aid;
      cur.selectedId = null;
      rerender();
    });

    // 头像图片加载失败时隐藏图元并显示兜底首字印记
    containerEl.addEventListener('error', e => {
      const target = e.target;
      if(target?.parentNode&&target.matches?.('.we-sk-disc img,.ob-initial img,.we-hero-img')){
        brokenAvatar.set(target.parentNode,childKey(target));
      }
      if(target?.matches?.('.we-sk-disc img,.ob-initial img')){target.remove();return;}
      if (target?.classList?.contains('we-hero-img')) {
        try { target.style.display = 'none'; } catch { /* ignore */ }
        const fb = target.parentNode?.querySelector?.('.we-hero-glyph-fallback');
        if (fb) try { fb.style.display = ''; } catch { /* ignore */ }
      }
    }, true);

    containerEl.addEventListener('click', e => {
      const ctx = containerEl.__weCanvasRenderArgs;
      const cur = viewStates.get(containerEl);
      if (!ctx || !cur) return;
      const rd=e.target?.closest?.('[data-rd]');
      if(rd&&cur.mode==='chronicle'){
        bookCommand(cur,rd,ctx.options.readBook);
        rerender(true);return;
      }
      const observer=e.target?.closest?.('[data-ob],[data-ob-person],[data-ob-fact],[data-ob-related]');
      if(observer&&cur.mode==='chronicle'){
        observeCommand(cur,observer);rerender();return;
      }
      const waypoint=e.target?.closest?.('[data-orbit-go]');
      if(waypoint){
        const id=waypoint.dataset.orbitGo;
        if(!id)return;
        cur.selectedId=id;
        rerender();
        const target=Array.from(containerEl.querySelectorAll('.we-sk-node')).find(n=>n.dataset.skyNode===id);
        if(target){
          target.focus?.({preventScroll:true});
          // The mobile host may transform the surrounding page. Scroll only
          // the panel, never the conversation or the outer document.
          const body=containerEl.closest?.('.we-body');
          if(body?.getBoundingClientRect&&target.getBoundingClientRect){
            const bounds=body.getBoundingClientRect(),node=target.getBoundingClientRect();
            if(node.top<bounds.top)body.scrollTop+=node.top-bounds.top;
            else if(node.bottom>bounds.bottom)body.scrollTop+=node.bottom-bounds.bottom;
          }
          playChart(containerEl,id);
        }
        return;
      }
      const control=e.target?.closest?.('[data-sky],[data-sky-node]');
      if(control){
        const {sky,skyNode}=control.dataset;
        if(sky==='play'){flights.get(containerEl)?.();playChart(containerEl);return}
        if(sky==='full'){cur.wide=!cur.wide;}
        else if(sky==='prev'||sky==='next'){
          const pages=Number(control.parentNode?.dataset?.pages)||1;
          cur.leaf=(cur.leaf+pages+(sky==='next'?1:-1))%pages;
          cur.selectedId=null;
        }else if(skyNode){cur.selectedId=skyNode;}
        rerender();
        if(skyNode)playChart(containerEl,skyNode);
        return;
      }
      const editAvatarBtn = e.target?.closest?.('[data-edit-avatar]');
      if (editAvatarBtn) {
        const aid = editAvatarBtn.dataset?.editAvatar;
        if (aid && typeof ctx.options?.onEditAvatar === 'function') {
          ctx.options.onEditAvatar(aid);
        }
        return;
      }

      const deleteActorBtn = e.target?.closest?.('[data-delete-actor]');
      if (deleteActorBtn) {
        const aid = deleteActorBtn.dataset?.deleteActor;
        if (aid && typeof ctx.options?.onDeleteActor === 'function') {
          ctx.options.onDeleteActor(aid);
        }
        return;
      }

      const inspectBtn = e.target?.closest?.('[data-inspect-actor]');
      if (inspectBtn) {
        const aid = inspectBtn.dataset?.inspectActor;
        if (aid && typeof ctx.options?.onInspectActor === 'function') {
          ctx.options.onInspectActor(aid);
        }
        return;
      }

      const focusBtn = e.target?.closest?.('[data-focus-actor]');
      if (focusBtn) {
        const aid = focusBtn.dataset?.focusActor;
        if (aid) {
          cur.mode = 'relations';
          cur.focusActorId = aid;
          cur.leaf = 0;
          cur.selectedId = null;
          rerender();
        }
        return;
      }

      const actBtn = e.target?.closest?.('[data-act]');
      if (actBtn) {
        const act = actBtn.dataset?.act;
        if (act?.startsWith('mode-') || act?.startsWith('toggle-')) cur.leaf = 0;
        if (act === 'mode-chronicle') { delete cur.reader;cur.mode='chronicle';cur.wide=false;cur.selectedId=null;if(cur.obs)cur.obs.ledger=cur.obs.steps=null; }
        else if (act === 'mode-relations') { cur.mode = 'relations'; cur.selectedId = null; }
        else if (act === 'mode-epistemic') { cur.mode = 'epistemic'; cur.selectedId = null; }
        else if (act === 'toggle-unlinked') cur.showUnlinked = !cur.showUnlinked;
        else if (act === 'toggle-places') cur.showPlaces = !cur.showPlaces;
        else if (act === 'toggle-secret') cur.onlySecret = !cur.onlySecret;
        else if (act === 'zoom-in') cur.zoom = Math.min(2.2, Math.round((cur.zoom + 0.2) * 10) / 10);
        else if (act === 'zoom-out') cur.zoom = Math.max(0.7, Math.round((cur.zoom - 0.2) * 10) / 10);
        else if (act === 'zoom-reset') { cur.zoom = 1; cur.panX = 0; cur.panY = 0; }
        rerender();
        return;
      }

      const pillEl = e.target?.closest?.('[data-link-to]');
      if (pillEl) {
        const targetId = pillEl.dataset?.linkTo || null;
        if (targetId) {
          cur.selectedId = (cur.selectedId === targetId) ? null : targetId;
          rerender();
        }
        return;
      }

      const nodeEl = e.target?.closest?.('.we-g-node');
      if (nodeEl) {
        const nid = nodeEl.dataset?.nid || null;
        cur.selectedId = (cur.selectedId === nid) ? null : nid;
        rerender();
        return;
      }

      if (e.target?.closest?.('.we-canvas-stage') && !panMoved && cur.selectedId) {
        cur.selectedId = null;
        rerender();
      }
      panMoved = false;
    });
  }

  containerEl.__weCanvasRenderArgs = { state, options };
  return layoutResult;
}

function computeViewBoxForState(vs) {
  const w = Math.round((VIEW_W / vs.zoom) * 10) / 10;
  const h = Math.round((VIEW_H / vs.zoom) * 10) / 10;
  const x = Math.round(((VIEW_W - w) / 2 + vs.panX) * 10) / 10;
  const y = Math.round(((VIEW_H - h) / 2 + vs.panY) * 10) / 10;
  return `${x} ${y} ${w} ${h}`;
}
