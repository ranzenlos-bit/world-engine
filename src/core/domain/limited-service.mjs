// Bounded service supplementation and dynamic precision checks.
// Only evaluates verified pre-action rules and actor-known observations.
// Never evaluates templates, invents facilities/funds/outcomes, or writes state.
import {validateGroups} from './causes.mjs';
import {proof} from './journey.mjs';
import {activeFacts} from './intersections.mjs';
import {claims,compact,plain} from './effect-claims.mjs';
import {parse as parseLocalRule} from './local-reference.mjs';

const dayOk=n=>Number.isSafeInteger(n)&&n>=0;
const specRe=/如果|假如|假设|可能|也许|或许|似乎|听说|传闻|据说|预计|估计|大概|将来|以后|明年|尚未确定|待定|梦见|谣言|误以为|猜测|[?？]/u;
const NON_FACT_RE=/如果|假如|假设|可能|也许|或许|似乎|听说|传闻|据说|预计|估计|大概|将来|以后|明年|明天|明日|次日|后天|下周|下月|稍后|择日|改日|打算|计划|准备|即将|将要|尚未确定|待定|梦见|谣言|误以为|猜测|若|一旦|届时|等到|未曾|并未|没有|没能|未能|尚未|并非|不是|无法|不能|拒绝|拒收|取消|撤销|作废|失败|落空|未完成|未支付|未付款|未回复|未答复|未批准|未签发|未治好|未修好|无人回应|没回音|[?？]/u;

const moneyUnit=u=>u==='块钱'?'元':u;
const APPROXIMATE=/大约|大致|约莫|估价|估算|左右|上下|约(?:为)?\d|起价|[至到约~～—-]\d+枚?(?:金|银|铜|元|块|硬)/u;
const MONEY_GLOBAL=/([0-9]+(?:\.[0-9]{1,2})?)(?:枚)?(金币|银币|铜币|银两|元|块钱|硬币)/gu;
const RANGE_RE=/(\d+(?:\.\d{1,2})?)\s*(?:至|到|~|～|-|—)\s*(\d+(?:\.\d{1,2})?)\s*(?:枚)?(金币|银币|铜币|银两|元|块钱|硬币|分钟|小时|天|日)/u;

const FACILITY_WORD=/(?:大医院|医院|医馆|诊所|药铺|药店|特效药铺|外科|手术|特效药|神药|灵药|解药|秘方|造船厂|船厂|铁匠铺|工坊|渡口|渡船|码头|航线|客栈|旅店|驿站|通行证|许可证|大修|远航|夜航|新设备|备用引擎|神医|名医)/u;
const CAP_LIMIT_SIGNAL=/只能|仅能|只提供|仅提供|只做|仅做|只受理|仅受理|只收治|仅收治|只办理|仅办理|只修|仅修|无法|不能|不可|不提供|不支持|不做|不接收|不具备|不办理|不收治|不承接|仅限|限于/u;
const ABSENCE_SIGNAL=/没有|并无|不存在|缺少|停业|关门|停航|关闭|封航|歇业|未开设|不开放/u;
const STANDARD_ANY=/(?:标准报价|标准价格|收费标准|统一报价)/u;
const RANGE_DESC_RE=/(?:费用|价格|报价|工期|耗时|时长).{0,8}(?:大约|大致|约|区间|范围)/u;

const SELF_HELP_RE=/(?:自己|亲手|动手|独自).{0,6}(?:修好|修复|修补)/u;
const MAJOR_ASSET_RE=/铁船|铁壳船|发动机|帆布|大船|渔船|货船|船体|船舱|舵机|锅炉|马车|车轴|诊治|手术|重症|轻伤|通行证|许可证|船票|车票|路引|批文|收据|发票|凭据/u;
const CHORE_WORDS=/日常|琐事|家务|杂务|杂事|行李|房间|屋子|桌面|厨房|衣物|衣服|账本|工具/u;
const FORMAL_TARGET_RE=/手续|通行证|许可证|许可|证件|审批|登记|委托|托运|契约|执照|路引|批文|报关|入城|证明|预约|报修|就医/u;
const FEE_TOPIC_RE=/([\p{L}]{1,8}(?:费|票|金|款))/gu;

const NEGATED_PREFIX_RE=/^(?:今天|仍然|暂时|目前|还)?(?:尚未|没有|未能|没能|没|未|不曾|还没|无人|没人|暂无)/u;
const INTENT_PREFIX_RE=/^(?:想|希望|打算|准备|尝试|计划|准备去|打算去)/u;
const HARD_ACTION_RE=/已经|已|付了|支付|付清|结清|缴纳|交了|花了|花费|花掉|买了|买下|购买|购得|买到|治好|治愈|痊愈|康复|修好|修复|大修|拿到|签发|获批|办妥|办好|答应|同意|回复|答复|报价|开价|开出|批准/u;

