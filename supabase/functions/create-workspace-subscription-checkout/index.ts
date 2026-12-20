import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
Deno.serve(async(req:Request)=>{
 const json=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:{...cors,"Content-Type":"application/json"}});
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");if(!token)return json({error:"Sign in to manage your subscription."},401);
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),stripeKey=Deno.env.get("NEXACRM_STRIPE_SECRET_KEY"),appUrl=Deno.env.get("NEXACRM_APP_URL");
 if(!url||!key||!stripeKey||!appUrl)return json({error:"Platform billing is not configured yet."},503);
 const admin=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
 const {data:auth,error:authError}=await admin.auth.getUser(token);if(authError||!auth.user)return json({error:"Your session is invalid."},401);
 const {data:profile}=await admin.from("profiles").select("workspace_id,role,is_active").eq("id",auth.user.id).maybeSingle();
 if(!profile?.workspace_id||!profile.is_active||!["admin","super_admin"].includes(profile.role))return json({error:"Only workspace admins can change the subscription."},403);
 let body:{plan_code?:string;interval?:string};try{body=await req.json()}catch{return json({error:"Invalid request."},400)}
 const interval=body.interval==="year"?"year":"month";
 const {data:plan,error:planError}=await admin.from("billing_plans").select("id,code,name,is_free,is_active,stripe_monthly_price_id,stripe_yearly_price_id").eq("code",body.plan_code||"").eq("is_active",true).eq("is_public",true).maybeSingle();
 if(planError||!plan)return json({error:"Plan not found."},404);if(plan.is_free)return json({error:"Free plan does not require checkout."},400);
 const price=interval==="year"?plan.stripe_yearly_price_id:plan.stripe_monthly_price_id;if(!price)return json({error:"This plan is not available for online checkout yet."},409);
 const {data:sub}=await admin.from("workspace_subscriptions").select("stripe_customer_id,status").eq("workspace_id",profile.workspace_id).maybeSingle();
 if(sub?.stripe_customer_id&&sub.status!=="canceled"&&sub.status!=="incomplete_expired")return json({error:"This workspace already has a Stripe subscription record. Use the billing portal to change or resolve it."},409);
 const {data:workspace}=await admin.from("workspaces").select("name").eq("id",profile.workspace_id).maybeSingle();
 const form=new URLSearchParams();form.set("mode","subscription");form.set("line_items[0][price]",price);form.set("line_items[0][quantity]","1");form.set("success_url",appUrl.replace(/\/$/,"")+"/?billing=success");form.set("cancel_url",appUrl.replace(/\/$/,"")+"/?billing=cancelled");form.set("allow_promotion_codes","true");
 if(sub?.stripe_customer_id)form.set("customer",sub.stripe_customer_id);else if(auth.user.email)form.set("customer_email",auth.user.email);
 form.set("client_reference_id",profile.workspace_id);form.set("metadata[workspace_id]",profile.workspace_id);form.set("metadata[plan_code]",plan.code);form.set("metadata[billing_interval]",interval);
 form.set("subscription_data[metadata][workspace_id]",profile.workspace_id);form.set("subscription_data[metadata][plan_code]",plan.code);form.set("subscription_data[metadata][billing_interval]",interval);
 const response=await fetch("https://api.stripe.com/v1/checkout/sessions",{method:"POST",headers:{Authorization:"Bearer "+stripeKey,"Content-Type":"application/x-www-form-urlencoded"},body:form});
 const result=await response.json();if(!response.ok||!result.url)return json({error:result.error?.message||"Stripe checkout could not be started."},502);
 return json({checkout_url:result.url});
});