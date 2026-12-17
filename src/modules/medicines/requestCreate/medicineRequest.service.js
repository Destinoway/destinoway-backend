import { randomInt,createHash } from "node:crypto";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import mongoose from "mongoose";
import ApiError from "../../../utils/response/ApiError.js";
import { fail } from "../errors.js";
import { audit } from "./audit.js";
import { allowed,applyAction,isClosed } from "./workflow.js";
import { s3 } from "../../../config/s3.config.js";
import MedicineProduct from "../productAdd/medicineProduct.model.js";
import { calculateFinalPrice } from "../productAdd/medicineProduct.rules.js";
import PrescriptionUpload from "../prescriptionUpload/prescriptionUpload.model.js";
import { notifyMedicineCustomer } from "./customerNotification.js";
import { alertFor } from "./medicineRequest.email.js";
import MedicineRequest from "./medicineRequest.model.js";

const createMedicineRequestWithCode = async (requestData) => {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await MedicineRequest.create({
        ...requestData,
        requestCode: `MED-${randomInt(1_000_000_000, 10_000_000_000)}`,
      });
    } catch (error) {
      const requestCodeCollision =
        error?.code === 11000 &&
        (error.keyPattern?.requestCode || error.keyValue?.requestCode);

      if (!requestCodeCollision || attempt === 2) {
        throw error;
      }
    }
  }

  throw new ApiError(500, "Medicine request could not be created");
};

const createNew = async (payload, customer,hash) => {
  const requestedProducts = payload.products || [];
  const productIds = requestedProducts.map(({ productId }) => productId);

  if (productIds.some((productId) => !mongoose.Types.ObjectId.isValid(productId))) {
    throw new ApiError(400, "Invalid product id");
  }

  const activeProducts = productIds.length
    ? await MedicineProduct.find({
        _id: { $in: productIds },
        activeStatus: true, availability:{$ne:"out_of_stock"},
      }).select("name packSize mrp discountPercent imageUrl")
    : [];
  const productsById = new Map(
    activeProducts.map((product) => [product._id.toString(), product]),
  );

  const products = requestedProducts.map(({ productId, quantity }) => {
    const product = productsById.get(productId);
    if (!product) {
      fail(409,"STOCK_CHANGED","A selected medicine is unavailable. Review your selection and try again.");
    }

    return {
      productId: product._id,
      quantity,
      productSnapshot: {
        name: product.name,
        packSize: product.packSize,
        mrp: product.mrp,
        discountPercent: product.discountPercent,
        finalPrice: calculateFinalPrice(product.mrp, product.discountPercent),
        imageUrl: product.imageUrl || "",
      },
    };
  });

  let prescriptionUploads = [];
  if (payload.requestId) {
    const uploadMatches = [{ uploadBatchId: payload.requestId }];
    if (mongoose.Types.ObjectId.isValid(payload.requestId)) {
      uploadMatches.push({ _id: payload.requestId });
    }

    prescriptionUploads = await PrescriptionUpload.find({
      customerId: customer._id,
      $or: uploadMatches,
    }).select("_id s3Key contentType");

    if (!prescriptionUploads.length) {
      throw new ApiError(404, "Prescription upload request not found");
    }
  }

  const requestSource =
    products.length && prescriptionUploads.length
      ? "product_and_prescription"
      : products.length
        ? "product"
        : prescriptionUploads.length
          ? "prescription"
          : "general";

  const medicineRequest = await createMedicineRequestWithCode({
    customerId: customer._id,
    requestSource,products,
    alerts:[alertFor("submitted")],idempotencyKey:payload.idempotencyKey,payloadHash:hash,
    alternatePhone:payload.alternatePhone,consentAt:payload.consent?new Date():undefined,
    prescriptionUploadRequestId: payload.requestId || null,
    prescriptionUploadIds: prescriptionUploads.map((upload) => upload._id),
    customerName: payload.customerName,
    email: payload.email,
    mobile: payload.mobile,
    mobileCountryCode: payload.mobileCountryCode || customer.mobileCountryCode || "+91",
    deliveryAddress: payload.address,
    customerNote: payload.customerNote || "",
    statusHistory: [
      {
        action:"submit",status: "pending",
        remarks: "Request submitted",
        actorId: customer._id,
        actorRole: "customer",
      },
    ],
  });

  void notifyMedicineCustomer(medicineRequest);
  return receipt(medicineRequest);
};

