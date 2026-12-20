import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
Deno.serve(async(req:Request)=>{
 const json=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:{...cors,"Content-Type":"application/json"}});
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");if(!token)return json({error:"Sign in to manage billing."},401);
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),stripeKey=Deno.env.get("NEXACRM_STRIPE_SECRET_KEY"),appUrl=Deno.env.get("NEXACRM_APP_URL");
 if(!url||!key||!stripeKey||!appUrl)return json({error:"Platform billing is not configured yet."},503);
 const admin=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
 const {data:auth,error:authError}=await admin.auth.getUser(token);if(authError||!auth.user)return json({error:"Your session is invalid."},401);
 const {data:profile}=await admin.from("profiles").select("workspace_id,role,is_active").eq("id",auth.user.id).maybeSingle();
 if(!profile?.workspace_id||!profile.is_active||!["admin","super_admin"].includes(profile.role))return json({error:"Only workspace admins can manage billing."},403);
 const {data:sub}=await admin.from("workspace_subscriptions").select("stripe_customer_id").eq("workspace_id",profile.workspace_id).maybeSingle();
 if(!sub?.stripe_customer_id)return json({error:"No Stripe billing customer is linked to this workspace."},404);
 const form=new URLSearchParams();form.set("customer",sub.stripe_customer_id);form.set("return_url",appUrl.replace(/\/$/,"")+"/?tab=Billing");
 const response=await fetch("https://api.stripe.com/v1/billing_portal/sessions",{method:"POST",headers:{Authorization:"Bearer "+stripeKey,"Content-Type":"application/x-www-form-urlencoded"},body:form});
 const result=await response.json();if(!response.ok||!result.url)return json({error:result.error?.message||"Billing portal could not be opened."},502);
 return json({url:result.url});
});