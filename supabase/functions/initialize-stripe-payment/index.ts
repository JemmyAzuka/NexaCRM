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
 if(!profile?.workspace_id||!profile.is_active||!["admin","super_admin","accountant"].includes(profile.role))return json({error:"Only active finance users can start checkout."},403);
 const {data:workspaceState}=await admin.from("workspaces").select("status").eq("id",profile.workspace_id).maybeSingle();
 if(workspaceState?.status!=="active")return json({error:"This workspace is suspended. Contact NexaCRM support to restore access."},403);
 let body:{invoice_id?:string};try{body=await req.json()}catch{return json({error:"Invalid request."},400)}
 if(!body.invoice_id)return json({error:"Invoice is required."},400);
 const {data:connection,error:connError}=await admin.rpc("get_workspace_integration_secret",{p_workspace_id:profile.workspace_id,p_provider:"stripe"});
 let creds:{secret_key:string;webhook_secret:string};try{creds=JSON.parse(connection?.[0]?.provider_secret||"")}catch{return json({error:"Stripe connection is incomplete."},503)}
 if(connError||!creds.secret_key)return json({error:"Connect Stripe in workspace Settings first."},503);
 const {data:invoice,error:invoiceError}=await admin.from("invoices").select("id,workspace_id,invoice_number,amount,currency,status,customers(email)").eq("id",body.invoice_id).eq("workspace_id",profile.workspace_id).maybeSingle();
 if(invoiceError||!invoice)return json({error:"Invoice not found."},404);if(invoice.status==="void")return json({error:"A void invoice cannot be paid."},400);
 const {data:payments,error:payError}=await admin.from("payments").select("amount").eq("invoice_id",invoice.id).eq("workspace_id",profile.workspace_id).eq("status","paid");
 if(payError)return json({error:"Could not calculate invoice balance."},500);
 const paid=(payments||[]).reduce((n,p)=>n+Number(p.amount),0),amount=Math.round((Number(invoice.amount)-paid)*100)/100;
 if(amount<=0)return json({error:"Invoice has no outstanding balance."},400);
 const currency=String(invoice.currency||"").toLowerCase();if(!/^[a-z]{3}$/.test(currency))return json({error:"Invoice currency is invalid."},400);
 const email=invoice.customers?.email||auth.user.email;if(!email)return json({error:"Add a customer email before checkout."},400);
 const origin=req.headers.get("origin");if(!origin)return json({error:"Could not determine the application return address."},400);
 let returnUrl:string;try{const u=new URL(origin);if(u.protocol!=="https:"&&u.hostname!=="localhost")throw new Error();returnUrl=u.origin+"/?stripe_invoice="+encodeURIComponent(invoice.id)+"&session_id={CHECKOUT_SESSION_ID}"}catch{return json({error:"Invalid application return address."},400)}
 const cents=Math.round(amount*100);if(!Number.isSafeInteger(cents)||cents<=0)return json({error:"Invoice amount is invalid."},400);
 const form=new URLSearchParams();form.set("mode","payment");form.set("success_url",returnUrl);form.set("cancel_url",origin+"/");form.set("customer_email",email);form.set("client_reference_id",invoice.id);
 form.set("line_items[0][price_data][currency]",currency);form.set("line_items[0][price_data][unit_amount]",String(cents));form.set("line_items[0][price_data][product_data][name]","Invoice "+invoice.invoice_number);form.set("line_items[0][quantity]","1");
 form.set("metadata[invoice_id]",invoice.id);form.set("metadata[workspace_id]",profile.workspace_id);form.set("metadata[actor_id]",auth.user.id);form.set("metadata[amount_cents]",String(cents));
 const response=await fetch("https://api.stripe.com/v1/checkout/sessions",{method:"POST",headers:{Authorization:"Bearer "+creds.secret_key,"Content-Type":"application/x-www-form-urlencoded"},body:form});
 const result=await response.json();if(!response.ok||!result.url||!result.id)return json({error:result.error?.message||"Stripe could not initialize checkout."},502);
 return json({checkout_url:result.url,session_id:result.id});
});