const REPLY_CLAIM=/(?:对方|店主|掌柜|大夫|医生|医馆|诊所|药师|工匠|船匠|船厂|船夫|渡口|门卫|官员|衙门|窗口)(?:已|已经|当场|立刻|随后|立即)?(?:答应|同意|承诺|保证|回复|答复|告知|报价|开价|开出|批准|准许|允许)|(?:收到|得到|拿到|接到)了?(?:对方的?)?(?:明确)?(?:回复|答复|报价|承诺|保证|治疗方案|批准|许可|通行证|回信)/u;
const FACILITY_CLAIM=/(?:找到|发现|前往|走进|去了|来到|城里|镇上|村里)(?:了)?(?:一家|一座|一所|那家|大型|新建)?(?:大医院|医院|特效药铺|神医|名医|造船厂|官府驿站)|(?:买到|找到|拿到|取得|求得)了?(?:特效药|神药|灵药|解药|秘方|新设备|备用引擎)|(?:开设|新建|建有|藏有)(?:了)?(?:大医院|医院|医馆|诊所|药铺|船厂|渡口)/u;
const CITYWIDE_CLAIM=/(?:全城|全镇|全村|全省|所有|各家|一律|统一)(?:的)?(?:诊所|医馆|医院|药铺|船厂|工坊|渡口|客栈|旅店|商店|摊位)?.{0,10}(?:收费|报价|价格|定价|标准|费用|收费标准|统一价|同价)/u;
const PAYMENT_CLAIM=/(?:支付|付了|缴纳|交了|付清|结清|结账|花费|花掉|花了|掏出|买下|购买|购得|买到|付费|付款)(?:了)?.{0,14}(?:金币|银币|铜币|银两|元|块钱|硬币|诊费|药费|医疗费|治疗费|检查费|手术费|费用|修理费|修船费|船票|车票|通行费|手续费|定金|押金|定钱)/u;

const CARE_TARGET_RE=/轻伤|重症|重病|大病|急病|外伤|内伤|伤口|风寒|感冒|发烧|骨折|手术|肺炎|感染|病/u;
const REPAIR_TARGET_RE=/铁壳船|铁船|木船|渔船|货船|船体|船舱|帆布|木桨|发动机|锅炉|马车|车轮|车轴|机器|设备|水泵|屋顶|门锁|器械/u;
const OBTAIN_TARGET_RE=/跨城通行证|夜航通行证|通行证|许可证|收据|凭据|发票|船票|车票|路引|批文|证件|药材|草药|处方|特效药|神药|灵药|解药/u;

const STANDALONE_ATTEMPT=/^(?:清点|核对|整理|盘点|检查|打扫|打听|询问|咨询|打探|查询|了解|提交|查看|准备|记录|记下|写下|列好|盘算)(?:了)?[^，,。；;！!\n]{1,24}$/u;

const WAIVER_RE=/免费|免单|义诊|减免|免除费用|豁免|赊账|记账|垫付|代付|全额资助/u;
const FULL_WAIVER_RE=/全免|全部费用|所有费用|免除全部|全额免单/u;
const UNABLE_RE=/无力负担|负担不起|没钱|没有钱|身无分文|钱不够|资金不足|支付不起|无法支付/u;
const BALANCE_RE=/(?:只有|仅有|积蓄|现金|身上带了?|手头有|余额|存款|盘缠).{0,10}?([0-9]+(?:\.[0-9]{1,2})?)(?:枚)?(金币|银币|铜币|银两|元|块钱|硬币)/u;

const REPLY_PROOF_RE=/答应|同意|承诺|保证|回复|答复|告知|报价|开价|开出|批准|准许|允许|备好/u;
const PAYMENT_PROOF_RE=/已支付|已付|已收|已结算|付款|结清|收款|收讫|垫付|代付/u;
const CARE_PROOF_RE=/治好|治愈|痊愈|康复|医好|完成[\p{L}\d]{0,10}(?:治疗|手术|诊治|救治)|已治疗|已处理|已包扎|治疗成功|手术成功/u;
const REPAIR_PROOF_RE=/修好|修复|修补|完成[\p{L}\d]{0,10}(?:修理|维修|大修|修缮|修船|改造|检修)|大修完成|维修完成|已修/u;
const OBTAIN_PROOF_RE=/开具|开出|签发|发放|获批|交给|交付|交予|已办理|已发|可领取|买到|已购|已买|购得|配到|配好|备好|拿到|递给|给出/u;
const SERVICE_PROOF_RE=/办妥|办好|已完成|已办理|已审批|已签发|已核准|已登记|已办/u;
const REPORT_VERB_RE=/通知|告知|转告/u;

export function isServiceRuleText(text){
  if(typeof text!=='string'||!text.trim()||text.length>200)return false;
  if(STANDARD_ANY.test(text)||RANGE_RE.test(text)||CAP_LIMIT_SIGNAL.test(text))return true;
  if(ABSENCE_SIGNAL.test(text)&&FACILITY_WORD.test(text))return true;
  return RANGE_DESC_RE.test(text);
}

