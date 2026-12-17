import Joi from "joi";
import { fail, parse } from "../errors.js";

export const statuses = ["pending","received","under_review","customer_contacted","quoted","awaiting_customer","confirmed","preparing","dispatched","delivered","on_hold","cancelled","rejected"];
export const reasons = ["No longer required","Price too high","Unavailable","Placed by mistake","Delivery delay","Prescription issue","Other"];
const text=(n=500)=>Joi.string().trim().max(n);
const note=text().allow("");
const positive=Joi.number().integer().min(1).required();
const money=Joi.number().strict().precision(2).min(0).max(1000000).required();
const contact=Joi.string().valid("phone","whatsapp","in_app").required();
const fields={
  receive:{},
  startReview:{},
  review:{
    outcome:Joi.string().valid("verified","clarify","reject").required(),
    clarity:note, prescriptionDate:Joi.date().max("now").iso(),patient:note,prescriber:note,
    details:text(2000).required(),remarks:text().required(),
  },
  contact:{channel:contact,outcome:Joi.string().valid("reached","no_answer","follow_up").required(),remarks:text().required(),nextFollowUp:Joi.date().iso().greater("now")},
  quote:{
    lines:Joi.array().min(1).max(50).items(Joi.object({
      name:text(150).required(),strength:note,form:note,packSize:text(80).required(),
      quantity:positive.max(10000),unitPrice:money,alternativeFor:note,
    })).required(),
    unavailable:text(1000).allow(""),delivery:money,tax:money,stockChecked:Joi.valid(true).required(),
  },
  share:{version:positive},
  decision:{version:positive,accept:Joi.boolean().strict().required(),channel:contact,remarks:note},
  prepare:{},
  dispatch:{reference:text(150).required()},
  deliver:{proof:text().required()},
  cancel:{reason:Joi.string().valid(...reasons).required(),remarks:note,refundReference:note},
};
export const isClosed=status=>["delivered","cancelled","rejected"].includes(status);
export const canCancel=status=>!isClosed(status)&&status!=="dispatched";
const actions={
 pending:["receive"], received:["startReview"],on_hold:["startReview","contact"],
 under_review:["review","contact"],customer_contacted:["contact","quote","review"],
 quoted:["quote","share"],awaiting_customer:["decision","quote"],
 confirmed:["prepare"],preparing:["dispatch"],dispatched:["deliver"],
};
export function allowed(order,role){
 const list=role==="customer"?[]:[...(actions[order.status]||[])];
 if(role==="customer" && order.status==="awaiting_customer") list.push("decision");
 if(canCancel(order.status)) list.push("cancel");
 return list;
}
function amount(value){return Math.round(value*100)}
export function applyAction(order,body,actor,now=new Date()){
 const previousStatus=order.status;
 const {action,revision,...payload}=body||{};
 if(!Object.hasOwn(fields,action)) fail(400,"INVALID_ACTION","Choose a valid next step for this request.");
 if(revision!==(order.__v??0)) fail(409,"STALE_ORDER","This request has changed. Refresh it before trying again.");
 if(!allowed(order,actor.type).includes(action)){
   fail(409,"INVALID_STAGE","This step is unavailable at the current stage. Refresh the request.");
 }
 const data=parse(Joi.object(fields[action]),payload);
 const audit={actorId:actor.id,actorRole:actor.type,createdAt:now};
 const entry={...data,...audit};
 const quote=order.quotes.at(-1);
 const requireVersion=()=>{
    if(!quote || quote.version!==data.version) fail(409,"QUOTE_CHANGED","The quotation has changed. Review the latest version.");
 };
 let next=previousStatus;
 switch(action){
   case "receive":next="received";break;
   case "startReview":next="under_review";break;
   case "review":
     if(order.prescriptionUploadIds.length && data.outcome==="verified" && !data.clarity)
       fail(422,"REVIEW_REQUIRED","Record the prescription clarity before verifying it.");
     order.reviews.push(entry);
     next={verified:"under_review",clarify:"on_hold",reject:"rejected"}[data.outcome];break;
   case "contact":
     order.contacts.push(entry);
     if(data.outcome==="reached"&&order.reviews.at(-1)?.outcome==="verified")next="customer_contacted";
     else if(previousStatus==="customer_contacted")next="under_review";
     break;
   case "quote":{
     if(order.reviews.at(-1)?.outcome!=="verified" || order.contacts.at(-1)?.outcome!=="reached")
       fail(422,"REVIEW_REQUIRED","Verify the request and record a successful customer contact first.");
     let total=amount(data.tax)+amount(data.delivery);
     const lines=data.lines.map(line=>{
       const cost=amount(line.unitPrice)*line.quantity;
       total+=cost;
       return {...line,lineTotal:cost/100};
     });
     order.quotes.push({...entry,lines,total:total/100,version:order.quotes.length+1});
     next="quoted";break;
   }
   case "share":
     requireVersion();
     quote.sharedAt=now;quote.sharedBy=actor.id;
     order.markModified("quotes");
     next="awaiting_customer";break;
   case "decision":
     requireVersion();
     if(!quote.sharedAt)fail(409,"QUOTE_NOT_SHARED","Share the quotation before recording a decision.");
     if(actor.type==="customer")entry.channel="in_app";
     else if(!data.remarks||data.channel==="in_app")fail(422,"EVIDENCE_REQUIRED","Select phone or WhatsApp and record how the customer confirmed their decision.");
     order.decisions.push(entry);
     next=data.accept?"confirmed":"on_hold";break;
   case "prepare":next="preparing";break;
   case "dispatch":order.dispatchReference=data.reference;next="dispatched";break;
   case "deliver":order.deliveryProof=data.proof;next="delivered";break;
   case "cancel":
     if((actor.type!=="customer"||data.reason==="Other")&&(!data.remarks||data.remarks.length<5))
       fail(422,"FEEDBACK_REQUIRED","Please add a cancellation explanation of at least 5 characters.");
     if(actor.type==="customer"&&data.refundReference)fail(403,"REFUND_RESTRICTED","Only staff can record a refund reference.");
     order.cancellation={...entry,previousStatus};next="cancelled";break;
 }
 if(["prepare","dispatch","deliver"].includes(action)){
    const decision=order.decisions.at(-1);
    if(!quote?.sharedAt||!decision?.accept||decision.version!==quote.version)
      fail(409,"APPROVAL_REQUIRED","The latest quotation needs customer approval before fulfilment.");
 }
 order.status=next;
 order.updatedBy=actor.id;
 order.statusHistory.push({...audit,previousStatus,status:next,action,remarks:data.remarks||""});
 return next;
}
