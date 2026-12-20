import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";
const enc=new TextEncoder();
function hex(b:Uint8Array){return [...b].map(x=>x.toString(16).padStart(2,"0")).join("")}
function equal(a:string,b:string){if(a.length!==b.length)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0}
async function hmac(secret:string,value:string){const k=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);return hex(new Uint8Array(await crypto.subtle.sign("HMAC",k,enc.encode(value))))}
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return new Response("Method not allowed",{status:405});
 const secret=Deno.env.get("NEXACRM_STRIPE_WEBHOOK_SECRET");if(!secret)return new Response("Billing webhook is not configured",{status:503});
 const raw=await req.text(),sig=req.headers.get("stripe-signature")||"",parts=sig.split(",").map(x=>x.split("=")),ts=parts.find(x=>x[0]==="t")?.[1]||"",v1=parts.filter(x=>x[0]==="v1").map(x=>x[1]);
 if(!/^\d+$/.test(ts)||!v1.length||Math.abs(Date.now()/1000-Number(ts))>300)return new Response("Invalid signature",{status:400});
 const expected=await hmac(secret,ts+"."+raw);if(!v1.some(x=>equal(x,expected)))return new Response("Invalid signature",{status:400});
 let event:any;try{event=JSON.parse(raw)}catch{return new Response("Invalid JSON",{status:400})}
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(!url||!key)return new Response("Service unavailable",{status:503});
 const admin=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
 const {data:claimed,error:claimError}=await admin.rpc("claim_billing_webhook_event",{p_event_id:event.id,p_event_type:event.type});
 if(claimError)return new Response("Could not claim webhook event",{status:500});if(!claimed)return new Response(JSON.stringify({received:true,duplicate:true}),{headers:{"Content-Type":"application/json"}});
 try{
  const supported=["checkout.session.completed","customer.subscription.created","customer.subscription.updated","customer.subscription.deleted","invoice.paid","invoice.payment_failed"];
  if(!supported.includes(event.type)){await admin.rpc("complete_billing_webhook_event",{p_event_id:event.id});return new Response(JSON.stringify({received:true,ignored:true}),{headers:{"Content-Type":"application/json"}})}
  const obj=event.data?.object||{};let subscriptionId:string|null=null;
  if(event.type.startsWith("customer.subscription."))subscriptionId=obj.id;
  else if(event.type.startsWith("invoice."))subscriptionId=typeof obj.subscription==="string"?obj.subscription:obj.subscription?.id;
  else if(event.type==="checkout.session.completed")subscriptionId=typeof obj.subscription==="string"?obj.subscription:obj.subscription?.id;
  if(!subscriptionId){await admin.rpc("complete_billing_webhook_event",{p_event_id:event.id});return new Response(JSON.stringify({received:true,ignored:true}),{headers:{"Content-Type":"application/json"}})}
  const stripeKey=Deno.env.get("NEXACRM_STRIPE_SECRET_KEY");if(!stripeKey)throw new Error("Platform Stripe secret is missing");
  const sr=await fetch("https://api.stripe.com/v1/subscriptions/"+encodeURIComponent(subscriptionId),{headers:{Authorization:"Bearer "+stripeKey}});
  const sub=await sr.json();if(!sr.ok)throw new Error(sub.error?.message||"Unable to retrieve Stripe subscription");
  const workspaceId=sub.metadata?.workspace_id||obj.metadata?.workspace_id;
  const planCode=sub.metadata?.plan_code||obj.metadata?.plan_code;
  if(!workspaceId||!planCode)throw new Error("Subscription is missing workspace or plan metadata");
  const {data:plan,error:planError}=await admin.from("billing_plans").select("id,code").eq("code",planCode).maybeSingle();
  if(planError||!plan)throw new Error("Subscription plan was not found");
  const deleted=event.type==="customer.subscription.deleted";
  const {data:freePlan}=await admin.from("billing_plans").select("id").eq("code","free").single();
  const {data:existing}=await admin.from("workspace_subscriptions").select("status,plan_id").eq("workspace_id",workspaceId).maybeSingle();
  if(!deleted&&(sub.status==="incomplete"||sub.status==="incomplete_expired")&&(!existing||existing.status==="active"&&existing.plan_id===freePlan?.id)){
   await admin.rpc("complete_billing_webhook_event",{p_event_id:event.id});
   return new Response(JSON.stringify({received:true,pending:true}),{headers:{"Content-Type":"application/json"}});
  }
  const status=deleted?"active":sub.status;
  const planId=deleted&&freePlan?.id?freePlan.id:plan.id;
  const toDate=(v:number|null)=>v?new Date(v*1000).toISOString():null;
  const row={workspace_id:workspaceId,plan_id:planId,status,billing_interval:sub.items?.data?.[0]?.price?.recurring?.interval||sub.metadata?.billing_interval||null,stripe_customer_id:typeof sub.customer==="string"?sub.customer:sub.customer?.id,stripe_subscription_id:deleted?null:sub.id,current_period_start:toDate(sub.current_period_start),current_period_end:toDate(sub.current_period_end),trial_end:toDate(sub.trial_end),cancel_at_period_end:deleted?false:!!sub.cancel_at_period_end,canceled_at:toDate(sub.canceled_at),updated_at:new Date().toISOString()};
  const {error:upsertError}=await admin.from("workspace_subscriptions").upsert(row,{onConflict:"workspace_id"});if(upsertError)throw upsertError;
  await admin.rpc("complete_billing_webhook_event",{p_event_id:event.id});
  return new Response(JSON.stringify({received:true}),{headers:{"Content-Type":"application/json"}});
 }catch(e){await admin.rpc("fail_billing_webhook_event",{p_event_id:event.id,p_error:String(e)});return new Response("Webhook processing failed",{status:500})}
});