export function parsePriceRange(text,placeName){
  if(typeof text!=='string'||!text.trim()||specRe.test(text))return null;
  if(placeName&&!text.includes(placeName))return null;
  const m=RANGE_RE.exec(text);
  if(!m)return null;
  const min=Number(m[1]),max=Number(m[2]);
  if(!Number.isFinite(min)||!Number.isFinite(max)||min<0||max<min)return null;
  const isDuration=/分钟|小时|天|日/.test(m[3]);
  const unit=isDuration?m[3]:moneyUnit(m[3]);
  return {min,max,unit,aspect:isDuration?'duration':'quote'};
}

function splitTokens(frag,keepLead=false){
  const out=[];
  for(const raw of frag.split(/[、，,\/／或及与和]+/u)){
    const stripped=compact(raw).replace(/^(?:进行|办理|做|开展|提供|接收|承接|处理|使用|销售|出售|购买|买)/u,'').replace(/(?:等|之类|服务|业务|项目|费用|的)$/u,'');
    const core=stripped.replace(/^(?:大修|修补|修理|维修|诊治|治疗|医治|救治|修|治|补)/u,'');
    if(keepLead){
      const lead=/^(大修|修补|修理|维修|手术|重症|通行证|夜航)/u.exec(stripped);
      if(lead)out.push(lead[1]);
      if(stripped.length>=2&&stripped.length<=16&&!/^(?:任何|一切|其他|上述|以上|相关)$/u.test(stripped))out.push(stripped);
    }
    if(core.length>=2&&core.length<=14&&!/^(?:任何|一切|其他|上述|以上|相关)$/u.test(core))out.push(core);
  }
  return out;
}

export function parseCapabilities(text,placeName){
  const denied=[],only=[],absent=[];
  if(typeof text!=='string'||!text.trim())return {denied,only,absent};
  for(const raw of text.split(/[。！？；\n]/u)){
    const clause=raw.trim();
    if(!clause||specRe.test(clause))continue;
    if(placeName&&!clause.includes(placeName))continue;
    for(const m of clause.matchAll(/(?:无法|不能|不可|不提供|不支持|不做|不接收|不具备|无力|禁止|不得|不办理|不开设|不收治|不承接)([^，,。；;\n]{2,24})/gu)){
      denied.push(...splitTokens(m[1],true));
    }
    for(const m of clause.matchAll(/(?:只能|仅能|只提供|仅提供|只做|仅做|只受理|仅受理|只收治|仅收治|只办理|仅办理|只修|仅修|只售|仅售|限于|仅限)([^，,。；;\n]{2,24})/gu)){
      only.push(...splitTokens(m[1],false));
    }
    if(ABSENCE_SIGNAL.test(clause)&&FACILITY_WORD.test(clause)){
      for(const m of clause.matchAll(new RegExp(FACILITY_WORD.source,'gu'))){
        absent.push(m[0]);
      }
    }
  }
  return {denied:[...new Set(denied)],only:[...new Set(only)],absent:[...new Set(absent)]};
}

function parseAmounts(text){
  const out=[];
  for(const m of String(text||'').matchAll(MONEY_GLOBAL)){
    const amount=Number(m[1]);
    if(Number.isFinite(amount)&&amount>=0)out.push({amount,unit:moneyUnit(m[2])});
  }
  return out;
}

function extractFeeTopics(text){
  const out=[];
  const norm=compact(text);
  for(const m of norm.matchAll(FEE_TOPIC_RE)){
    const raw=m[1];
    // Strip leading verbs, pronouns, reporting verbs, or money units to keep the service item name.
    const cleaned=raw
      .replace(/^(?:对方|店主|掌柜|大夫|医生|医馆|诊所|药师|工匠|船匠|船厂|船夫|渡口|门卫|官员|衙门|窗口|支付|付了|缴纳|交了|付清|结清|结账|花费|花掉|花了|掏出|买下|购买|购得|买到|收取|免除|免去|免收|退还|扣除|包括|报价|开价|开出|答复|回复|告知|答应|同意|已为|为|向|对|给|的|了|枚|金币|银币|铜币|银两|元|块钱|硬币|并|和|与|及|已|在)+/u,'')
      .replace(/^.*?(?:报价|开价|开出|收取|支付|付了|缴纳|交了|免除|免去|免收|告知|答复|回复)/u,'');
    if(cleaned.length>=2&&cleaned.length<=8&&!/^(?:费用|价格|报价|资金|现金|定金|押金|金钱|银币|金币|铜币|金额)$/.test(cleaned)){
      out.push(cleaned);
    }
  }
  return [...new Set(out)];
}

function firstFeeTopic(text){
  const topics=extractFeeTopics(text);
  return topics[0]||'';
}

function isSelfHelpChore(clause){
  return SELF_HELP_RE.test(clause)&&!MAJOR_ASSET_RE.test(clause)&&!FACILITY_WORD.test(clause)&&!MONEY_GLOBAL.test(clause);
}

function isOrdinaryChore(clause){
  return CHORE_WORDS.test(clause)&&!FORMAL_TARGET_RE.test(clause)&&!MAJOR_ASSET_RE.test(clause)&&!MONEY_GLOBAL.test(clause);
}

