import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
Deno.serve(async(req:Request)=>{
 const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");if(!token)return json({error:"Sign in to verify payment."},401);
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),anon=Deno.env.get("SUPABASE_ANON_KEY");if(!url||!key||!anon)return json({error:"Payment service unavailable."},503);
 const admin=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
 const {data:auth,error:authError}=await admin.auth.getUser(token);if(authError||!auth.user)return json({error:"Your session is invalid."},401);
 const {data:profile}=await admin.from("profiles").select("workspace_id,role,is_active").eq("id",auth.user.id).maybeSingle();
 if(!profile?.workspace_id||!profile.is_active||!["admin","super_admin","accountant"].includes(profile.role))return json({error:"Only active workspace finance users can verify payments."},403);
 let body:{invoice_id?:string;transaction_id?:string};try{body=await req.json()}catch{return json({error:"Invalid verification request."},400)}
 const invoiceId=body.invoice_id,transactionId=String(body.transaction_id||"");if(!invoiceId||!/^[0-9]{1,30}$/.test(transactionId))return json({error:"Invoice and valid Flutterwave transaction ID are required."},400);
 const {data:connection,error:connError}=await admin.rpc("get_workspace_integration_secret",{p_workspace_id:profile.workspace_id,p_provider:"flutterwave"});
 const secret=connection?.[0]?.provider_secret;if(connError||!secret)return json({error:"Connect this workspace's Flutterwave account first."},503);
 const response=await fetch("https://api.flutterwave.com/v3/transactions/"+encodeURIComponent(transactionId)+"/verify",{headers:{Authorization:"Bearer "+secret}});
 const result=await response.json();if(!response.ok||result.status!=="success"||!result.data)return json({error:"Flutterwave could not verify this transaction."},502);
 const tx=result.data,meta=tx.meta||{};const expectedPrefix="NEXA_"+invoiceId+"_";
 if(tx.status!=="successful"||tx.tx_ref?.startsWith(expectedPrefix)!==true||meta.invoice_id!==invoiceId||meta.workspace_id!==profile.workspace_id||tx.currency!==meta.currency||Number(tx.amount)<Number(meta.amount)||!Number.isFinite(Number(tx.amount)))return json({error:"Verified transaction does not match this invoice or is not successful."},400);
 const {data:invoice,error:invoiceError}=await admin.from("invoices").select("id,workspace_id,currency").eq("id",invoiceId).eq("workspace_id",profile.workspace_id).maybeSingle();
 if(invoiceError||!invoice||invoice.currency!==tx.currency)return json({error:"Invoice not found or currency does not match."},400);
 const userClient=createClient(url,anon,{auth:{autoRefreshToken:false,persistSession:false},global:{headers:{Authorization:"Bearer "+token}}});
 const {data:paymentId,error:recordError}=await userClient.rpc("record_verified_invoice_payment",{target_invoice_id:invoiceId,payment_amount:Number(tx.amount),payment_reference:String(tx.id),payment_provider:"flutterwave"});
 if(recordError)return json({error:recordError.message},400);
 return json({ok:true,payment_id:paymentId,reference:String(tx.id)});
});