function receipt(order){
 return {requestId:order.requestCode,status:order.status};
}
function replay(order,hash){
 if(order.payloadHash!==hash)fail(409,"DUPLICATE_KEY","This submission was already used. Check My Orders before making a new request.");
 return receipt(order);
}
const REPEAT_WINDOW_MS=2*60*1000;
const sha256=value=>createHash("sha256").update(value).digest("hex");
export async function createMedicineRequestService(payload,customer){
 const hash=sha256(JSON.stringify(payload));
 if(!payload.idempotencyKey){
  // Without a key from the app, the same order sent again within two minutes is
  // treated as a repeated tap. A cancelled order may be placed again at once.
  const now=Date.now();
  const recent=await MedicineRequest.findOne({customerId:customer._id,payloadHash:hash,createdAt:{$gte:new Date(now-REPEAT_WINDOW_MS)}},null,{sort:{createdAt:-1}});
  if(recent&&!isClosed(recent.status))return receipt(recent);
  // Taps that arrive together get the same key, so the unique index allows only one.
  const period=Math.floor(now/REPEAT_WINDOW_MS);
  payload={...payload,idempotencyKey:"auto-"+sha256([hash,period,recent?.id].join())};
 }
 const key={customerId:customer._id,idempotencyKey:payload.idempotencyKey};
 const previous=await MedicineRequest.findOne(key);
 if(previous)return replay(previous,hash);
 try{return await createNew(payload,customer,hash);}
 catch(error){
   if(error.code!==11000)throw error;
   const existing=await MedicineRequest.findOne(key);
   if(!existing)throw error;
   return replay(existing,hash);
 }
}

export function scope(actor){
 if(actor.type==="customer")return {customerId:actor._id};
 return {};
}
export async function findOrder(req){
 const identifier=req.params.requestId;
 const field=mongoose.isObjectIdOrHexString(identifier)?"_id":"requestCode";
 const order=await MedicineRequest.findOne({...scope(req.user),[field]:identifier});
 if(!order){
  await audit(req,"request_unavailable",identifier.slice(0,50));
  fail(404,"NOT_FOUND","We could not find this request in your account.");
 }
 return order;
}

export function view(order,actor,detail=false){
 const {requestCode,status,createdAt,updatedAt,requestSource,products,deliveryAddress,customerName,email,mobile,mobileCountryCode,alternatePhone,customerNote,dispatchReference}=order;
 const actions=actor.type==="staff"&&!actor.permissions.medicineRequests.update?[]:allowed(order,actor.type);
 const common={requestCode,status,createdAt,updatedAt,requestSource,products,revision:order.__v||0,actions};
 if(actor.type==="customer"){
   const current=order.quotes?.at(-1);
   const quote=current?.sharedAt?current:null;
   return {...common,deliveryAddress,dispatchReference,quote:quote&&{
      version:quote.version,sharedAt:quote.sharedAt,lines:quote.lines,total:quote.total,delivery:quote.delivery,tax:quote.tax,unavailable:quote.unavailable
   },reason:order.cancellation?.reason,photos:order.prescriptionUploadIds.length,
   timeline:order.statusHistory.filter(e=>e.previousStatus!==e.status).map(({status,createdAt})=>({status,createdAt}))};
 }
 const {prescriptionUploadIds,cancellation,contacts,alerts}=order;
 const summary={...common,customerName,email,mobile,mobileCountryCode,alternatePhone,prescriptionUploadIds,cancellation,
 deliveryAddress:detail?deliveryAddress:{city:deliveryAddress.city,state:deliveryAddress.state,pinCode:deliveryAddress.pinCode},nextFollowUp:contacts?.at(-1)?.nextFollowUp,
 notification:alerts?.at(-1)?.state};
 if(!detail)return summary;
 const {reviews,quotes,decisions,statusHistory,deliveryProof,consentAt}=order;
 return {...summary,customerNote,dispatchReference,deliveryProof,consentAt,reviews,quotes,decisions,statusHistory,contacts,alerts};
}
export async function images(req,order){
 await audit(req,"images_opened");
 const uploads=await PrescriptionUpload.find({_id:{$in:order.prescriptionUploadIds},customerId:order.customerId}).lean();
 return Promise.all(uploads.map(async upload=>({
   id:upload._id,contentType:upload.contentType,sizeBytes:upload.sizeBytes,createdAt:upload.createdAt,
   url:await getSignedUrl(s3,new GetObjectCommand({Bucket:process.env.AWS_S3_BUCKET,Key:upload.s3Key,ResponseContentDisposition:"inline",ResponseCacheControl:"private, no-store"}),{expiresIn:300}),
 })));
}
export async function transition(req){
 const order=await findOrder(req);
 const actor={id:req.user.id,type:req.user.type};
 const previous=order.status;
 try{applyAction(order,req.body,actor);}
 catch(error){
  if(error.statusCode===403||req.body?.action==="cancel")await audit(req,"denied_"+req.body.action);
  throw error;
 }
 if(previous!==order.status)order.alerts.push(alertFor(order.status));
 await order.save();
 // Customers are not notified about their own action.
 if(previous!==order.status&&actor.type!=="customer")void notifyMedicineCustomer(order);
 return view(order,req.user);
}