function clauseIsPureExempt(clause){
  if(!clause)return true;
  if(INTENT_PREFIX_RE.test(clause)&&!HARD_ACTION_RE.test(clause))return true;
  if(NEGATED_PREFIX_RE.test(clause)&&!HARD_ACTION_RE.test(clause))return true;
  return false;
}

export function extractServiceAssertions(text){
  const s=plain(text);
  if(!s)return [];
  const assertions=[];
  const clauses=s.split(/[，,。；;！!\n]+/u).map(x=>x.trim()).filter(Boolean);
  for(const c of clauses){
    MONEY_GLOBAL.lastIndex=0;
    if(clauseIsPureExempt(c))continue;
    if(CITYWIDE_CLAIM.test(c)){
      const am=parseAmounts(c)[0]||null;
      assertions.push({type:'citywide_standard',category:'standard',target:'',amount:am?.amount??null,unit:am?.unit??'',itemTopic:firstFeeTopic(c),raw:c});
    }
    if(REPLY_CLAIM.test(c)||/(?:报价|开价).{0,10}\d/u.test(c)&&!STANDARD_ANY.test(c)){
      const am=parseAmounts(c)[0]||null;
      const ft=firstFeeTopic(c);
      const t=/批准|准许|允许/.test(c)?(OBTAIN_TARGET_RE.exec(c)?.[0]||''):'';
      assertions.push({type:'fabricated_reply',category:'reply',target:t,amount:am?.amount??null,unit:am?.unit??'',itemTopic:ft,raw:c});
    }
    if(FACILITY_CLAIM.test(c)){
      const m=FACILITY_CLAIM.exec(c);
      const target=FACILITY_WORD.exec(m[0])?.[0]||m[0];
      assertions.push({type:'fabricated_facility',category:'facility',target,amount:null,unit:'',itemTopic:'',raw:c});
    }
    if(PAYMENT_CLAIM.test(c)){
      // Independently stated charges are checked per clause. Ambiguous totals are held below.
      const am=parseAmounts(c)[0]||null;
      assertions.push({type:'payment',category:'payment',target:'',amount:am?.amount??null,unit:am?.unit??'',itemTopic:firstFeeTopic(c),raw:c});
    }
    // Outcome extraction per distinct category/target.
    if(!isSelfHelpChore(c)){
      // Care outcomes
      const careVerb=/治好|治愈|痊愈|康复|救活|医好|完成[\p{L}\d]{0,10}(?:治疗|手术|诊治|救治)|手术成功|治疗成功|诊治完毕|病已痊愈|成功(?:治疗|治好)/u.test(c);
      if(careVerb){
        const targets=[...new Set([...c.matchAll(new RegExp(CARE_TARGET_RE.source,'gu'))].map(m=>m[0]))];
        if(targets.length){
          for(const t of targets)assertions.push({type:'service_outcome',category:'care',target:t,amount:null,unit:'',itemTopic:'',raw:c});
        }else{
          assertions.push({type:'service_outcome',category:'care',target:'',amount:null,unit:'',itemTopic:'',raw:c});
        }
      }
      // Repair outcomes
      const repairVerb=/修好|修复完毕|修复|维修完成|大修完成|完成[\p{L}\d]{0,10}(?:修理|维修|大修|修缮|修船|改造|检修|维护)|成功(?:修理|修好)/u.test(c);
      // Ordinary household repairs also appear in summaries without a subject.
      // Require evidence for a service, a named repair target or a major asset.
      if(repairVerb&&(REPAIR_TARGET_RE.test(c)||MAJOR_ASSET_RE.test(c)||FACILITY_WORD.test(c)||
        /委托|请人|雇人|付费|出钱|找人|店家|师傅|工匠|维修工|修理店|上门维修/u.test(c))){
        const targets=[...new Set([...c.matchAll(new RegExp(REPAIR_TARGET_RE.source,'gu'))].map(m=>m[0]))];
        if(targets.length){
          for(const t of targets)assertions.push({type:'service_outcome',category:'repair',target:t,amount:null,unit:'',itemTopic:'',raw:c});
        }else{
          assertions.push({type:'service_outcome',category:'repair',target:'',amount:null,unit:'',itemTopic:'',raw:c});
        }
      }
      // Obtain outcomes (receipts, permits, tickets, medicine)
      const obtainHit=/(?:拿到|领到|取得|开具|签发|获批|买到|购得)(?:了)?[\p{L}\d]{0,8}(?:跨城通行证|夜航通行证|通行证|许可证|收据|凭据|发票|船票|车票|路引|批文|证件|药材|草药|处方|特效药|神药|灵药|解药)/gu;
      for(const m of c.matchAll(obtainHit)){
        const target=OBTAIN_TARGET_RE.exec(m[0])?.[0]||'';
        if(target)assertions.push({type:'service_outcome',category:'obtain',target,amount:null,unit:'',itemTopic:'',raw:c});
      }
      // Formal service completion (excluding ordinary chores)
      if(!isOrdinaryChore(c)){
        const formalVerb=/(?:办妥|办好|完成|通过审批|获批|签发|成功(?:办理|登船|渡河|通行|通过|购票|预约))/u.test(c);
        if(formalVerb&&FORMAL_TARGET_RE.test(c)){
          const target=FORMAL_TARGET_RE.exec(c)?.[0]||'';
          const alreadyObtained=assertions.some(a=>a.category==='obtain'&&a.raw===c&&target&&a.target.includes(target));
          if(!alreadyObtained){
            assertions.push({type:'service_outcome',category:'service',target,amount:null,unit:'',itemTopic:'',raw:c});
          }
        }
      }
    }
  }
  return assertions;
}

