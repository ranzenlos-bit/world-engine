export const compact=x=>String(x??'').normalize('NFKC').replace(/[\s\u200b-\u200f\ufeff]/gu,'');
export const plain=x=>compact(x).replace(/[。.!！]+$/u,'');
const employment=/录用|受雇|受聘|获聘|入职|被聘|聘为|聘用|雇用|被雇|被招收|应聘成功|成功应聘|成功入选|(?:拿到|获得|找到|拿下)(?:了)?(?:一份|份|这份|新的?|一项)?(?:工作(?!服|台|证|手册|日志|表|资料)|职位|岗位|差事)|成为.{0,8}(?:正式工|雇员)/u;
const funds=/工资|薪水|薪资|月薪|工钱|发薪|领薪|酬劳|报酬|资助(?!人)|助学金|救济金|补助|捐款|捐助|赠款|救助款|转账|薪酬|奖学金|援助金|善款|治病款|到账|入账/u;
// 块 can count a piece of bread; 元 can start 元件. Require a money unit,
// not an arbitrary substring after a transfer verb.
const transfer=/(?:给了|赠送|送给|转给|拿到|领到|获得|得到|收下|收到|挣到|赚到|赚了|领取|获赠|领了|领取到|领走|挣了|获发|预支).{0,24}(?:金币|铜币|银币|现金|硬币|银两|援款|钱(?!包|袋|箱|柜|庄|币图)|款(?:项|子|$)|[0-9零一二三四五六七八九十百千万亿两几半](?:元(?!件|素|宝|旦)|块(?:$|[，,。!；;]|整)))/u;
const intent=/^(?:想|希望|打算|准备|尝试|计划)(?:去|能)?(?:应聘|申请资助|领取工资|领工资|获得资助|找一份工作|找到工作|入职|被录用)$/u;
const negative=/^(?:今天|仍然|暂时|目前|还)?(?:尚未|没有|未能|没能|没|未|不曾|还没)(?:被[^，,。！？]{0,10}录用|入职|受聘|找到(?:一份)?工作|领到(?:工资|薪水|工钱)|收到(?:工资|资助|款项)|获得资助)$/u;
const inquiry=/^(?:去|正在|准备|打算|想|尝试)?(?:询问|打听|了解|咨询|申请|核对|查看|查询)(?:了)?(?:(?:是否|有没有)(?:已经)?(?:被录用|入职|收到资助|领到工资)|(?:工资|工钱|薪水|薪资|资助|录用|入职)(?:标准|手续|流程|条件|要求|情况|进度|待遇|消息|明细|证明|申请)?)[?？]?$/u;
export function claims(value){
  const s=plain(value);
  if(intent.test(s)||negative.test(s)||inquiry.test(s))return false;
  return employment.test(s)||funds.test(s)||transfer.test(s);
}
