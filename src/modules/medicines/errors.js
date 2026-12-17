import ApiError from "../../utils/response/ApiError.js";

export function fail(status,code,message){
  throw Object.assign(new ApiError(status,message),{code});
}
export function parse(schema,input){
 const {error,value}=schema.required().validate(input);
 if(error){
  const {path,type,message}=error.details[0];
  const field=path.join(".").replace(/([A-Z])/g," $1").replaceAll("."," ").toLowerCase()||"request details";
  const help={
    "any.required":"Please enter "+field+".","string.empty":"Please enter "+field+".",
    "object.unknown":"Unexpected "+field+". Refresh the page and try again.",
    "any.only":"Choose a valid "+field+".","date.greater":"Select a future follow-up time.",
    "number.precision":"Use up to two decimal places for "+field+".",
  };
  fail(422,"INVALID_INPUT",help[type]||message.replaceAll('"','').replace(path.join("."),field));
 }
 return value;
}
export const validate=schema=>(req,res,next)=>{
 req.body=parse(schema,req.body);next();
};
export function medicineErrors(err,req,res,next){
 if(res.headersSent)return next(err);
 if(err.name==="MulterError")return res.status(400).json({success:false,code:"INVALID_FILE",message:"Choose one photo per document, up to 5 MB each."});
 if(err.name==="VersionError"||err.code===11000)
  return res.status(409).json({success:false,code:"CONFLICT",message:"This record changed or already exists. Refresh and try again."});
 const known=err instanceof ApiError && err.statusCode>=400 && err.statusCode<500;
 const status=known?err.statusCode:500;
 const code=known?(err.code||({400:"INVALID_INPUT",404:"NOT_FOUND",403:"ACCESS_DENIED"}[status]||"REQUEST_FAILED")):"MEDICINE_SERVICE_ERROR";
 if(!known)console.error("Medicine operation failed",err.name,err.statusCode);
 res.status(status).json({success:false,code,message:known?err.message:"We could not complete this request. Please try again shortly."});
}