export function classifyService(text){
  return [...new Set(extractServiceAssertions(text).map(a=>a.type))];
}

export function serviceClaims(text){
  return extractServiceAssertions(text).length>0;
}

function verifiedFact(f,world,floor,knowledge,actor){
  if(!f||f.origin==='sim'||f.isFalse||f.retracted||f.pendingHistory||f.requiresAbilities?.length)return false;
  if(!dayOk(f.floor)||f.floor>floor||f.world&&f.world!==world)return false;
  if(typeof f.content!=='string'||!f.content.trim()||specRe.test(f.content))return false;
  const view=knowledge.get(actor.id,f.id);
  return !!(view?.original&&dayOk(view.grant?.knownAtFloor)&&view.grant.knownAtFloor>=f.floor&&
    view.grant.knownAtFloor<=floor&&['ACTOR','WITNESS','HISTORY'].includes(view.kind));
}

export function actorFunds(state,knowledge,actor,world,floor){
  const byUnit=new Map();
  let unable=false;
  if(!actor?.name)return {unable,byUnit};
  const active=activeFacts(state,world,floor,false);
  const rows=[...active.values()].filter(f=>verifiedFact(f,world,floor,knowledge,actor))
    .sort((a,b)=>a.floor-b.floor);
  for(const f of rows){
    for(const clause of f.content.split(/[。！？；\n]/u)){
      if(!clause.includes(actor.name)||NON_FACT_RE.test(clause))continue;
      if(UNABLE_RE.test(clause))unable=true;
      const m=BALANCE_RE.exec(clause);
      if(m){
        const amount=Number(m[1]);
        if(Number.isFinite(amount)&&amount>=0){
          byUnit.set(moneyUnit(m[2]),amount);
          unable=false;
        }
      }
    }
  }
  return {unable,byUnit};
}

function uniquePlace(state,actor,env,event){
  const found=state.places.filter(p=>p.id===actor?.place&&p.name&&!p.virtual);
  if(found.length!==1)return null;
  const place=found[0];
  if(place.world&&place.world!==env.world)return null;
  if(state.places.some(p=>p!==place&&p.name===place.name))return null;
  if(event?.where&&event.where!==place.name)return null;
  const site=event?.what?.match(/(?:在|到|前往|走进)([^，,。；;！!\n]{0,12}?(?:医院|诊所|医馆|药铺|船厂|工坊|渡口|驿站|码头))/u)?.[1];
  if(site&&site!==place.name)return null;
  return place;
}

function serviceRoutinePrefix(what,name){
  const start=String(what||'').split(/[，,。；;！!\n]/u,1)[0].trim();
  if(start.length>=String(what||'').length)return '';
  const body=start.startsWith(name)?start.slice(name.length).trim():start;
  if(!STANDALONE_ATTEMPT.test(body)||claims(body)||serviceClaims(body))return '';
  return body;
}

function collectPlaceCaps(state,env,floor,knowledge,actor,place){
  const denied=[],only=[],absent=[];
  for(const r of env.serviceRules||[]){
    const c=parseCapabilities(r.text,place.name);
    denied.push(...c.denied);only.push(...c.only);absent.push(...c.absent);
  }
  const active=activeFacts(state,env.world,floor,env.locked);
  for(const f of active.values()){
    if(!verifiedFact(f,env.world,floor,knowledge,actor))continue;
    if(f.placeId&&f.placeId!==place.id)continue;
    const c=parseCapabilities(f.content,place.name);
    denied.push(...c.denied);only.push(...c.only);absent.push(...c.absent);
  }
  return {denied:[...new Set(denied)],only:[...new Set(only)],absent:[...new Set(absent)]};
}

function violatesCapability(assertions,caps,bodyText){
  const text=plain(bodyText);
  for(const term of caps.absent){
    if(text.includes(term))return true;
  }
  for(const term of caps.denied){
    if(text.includes(term))return true;
  }
  if(caps.only.length>0){
    const needsCheck=assertions.some(a=>a.type==='service_outcome'||a.type==='payment');
    if(needsCheck&&!caps.only.some(term=>text.includes(term)))return true;
  }
  return false;
}

