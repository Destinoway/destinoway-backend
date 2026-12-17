import mongoose from "mongoose";

// Privacy log for prescription photo access and denied order actions.
export const Audit=mongoose.model("MedicineAudit",new mongoose.Schema({
 actor:mongoose.Schema.Types.ObjectId,event:String,reference:String,createdAt:{type:Date,default:Date.now}
}));
export const audit=(req,event,reference=req.params.requestId)=>Audit.create({actor:req.user.id,event,reference});
