// Provider-neutral outbox. No delivery process runs until a business destination
// and an approved template have been configured by the deployment owner.
import MedicineRequest from "./medicineRequest.model.js";
export const alertFor=event=>({event,state:"unconfigured",attempts:0,nextAttempt:new Date(),createdAt:new Date()});

export async function deliverAlert(requestCode,id,provider){
 if(!provider)return false;
 const filter={requestCode,alerts:{$elemMatch:{_id:id,state:{$in:["unconfigured","queued","failed"]},nextAttempt:{$lte:new Date()}}}};
 const order=await MedicineRequest.findOneAndUpdate(filter,{$set:{"alerts.$.state":"sending"},$inc:{"alerts.$.attempts":1}},{returnDocument:"after",timestamps:false});
 if(!order)return false;
 const alert=order.alerts.id(id);
 let update;
 try{
   const result=await provider({requestCode,event:alert.event,key:String(id)});
   if(!result?.id)throw new Error("No receipt");
   update={state:result.delivered?"delivered":"submitted",providerId:result.id,sentAt:new Date()};
 }catch{
   update={state:"failed",nextAttempt:new Date(Date.now()+60000*Math.min(60,2**alert.attempts))};
 }
 await MedicineRequest.updateOne({requestCode,"alerts._id":id},{$set:Object.fromEntries(Object.entries(update).map(([key,value])=>["alerts.$."+key,value]))},{timestamps:false});
 return update.state!=="failed";
}