function matchesMatchingStandardRule(what,place,env){
  const parsed=parseLocalRule(what,place.name,true);
  if(!parsed?.standard)return false;
  if(env.heldPrices?.includes(place.name+parsed.topic))return false;
  return (env.localRules||[]).some(r=>{
    const rp=parseLocalRule(r.text,place.name,true);
    return rp&&rp.topic===parsed.topic&&rp.aspect===parsed.aspect&&rp.value===parsed.value;
  });
}

function requiredCost(assertion,place,env,state,knowledge,actor,floor){
  if(assertion.amount!=null&&assertion.unit){
    return {amount:assertion.amount,unit:assertion.unit};
  }
  const topic=assertion.itemTopic||assertion.target||'';
  const matchRuleTopic=text=>!topic||text.includes(topic);
  const placePrices=[];
  for(const r of env.localRules||[]){
    const rp=parseLocalRule(r.text,place.name,true);
    if(rp&&rp.aspect==='quote'){
      const am=parseAmounts(rp.value);
      if(am.length)placePrices.push({text:r.text,cost:am[0]});
    }
  }
  for(const r of env.serviceRules||[]){
    const pr=parsePriceRange(r.text,place.name);
    if(pr&&pr.aspect==='quote')placePrices.push({text:r.text,cost:{amount:pr.min,unit:pr.unit}});
  }
  const active=activeFacts(state,env.world,floor,env.locked);
  for(const f of active.values()){
    if(!verifiedFact(f,env.world,floor,knowledge,actor))continue;
    if(f.placeId&&f.placeId!==place.id)continue;
    const pr=parsePriceRange(f.content,place.name);
    if(pr&&pr.aspect==='quote')placePrices.push({text:f.content,cost:{amount:pr.min,unit:pr.unit}});
  }
  if(topic){
    const hit=placePrices.find(p=>matchRuleTopic(p.text));
    return hit?hit.cost:null;
  }
  return placePrices.length===1?placePrices[0].cost:null;
}

function otherActorMentioned(sub,actorName,state){
  for(const a of state.actors){
    if(a?.name&&a.name!==actorName&&sub.includes(a.name))return true;
  }
  return false;
}

function otherPlaceMentioned(text,placeName,state){
  for(const p of state.places){
    if(p?.name&&p.name!==placeName&&text.includes(p.name))return true;
  }
  return false;
}

// Extract verified subclauses belonging strictly to actor & place within fact.content.
function supportingClauses(fact,actor,place,state){
  if(fact.placeId&&fact.placeId!==place.id)return [];
  if(!fact.content.includes(place.name))return [];
  const out=[];
  for(const rawSent of fact.content.split(/[。！？；\n]+/u)){
    const sent=rawSent.trim();
    if(!sent)continue;
    const sentHasPlace=sent.includes(place.name);
    if(!sentHasPlace&&otherPlaceMentioned(sent,place.name,state))continue;
    const subs=sent.split(/[，,]+/u).map(x=>x.trim()).filter(Boolean);
    let activeBeneficiary=false;
    let notifiedSwitch=false;
    for(const sub of subs){
      if(otherPlaceMentioned(sub,place.name,state)&&!sub.includes(place.name)){
        activeBeneficiary=false;
        continue;
      }
      const hasActor=sub.includes(actor.name);
      const hasOther=otherActorMentioned(sub,actor.name,state);
      const notified=REPORT_VERB_RE.test(sub)&&['通知','告知','转告'].some(v=>sub.includes(v+actor.name));
      if(hasActor&&hasOther){
        // Ambiguous or notification-to-actor transferring another person's event.
        if(notified){
          activeBeneficiary=false;
          notifiedSwitch=true;
          continue;
        }
      }else if(hasActor&&!hasOther){
        if(notified&&sub.endsWith(actor.name)){
          activeBeneficiary=false;
          notifiedSwitch=true;
          continue;
        }
        activeBeneficiary=true;
        notifiedSwitch=false;
      }else if(hasOther||notifiedSwitch||/^(?:他|她|对方|别人|他人|某人)的/.test(sub)){
        activeBeneficiary=false;
        continue;
      }
      if(NON_FACT_RE.test(sub))continue;
      const personal=!hasOther&&activeBeneficiary;
      out.push({sub,sent,personal,sentHasPlace});
    }
  }
  return out;
}

function exactAmountMatches(sub,{amount,unit,raw}){
  if(APPROXIMATE.test(sub)||RANGE_RE.test(sub))return false;
  const amounts=parseAmounts(sub);
  if(amounts.length>1||parseAmounts(raw).length>1)return false;
  return amount==null||amounts.length===1&&amounts[0].amount===amount&&amounts[0].unit===unit;
}

function topicMatchesClause(sub,itemTopic){
  return !itemTopic||sub.includes(itemTopic);
}

