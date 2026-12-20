import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
Deno.serve(async(req:Request)=>{
 const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");if(!token)return json({error:"Sign in to continue."},401);
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(!url||!key)return json({error:"Payment service unavailable."},503);
 const admin=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
 const {data:auth,error:authError}=await admin.auth.getUser(token);if(authError||!auth.user)return json({error:"Your session is invalid."},401);
 const {data:profile}=await admin.from("profiles").select("workspace_id,role,is_active").eq("id",auth.user.id).maybeSingle();
 if(!profile?.workspace_id||!profile.is_active||!["admin","super_admin","accountant"].includes(profile.role))return json({error:"Only active workspace finance users can start checkout."},403);
 const {data:workspaceState}=await admin.from("workspaces").select("status").eq("id",profile.workspace_id).maybeSingle();
 if(workspaceState?.status!=="active")return json({error:"This workspace is suspended. Contact NexaCRM support to restore access."},403);
 let body:{invoice_id?:string};try{body=await req.json()}catch{return json({error:"Invalid invoice request."},400)}
 if(!body.invoice_id)return json({error:"Invoice is required."},400);
 const {data:connection,error:connError}=await admin.rpc("get_workspace_integration_secret",{p_workspace_id:profile.workspace_id,p_provider:"flutterwave"});
 const secret=connection?.[0]?.provider_secret;if(connError||!secret)return json({error:"Connect this workspace's Flutterwave account in Settings first."},503);
 const {data:invoice,error:invoiceError}=await admin.from("invoices").select("id,workspace_id,invoice_number,amount,currency,status,customers(email)").eq("id",body.invoice_id).eq("workspace_id",profile.workspace_id).maybeSingle();
 if(invoiceError||!invoice)return json({error:"Invoice not found in this workspace."},404);if(invoice.status==="void")return json({error:"A void invoice cannot be paid."},400);
 if(!/^[A-Z]{3}$/.test(invoice.currency||""))return json({error:"Set a valid three-letter currency on this invoice."},400);
 const {data:payments,error:payError}=await admin.from("payments").select("amount").eq("invoice_id",invoice.id).eq("workspace_id",profile.workspace_id).eq("status","paid");
 if(payError)return json({error:"Could not calculate invoice balance."},500);
 const paid=(payments||[]).reduce((s,p)=>s+Number(p.amount),0),outstanding=Math.round((Number(invoice.amount)-paid)*100)/100;
 if(outstanding<=0)return json({error:"This invoice has no outstanding balance."},400);
 const email=invoice.customers?.email||auth.user.email;if(!email)return json({error:"Add a customer email address before checkout."},400);
 const origin=req.headers.get("origin");let redirectUrl:string|undefined;
 if(origin){try{const parsed=new URL(origin);if(parsed.protocol==="https:"||parsed.hostname==="localhost")redirectUrl=new URL("/",parsed.origin).toString()+"?flutterwave_invoice="+encodeURIComponent(invoice.id)}catch{}}
 const txRef="NEXA_"+invoice.id+"_"+crypto.randomUUID();
 const response=await fetch("https://api.flutterwave.com/v3/payments",{method:"POST",headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},body:JSON.stringify({tx_ref:txRef,amount:outstanding,currency:invoice.currency,email,redirect_url:redirectUrl,customer:{email},customizations:{title:"Invoice "+invoice.invoice_number,description:"NexaCRM invoice payment"},meta:{invoice_id:invoice.id,workspace_id:profile.workspace_id,amount:outstanding,currency:invoice.currency}})});
 const result=await response.json();if(!response.ok||result.status!=="success"||!result.data?.link)return json({error:result.message||"Flutterwave could not initialize checkout."},502);
 return json({checkout_url:result.data.link,tx_ref:txRef});
});