import Joi from "joi";
import MedicineRequest from "./medicineRequest.model.js";
import {parse,fail} from "../errors.js";
import {statuses} from "./workflow.js";
import {createMedicineRequestService,findOrder,images,scope,transition,view} from "./medicineRequest.service.js";
import {audit} from "./audit.js";

export const send=(res,data,meta)=>res.json({success:true,data,meta});
export const createMedicineRequest=async(req,res)=>{
 const data=await createMedicineRequestService(req.body,req.user);
 res.status(201).json({success:true,data,message:"Request received. Our pharmacy team will contact you to confirm availability and price."});
};
const filterSchema=Joi.object({
 page:Joi.number().integer().min(1).default(1),limit:Joi.number().integer().min(1).max(100).default(10),
 status:Joi.valid(...statuses),requestSource:Joi.valid("product","prescription","product_and_prescription","general"),
 search:Joi.string().trim().max(200),
 startDate:Joi.date().iso(),endDate:Joi.date().iso(),
});
export const list=async(req,res)=>{
 const customer=req.user.type==="customer";
 const q=parse(customer?filterSchema.fork(["search"],v=>v.forbidden()):filterSchema,req.query);
 const filters=scope(req.user);
 if(q.status)filters.status=q.status;
 if(q.requestSource)filters.requestSource=q.requestSource;
 const match=value=>new RegExp(RegExp.escape(value),"i");
 if(q.search)filters.$and=[{$or:["requestCode","customerName","mobile","email"].map(k=>({[k]:match(q.search)}))}];
 if(q.startDate||q.endDate){
  if(q.startDate>q.endDate)fail(422,"DATE_RANGE","Choose an end date after the start date.");
  filters.createdAt={};
  if(q.startDate)filters.createdAt.$gte=q.startDate;
  if(q.endDate)filters.createdAt.$lte=q.endDate;
 }
 const summary=customer?Promise.resolve([]):MedicineRequest.aggregate([
   {$match:filters},
   {$facet:{
    counts:[{$group:{_id:"$status",total:{$sum:1}}}],
   }}
 ]);
 const [orders,total,[report]]=await Promise.all([
   MedicineRequest.find(filters).sort({createdAt:-1,_id:-1}).skip((q.page-1)*q.limit).limit(q.limit),
   MedicineRequest.countDocuments(filters),summary]);
 send(res,orders.map(order=>view(order,req.user)),{page:q.page,limit:q.limit,total,report});
};
export const detail=async(req,res)=>send(res,view(await findOrder(req),req.user,true));
export const update=async(req,res)=>send(res,await transition(req));
export const photos=async(req,res)=>send(res,await images(req,await findOrder(req)));
export async function retry(req,res){
 const order=await findOrder(req);
 const alert=order.alerts.id(req.params.alertId);
 if(!alert||alert.state!=="failed")fail(409,"NOT_RETRYABLE","Only failed notifications can be retried.");
 const result=await MedicineRequest.updateOne({_id:order.id,alerts:{$elemMatch:{_id:alert._id,state:"failed"}}},{$set:{"alerts.$.state":"queued","alerts.$.nextAttempt":new Date()}},{timestamps:false});
 if(!result.modifiedCount)fail(409,"STALE_ORDER","Refresh this request to see the latest delivery status.");
 await audit(req,"notification_retried");
 send(res,{state:"queued"});
}