function clauseSupportsAssertion(item,assertion){
  const {sub,personal,sentHasPlace}=item;
  if(!sentHasPlace)return false;
  if(assertion.type==='fabricated_facility'){
    if(!FACILITY_WORD.test(sub)||ABSENCE_SIGNAL.test(sub))return false;
    return !assertion.target||sub.includes(assertion.target);
  }
  if(!personal)return false;
  if(assertion.type==='fabricated_reply'){
    if(!REPLY_PROOF_RE.test(sub))return false;
    if(!exactAmountMatches(sub,assertion))return false;
    if(assertion.amount!=null&&!/(?:报价|开价|开出)/u.test(sub))return false;
    const topic=assertion.raw.match(/(?:诊所|医馆|医院|药铺|船厂|工坊|渡口)(.{1,10}?)(?:报价|开价)/u)?.[1];
    if(topic&&!/^(?:已|已经|当场|立刻|随后|立即)$/u.test(topic)&&!sub.includes(topic))return false;
    if(assertion.itemTopic&&!topicMatchesClause(sub,assertion.itemTopic))return false;
    if(assertion.target&&!sub.includes(assertion.target))return false;
    return true;
  }
  if(assertion.type==='payment'){
    if(!PAYMENT_PROOF_RE.test(sub))return false;
    if(!exactAmountMatches(sub,assertion))return false;
    if(assertion.itemTopic&&!topicMatchesClause(sub,assertion.itemTopic))return false;
    return true;
  }
  if(assertion.type==='service_outcome'){
    if(assertion.category==='care'){
      if(!CARE_PROOF_RE.test(sub))return false;
      if(/治好|治愈|痊愈|康复|救活|医好/u.test(assertion.raw)&&!/治好|治愈|痊愈|康复|救活|医好/u.test(sub))return false;
      if(assertion.target&&assertion.target!=='病'&&!sub.includes(assertion.target))return false;
      return true;
    }
    if(assertion.category==='repair'){
      if(!REPAIR_PROOF_RE.test(sub))return false;
      if(assertion.target&&!sub.includes(assertion.target))return false;
      return true;
    }
    if(assertion.category==='obtain'){
      if(!OBTAIN_PROOF_RE.test(sub))return false;
      return !!assertion.target&&sub.includes(assertion.target);
    }
    if(assertion.category==='service'){
      if(!SERVICE_PROOF_RE.test(sub))return false;
      return !assertion.target||sub.includes(assertion.target);
    }
  }
  return false;
}

function isTopicWaived(item,assertion){
  const {sub,personal}=item;
  if(!personal||!WAIVER_RE.test(sub))return false;
  if(FULL_WAIVER_RE.test(sub))return true;
  const topic=assertion.itemTopic||assertion.target||'';
  if(!topic)return true;
  return sub.includes(topic);
}

function isServiceNoteSentence(sent,placeName){
  if(!sent||!sent.includes(placeName)||specRe.test(sent))return false;
  if(sent.length>80)return false;
  if(parseLocalRule(sent,placeName,false))return false;
  if(RANGE_RE.test(sent))return true;
  if(CAP_LIMIT_SIGNAL.test(sent))return true;
  if(ABSENCE_SIGNAL.test(sent)&&FACILITY_WORD.test(sent))return true;
  if(RANGE_DESC_RE.test(sent))return true;
  return false;
}

// Build a short modern Chinese planning note solely from actor-shared verified
// pre-action ep_delta service fragments (no bare 没有/到, no unrelated prose,
// no background rules, hearsay, future, retracted, secret, or sim facts).
export function serviceNote(state,env,floor,knowledge,audience){
  if(!audience?.length||!dayOk(floor)||!dayOk(state.clock?.day))return '';
  const active=activeFacts(state,env.world,floor,env.locked);
  const uniqueIds=new Set(),dups=new Set();
  for(const f of state.facts)if(uniqueIds.has(f.id))dups.add(f.id);else uniqueIds.add(f.id);

  let common;
  for(const id of audience){
    const matches=state.actors.filter(a=>a.id===id);
    if(matches.length!==1)return '';
    const actor=matches[0];
    const place=uniquePlace(state,actor,env,null);
    if(!place)return '';
    const frags=new Set();
    for(const f of active.values()){
      if(f?.placeId!==place.id||f.origin!=='ep_delta'||f.isFalse||f.retracted||
         f.isSecret!==false||f.isPublic===false||f.requiresAbilities?.length||
         f.pendingHistory||!dayOk(f.day)||f.day>state.clock.day||!dayOk(f.floor)||f.floor>floor||
         f.advanceBasis||f.causeGroups||f.basisFactIds!=null||dups.has(f.id)||
         typeof f.id!=='string'||!f.id.trim()||typeof f.content!=='string')continue;
      const interval=state.clock.timeline?.rows?.[f.floor];
      const zone=typeof interval==='number'?'当前世界':interval?.world;
      if((f.world||zone)!==env.world||zone&&zone!==env.world||interval?.issue)continue;
      const view=knowledge.get(actor.id,f.id);
      const known=dayOk(view?.grant?.knownAtFloor)&&view.grant.knownAtFloor>=f.floor&&
        view.grant.knownAtFloor<=floor&&view.original&&['ACTOR','WITNESS','HISTORY'].includes(view.kind);
      if(!known)continue;
      for(const rawSent of f.content.split(/[。！？；\n]+/u)){
        const sent=rawSent.trim();
        if(isServiceNoteSentence(sent,place.name))frags.add(sent);
      }
    }
    common=common?new Set([...common].filter(x=>frags.has(x))):frags;
    if(!common.size)return '';
  }

  const picked=[];
  let total=0;
  for(const frag of [...common].slice(-3)){
    if(total+frag.length>240)break;
    picked.push(frag);
    total+=frag.length;
  }
  if(!picked.length)return '';
  return '本人已知的当地服务条件与范围（仅供筹划，缺证据保留未知，估算不等于定论，报价不代表付款或结果）：'+JSON.stringify(picked);
}

