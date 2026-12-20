import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
Deno.serve(async(req:Request)=>{
 const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");if(!token)return json({error:"Sign in to verify payment."},401);
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(!url||!key)return json({error:"Payment service unavailable."},503);
 const admin=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
 const {data:auth,error:authError}=await admin.auth.getUser(token);if(authError||!auth.user)return json({error:"Your session is invalid."},401);
 const {data:profile}=await admin.from("profiles").select("workspace_id,role,is_active").eq("id",auth.user.id).maybeSingle();
 if(!profile?.workspace_id||!profile.is_active||!["admin","super_admin","accountant"].includes(profile.role))return json({error:"Only active finance users can verify payments."},403);
 let body:{invoice_id?:string;session_id?:string};try{body=await req.json()}catch{return json({error:"Invalid request."},400)}
 if(!body.invoice_id||!/^cs_(test|live)_[A-Za-z0-9]+$/.test(body.session_id||""))return json({error:"Invoice and valid Stripe session are required."},400);
 const {data:connection}=await admin.rpc("get_workspace_integration_secret",{p_workspace_id:profile.workspace_id,p_provider:"stripe"});
 let creds:{secret_key:string};try{creds=JSON.parse(connection?.[0]?.provider_secret||"")}catch{return json({error:"Stripe connection is incomplete."},503)}
 if(!creds.secret_key)return json({error:"Connect Stripe first."},503);
 const response=await fetch("https://api.stripe.com/v1/checkout/sessions/"+encodeURIComponent(body.session_id),{headers:{Authorization:"Bearer "+creds.secret_key}});
 const result=await response.json();if(!response.ok||!result.id)return json({error:"Stripe could not verify this checkout."},502);
 const meta=result.metadata||{};
 if(result.payment_status!=="paid"||meta.invoice_id!==body.invoice_id||meta.workspace_id!==profile.workspace_id||Number(meta.amount_cents)!==result.amount_total||!Number.isSafeInteger(result.amount_total)||result.amount_total<=0)return json({error:"Stripe session does not match a paid invoice."},400);
 const {data:invoice,error:invoiceError}=await admin.from("invoices").select("id,workspace_id,currency").eq("id",body.invoice_id).eq("workspace_id",profile.workspace_id).maybeSingle();
 const paidAmount=result.amount_total/100;
 if(invoiceError||!invoice||String(invoice.currency).toLowerCase()!==String(result.currency).toLowerCase())return json({error:"Invoice currency or workspace does not match."},400);
 const {data:paymentId,error:recordError}=await admin.rpc("record_verified_invoice_payment",{p_actor_id:auth.user.id,p_workspace_id:profile.workspace_id,target_invoice_id:body.invoice_id,payment_amount:paidAmount,payment_reference:result.payment_intent||result.id,payment_provider:"stripe"});
 if(recordError)return json({error:recordError.message},400);
 return json({ok:true,payment_id:paymentId});
});