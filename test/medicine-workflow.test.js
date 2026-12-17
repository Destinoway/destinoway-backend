import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import express from "express";
import {once} from "node:events";
import router from "../src/modules/medicines/routes.js";
import Order from "../src/modules/medicines/requestCreate/medicineRequest.model.js";
import {applyAction,allowed} from "../src/modules/medicines/requestCreate/workflow.js";
import {view,scope,findOrder,createMedicineRequestService} from "../src/modules/medicines/requestCreate/medicineRequest.service.js";
import {Audit} from "../src/modules/medicines/requestCreate/audit.js";
import User from "../src/modules/user/user.model.js";
import {checkPermission} from "../src/middleware/checkPermission.js";
import {createMedicineRequestValidation as schema} from "../src/modules/medicines/requestCreate/medicineRequest.validation.js";
import {uploadPrescriptionsService} from "../src/modules/medicines/prescriptionUpload/prescriptionUpload.service.js";
import {deliverAlert,alertFor} from "../src/modules/medicines/requestCreate/medicineRequest.email.js";
import {Notification} from "../src/modules/notification/notification.model.js";
import Product from "../src/modules/medicines/productAdd/medicineProduct.model.js";

const id=()=>new mongoose.Types.ObjectId();
const staff={type:"staff",id:id(),permissions:{medicineRequests:{read:true,update:true}}};
const customer={type:"customer",_id:id()};
customer.id=customer._id;
const admin={type:"admin",id:id()};
const payload={idempotencyKey:"1234567890abcdef",consent:true,customerName:"Example",mobile:"1234567890",email:"demo@example.com",address:{flatHouse:"a",streetArea:"street",city:"city",state:"state",pinCode:"123456"}};
const make=()=>new Order({requestCode:"MED-1234567890",customerId:customer.id,customerName:"Example",mobile:"1234567890",deliveryAddress:payload.address,requestSource:"product",prescriptionUploadIds:[id()]});
const act=(o,action,values={},actor=staff)=>applyAction(o,{action,revision:o.__v||0,...values},actor);
const quote={lines:[{name:"Item",packSize:"1 bottle",quantity:3,unitPrice:19.99}],delivery:10.1,tax:0.02,stockChecked:true};
const reviewed=()=>{
 const o=make();
 act(o,"receive");act(o,"startReview");
 act(o,"review",{outcome:"verified",details:"verified",remarks:"review complete",clarity:"clear"});
 act(o,"contact",{outcome:"reached",remarks:"requested",channel:"phone"});
 return o;
};
test("complete verified flow, correct money and no customer leakage",async()=>{
 const o=reviewed();
 act(o,"quote",quote);
 assert.equal(o.quotes[0].total,70.09);
 assert.equal(view(o,customer).quote,null);
 act(o,"share",{version:1});
 assert.equal(view(o,customer).quote.version,1);
 assert.throws(()=>act(o,"decision",{accept:true,channel:"phone",version:1}),{code:"EVIDENCE_REQUIRED"});
 act(o,"decision",{accept:true,channel:"in_app",version:1},customer);
 for(const key of ["reviews","contacts","alerts","updatedBy","statusHistory","prescriptionUploadIds"])assert.ok(!(key in view(o,customer)));
 act(o,"prepare");act(o,"dispatch",{reference:"tracking"});
 assert.ok(!allowed(o,"customer").includes("cancel"));
 act(o,"deliver",{proof:"handover"});
 assert.equal(o.status,"delivered");
 assert.deepEqual(allowed(o,"staff"),[]);
 assert.equal(o.statusHistory.at(-1).previousStatus,"dispatched");
 await o.validate();
});
test("stage locks, actor checks, stale edits and legacy bypass blocked",()=>{
 const o=make();
 for(const actor of [staff,admin,customer])assert.throws(()=>act(o,"deliver",{proof:"direct"},actor));
 assert.deepEqual(allowed(o,"admin"),allowed(o,"staff"));
 assert.throws(()=>act(o,"receive",{},customer),{code:"INVALID_STAGE"});
 assert.throws(()=>act(o,"receive",{revision:4}),{code:"STALE_ORDER"});
 assert.throws(()=>act(o,"receive",{status:"confirmed"}));
 assert.throws(()=>applyAction(o,{status:"delivered"},staff),{code:"INVALID_ACTION"});
 o.status="confirmed";
 assert.throws(()=>act(o,"prepare"),{code:"APPROVAL_REQUIRED"});
});
test("new quotes invalidate old versions and decline puts request on hold",()=>{
 const o=reviewed();
 act(o,"quote",quote);act(o,"share",{version:1});
 act(o,"quote",{...quote,delivery:5});
 assert.equal(o.quotes.length,2);
 assert.equal(view(o,customer).quote,null);
 act(o,"share",{version:2});
 assert.throws(()=>act(o,"decision",{accept:true,channel:"in_app",version:1},customer),{code:"QUOTE_CHANGED"});
 act(o,"decision",{accept:false,channel:"in_app",version:2},customer);
 assert.equal(o.status,"on_hold");
 assert.throws(()=>act(o,"prepare"));
});
test("customer and staff cancellations require reasons, retain previous status and are terminal",()=>{
 for(const actor of [staff,admin,customer]){
 const o=make();
 assert.throws(()=>act(o,"cancel",{reason:"Other"},actor));
 act(o,"cancel",{reason:"Other",remarks:"No longer needed"},actor);
 assert.equal(o.cancellation.previousStatus,"pending");
 assert.equal(o.cancellation.actorRole,actor.type);
 assert.throws(()=>act(o,"receive"));
 assert.throws(()=>act(o,"cancel",{reason:"Other",remarks:"Overwrite"},actor));
 }
});
test("no empty or unconsented submissions, corrupt images rejected before storage",async()=>{
 assert.ok(schema.validate(payload).error);
 assert.ok(schema.validate({...payload,requestId:"batch",consent:false}).error);
 assert.ifError(schema.validate({...payload,requestId:"batch"}).error);
 await assert.rejects(uploadPrescriptionsService([{buffer:Buffer.from([255,216,255,1,2])}],customer.id),{statusCode:400});
});
test("customer reads are scoped and logged; staff access follows role permissions",async t=>{
 const events=[];
 t.mock.method(Audit,"create",async e=>events.push(e));
 t.mock.method(Order,"findOne",async query=>{assert.equal(query.customerId,customer.id);return null});
 await assert.rejects(findOrder({params:{requestId:"MED-test"},user:customer}),{statusCode:404});
 assert.equal(events.length,1);
 assert.deepEqual(scope(staff),{});
 const role={name:"pharmacist",isActive:true,permissions:{medicineRequests:{read:true}}};
 t.mock.method(User,"findById",()=>({select:()=>({populate:async()=>({isActive:true,role})})}));
 const check=async action=>{
  let status=200;
  const res={status:code=>{status=code;return res},json:()=>res};
  await checkPermission("medicineRequests",action)({user:staff},res,()=>{});
  return status;
 };
 assert.equal(await check("read"),200);
 assert.equal(await check("update"),403);
 role.permissions.medicineRequests.update=true;
 assert.equal(await check("update"),200);
});
test("same idempotency key returns same reference, different payload rejected, stock checked",async t=>{
 t.mock.method(Notification,"create",async()=>{throw new Error("offline")});
 t.mock.method(console,"warn",()=>{});
 let stored=null;
 t.mock.method(Order,"findOne",async()=>stored);
 t.mock.method(Order,"create",async values=>{stored=new Order(values);await stored.validate();return stored;});
 const productId=id().toString();
 const body={...payload,products:[{productId,quantity:1}]};
 let available=false;
 t.mock.method(Product,"find",filter=>{assert.equal(filter.availability.$ne,"out_of_stock");return {select:async()=>available?[{_id:productId,name:"Test",packSize:"1 pack",mrp:100,discountPercent:12}]:[]}});
 await assert.rejects(createMedicineRequestService(body,customer),{code:"STOCK_CHANGED"});
 available=true;
 const result=await createMedicineRequestService(body,customer);
 assert.match(result.requestId,/^MED-\d{10}$/);
 assert.deepEqual(await createMedicineRequestService(body,customer),result);
 assert.equal(stored.products[0].productSnapshot.finalPrice,88);
 await assert.rejects(createMedicineRequestService({...body,mobile:"9999999999"},customer),{statusCode:409});
});
test("an order without key or consent is accepted once, and can be repeated after cancellation",async t=>{
 t.mock.method(Notification,"create",async()=>{throw new Error("offline")});
 t.mock.method(console,"warn",()=>{});
 const {idempotencyKey,consent,...plain}=payload;
 const productId=id().toString();
 const {value:body,error}=schema.validate({...plain,products:[{productId,quantity:1}]});
 assert.equal(error,undefined);
 const orders=[];
 const matches=(o,f)=>f.idempotencyKey?o.idempotencyKey===f.idempotencyKey:o.payloadHash===f.payloadHash;
 t.mock.method(Order,"findOne",async f=>orders.findLast(o=>matches(o,f))??null);
 t.mock.method(Order,"create",async values=>{
  if(orders.some(o=>o.idempotencyKey===values.idempotencyKey))throw Object.assign(new Error("duplicate"),{code:11000,keyPattern:{idempotencyKey:1}});
  const order=new Order(values);orders.push(order);await order.validate();return order;
 });
 t.mock.method(Product,"find",()=>({select:async()=>[{_id:productId,name:"Test",packSize:"1 pack",mrp:100,discountPercent:0}]}));
 const [first,together]=await Promise.all([createMedicineRequestService(body,customer),createMedicineRequestService(body,customer)]);
 assert.deepEqual(together,first);
 assert.deepEqual(await createMedicineRequestService(body,customer),first);
 assert.equal(orders.length,1);
 assert.equal(orders[0].consentAt,undefined);
 orders[0].status="cancelled";
 assert.notEqual((await createMedicineRequestService(body,customer)).requestId,first.requestId);
 await createMedicineRequestService({...body,products:[{productId,quantity:2}]},customer);
 assert.equal(orders.length,3);
});
test("notification provider failure can be retried without disclosure",async t=>{
 const o=make();o.alerts.push(alertFor("submitted"));
 const a=o.alerts[0];
 t.mock.method(Order,"findOneAndUpdate",async()=>o);
 const states=[];t.mock.method(Order,"updateOne",async(filter,update)=>states.push(update.$set["alerts.$.state"]));
 await deliverAlert(o.requestCode,a.id,async()=>{throw Error("offline")});
 await deliverAlert(o.requestCode,a.id,async data=>{assert.deepEqual(Object.keys(data),["requestCode","event","key"]);return {id:"demo",delivered:true}});
 assert.deepEqual(states,["failed","delivered"]);
});
test("anonymous order and photo routes require authentication",async t=>{
 const app=express();app.use(express.json(),router);
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");t.after(()=>server.close());
 for(const [method,path] of [["GET","/medicines/requests"],["POST","/medicines/requests"],["GET","/admin/medicines/requests/test/photos"],["PATCH","/admin/medicines/requests/test/status"]]){
 const res=await fetch("http://127.0.0.1:"+server.address().port+path,{method});assert.equal(res.status,401);
 }
});