export function checkServiceClaims(obj,ctx,fallback,acceptedEffects=new Map()){
  const {state,knowledge,env,floor,solo}=ctx;
  const affected=new Set(),groups=new Map(),kept=[],acceptedService=[];
  const actorOf=e=>solo||e.who;
  for(const e of obj.events){
    if(acceptedEffects.has(e)){
      kept.push(e);
      continue;
    }
    const who=actorOf(e);
    const body=e.what.startsWith(who)?e.what.slice(who.length):e.what;
    const assertions=extractServiceAssertions(body);
    if(!assertions.length){
      kept.push(e);
      continue;
    }
    const types=[...new Set(assertions.map(a=>a.type))];
    const actor=state.actors.filter(a=>a.name===who);
    const place=actor.length===1?uniquePlace(state,actor[0],env,e):null;
    if(types.length===1&&types[0]==='citywide_standard'&&place&&matchesMatchingStandardRule(e.what,place,env)){
      kept.push(e);
      continue;
    }
    const reject=()=>{
      affected.add(who);
      const prefix=serviceRoutinePrefix(e.what,who);
      if(prefix&&!e.dependsOn?.length&&!e.where&&!e.basisFactId&&!e.basisGroups&&!e.basisFactIds&&!fallback(who)){
        kept.push({who,what:prefix,isSecret:e.isSecret===true,witnesses:[who],dependsOn:[]});
      }
    };
    if(actor.length!==1||!place||ctx.publicOnly){
      reject();
      continue;
    }
    if(types.includes('citywide_standard')){
      if(!STANDARD_ANY.test(e.what)||!matchesMatchingStandardRule(e.what,place,env)){
        reject();
        continue;
      }
    }
    const caps=collectPlaceCaps(state,env,floor,knowledge,actor[0],place);
    if(violatesCapability(assertions,caps,body)){
      reject();
      continue;
    }
    const required=[e.basisFactId,fallback(who)].filter(x=>x!=null&&x!=='');
    const resolvedGroups=validateGroups(e,required,id=>{
      const f=proof(state,knowledge,actor[0],id,env.world,floor);
      if(!f||f.origin==='sim'||specRe.test(f.content))return false;
      const v=knowledge.get(actor[0].id,id);
      return !!(v?.original&&['ACTOR','WITNESS','HISTORY'].includes(v.kind));
    });
    const concrete=assertions.filter(a=>a.type!=='citywide_standard');
    if(concrete.length&&(!resolvedGroups||!resolvedGroups.length)){
      reject();
      continue;
    }
    if(concrete.length){
      const allSupported=resolvedGroups.every(g=>{
        const clauses=[];
        for(const id of g){
          const f=proof(state,knowledge,actor[0],id,env.world,floor);
          if(f)clauses.push(...supportingClauses(f,actor[0],place,state));
        }
        return concrete.every(a=>clauses.some(item=>clauseSupportsAssertion(item,a)));
      });
      if(!allSupported){
        reject();
        continue;
      }
    }
    const payable=concrete.filter(a=>a.type==='payment'||a.type==='service_outcome');
    if(payable.length){
      const funds=actorFunds(state,knowledge,actor[0],env.world,floor);
      let affordable=true;
      for(const a of payable){
        const waived=resolvedGroups?.every(g=>{
          const clauses=[];
          for(const id of g){
            const f=proof(state,knowledge,actor[0],id,env.world,floor);
            if(f)clauses.push(...supportingClauses(f,actor[0],place,state));
          }
          return clauses.some(item=>isTopicWaived(item,a));
        });
        if(waived)continue;
        const cost=requiredCost(a,place,env,state,knowledge,actor[0],floor);
        if(cost&&funds.byUnit.has(cost.unit)&&funds.byUnit.get(cost.unit)<cost.amount){
          affordable=false;
          break;
        }
        if(funds.unable&&a.type==='payment'){
          affordable=false;
          break;
        }
      }
      if(!affordable){
        reject();
        continue;
      }
    }
    if(resolvedGroups?.length)groups.set(e,resolvedGroups);
    acceptedService.push(e);
    kept.push(e);
  }
  obj.events=kept;
  for(const e of acceptedService){
    const who=actorOf(e);
    if(affected.has(who)&&!('dependsOn' in e)&&!e.witnesses?.some?.(n=>n!==who)){
      e.dependsOn=[];
    }
  }
  return {affected,groups};
}
