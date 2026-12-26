// The same wording must already be available to each recipient. This read
// grants no authority over the original fact or any subsequent action.
export function heardVersion(knowledge,ids,fact,floor){
  if(!ids.length||!Number.isSafeInteger(fact.floor)||fact.floor<0||fact.floor>floor)return;
  const view=knowledge.shared(ids,fact.id);
  if(!view||view.original||!view.content?.trim()||view.content===fact.content)return;
  for(const id of ids){
    const own=knowledge.get(id,fact.id),at=own?.grant?.knownAtFloor;
    if(!['HEARSAY','RUMOR_FALSE'].includes(own?.kind)||!Number.isSafeInteger(at)||at<fact.floor||at>floor)return;
  }
  return view;
}
