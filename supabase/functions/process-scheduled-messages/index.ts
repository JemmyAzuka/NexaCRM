import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";

type ScheduledMessage = {
 id:string; workspace_id:string; customer_id:string; created_by:string; channel:"email"|"whatsapp";
 message_type:"text"|"template"; subject:string|null; body:string; template_name:string|null;
 language_code:string|null; template_parameters:unknown; scheduled_at:string;
};

const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
function safeEqual(a:string,b:string){if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
const escapeHtml=(v:string)=>v.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]||c));

Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const authorization=req.headers.get("Authorization")||"";
 const auth=authorization.toLowerCase().startsWith("bearer ")?authorization.slice(7).trim():"";
 const url=Deno.env.get("SUPABASE_URL");
 const secretKeysRaw=Deno.env.get("SUPABASE_SECRET_KEYS")||"";
 let serviceKey="";
 if(secretKeysRaw){try{serviceKey=JSON.parse(secretKeysRaw).default||"";}catch{serviceKey="";}}
 if(!serviceKey)serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 if(!url||!serviceKey)return json({error:"Scheduled worker database credentials are unavailable"},503);
 const db=createClient(url,serviceKey,{auth:{autoRefreshToken:false,persistSession:false}});
 const {data:cronSecret,error:secretError}=await db.rpc("get_nexacrm_cron_secret");
 if(secretError||typeof cronSecret!=="string")return json({error:"Scheduled worker authorization is not configured"},503);
 if(!safeEqual(auth,cronSecret))return json({error:"Scheduled worker authorization required"},401);
 const {data:claimed,error:claimError}=await db.rpc("claim_scheduled_messages",{batch_limit:25});
 if(claimError)return json({error:"Could not claim scheduled messages: "+claimError.message},500);
 const messages=(claimed||[]) as ScheduledMessage[];
 let sent=0,failed=0;
 for(const item of messages){
  let recipient="",providerReference:string|null=null,problem:string|null=null,loggedBody=item.body;
  try{
   const {data:workspace}=await db.from("workspaces").select("status").eq("id",item.workspace_id).maybeSingle();
   if(workspace?.status!=="active")throw new Error("This workspace is suspended. Contact NexaCRM support to restore access.");
   const monthStart=new Date();monthStart.setUTCDate(1);monthStart.setUTCHours(0,0,0,0);
   const {data:subscription}=await db.from("workspace_subscriptions").select("status,billing_plans(monthly_message_limit)").eq("workspace_id",item.workspace_id).maybeSingle();
   if(!subscription||!["active","trialing"].includes(subscription.status))throw new Error("Workspace subscription is inactive.");
   const messageLimit=Number((subscription.billing_plans as any)?.monthly_message_limit??0);
   const {count:sentThisMonth}=await db.from("communication_logs").select("id",{count:"exact",head:true}).eq("workspace_id",item.workspace_id).eq("direction","outbound").eq("status","sent").gte("created_at",monthStart.toISOString());
   if((sentThisMonth||0)>=messageLimit)throw new Error("Workspace monthly message allowance has been reached. Upgrade the plan to send more.");
   const {data:customer,error:customerError}=await db.from("customers").select("id,name,email,phone,whatsapp_opt_in").eq("id",item.customer_id).eq("workspace_id",item.workspace_id).maybeSingle();
   if(customerError||!customer)throw new Error("Customer no longer exists in this workspace.");
   if(item.channel==="email"){
    recipient=(customer.email||"").trim();
    if(!recipient||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient))throw new Error("Customer has no valid email address.");
    const {data:emailConnection,error:emailConnectionError}=await db.rpc("get_workspace_integration_secret",{p_workspace_id:item.workspace_id,p_provider:"email_resend"});
    const emailProvider=emailConnection?.[0];
    const apiKey=emailProvider?.provider_secret,from=emailProvider?.provider_config?.from_email;
    if(emailConnectionError||!apiKey||!from)throw new Error("Connect this workspace's Resend account in Workspace Settings.");
    const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+apiKey,"Content-Type":"application/json","Idempotency-Key":"nexacrm-scheduled-"+item.id},body:JSON.stringify({from,to:[recipient],subject:item.subject,text:item.body,html:"<div style=\"font-family:Arial,sans-serif;white-space:pre-wrap\">"+escapeHtml(item.body)+"</div>"})});
    const result=await response.json().catch(()=>({}));
    if(!response.ok||!result.id)throw new Error(result.message||result.name||"Email provider rejected the scheduled message.");
    providerReference=result.id;
   }else{
    if(!customer.whatsapp_opt_in)throw new Error("WhatsApp consent is no longer active for this customer.");
    if(item.message_type!=="template")throw new Error("Scheduled WhatsApp messages must use an approved template.");
    recipient=(customer.phone||"").replace(/[^0-9]/g,"");
    if(recipient.length<8||recipient.length>15)throw new Error("Customer phone number is invalid.");
    const {data:whatsappConnection,error:whatsappConnectionError}=await db.rpc("get_workspace_integration_secret",{p_workspace_id:item.workspace_id,p_provider:"whatsapp_cloud"});
    const whatsappProvider=whatsappConnection?.[0];
    const token=whatsappProvider?.provider_secret;
    const phoneNumberId=whatsappProvider?.provider_config?.phone_number_id;
    if(whatsappConnectionError||!token||!phoneNumberId)throw new Error("Connect this workspace's WhatsApp Business account in Workspace Settings.");
    const params=Array.isArray(item.template_parameters)?item.template_parameters.map(v=>String(v)): [];
    const payload={messaging_product:"whatsapp",recipient_type:"individual",to:recipient,type:"template",template:{name:item.template_name,language:{code:item.language_code||"en"},...(params.length?{components:[{type:"body",parameters:params.map(text=>({type:"text",text}))}]}:{})}};
    const version=whatsappProvider.provider_config?.graph_version||"v26.0";
    const response=await fetch("https://graph.facebook.com/"+version+"/"+encodeURIComponent(phoneNumberId)+"/messages",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(payload)});
    const result=await response.json().catch(()=>({}));
    if(!response.ok||!result.messages?.[0]?.id)throw new Error(result.error?.message||"WhatsApp Cloud API rejected the scheduled message.");
    providerReference=result.messages[0].id;
    loggedBody="Template: "+item.template_name+" ("+(item.language_code||"en")+")"+(params.length?" — "+params.join(" | "):"");
   }
   const {error:logError}=await db.from("communication_logs").insert({workspace_id:item.workspace_id,customer_id:item.customer_id,sent_by:item.created_by,channel:item.channel,direction:"outbound",recipient,subject:item.channel==="email"?item.subject:null,body:loggedBody,status:"sent",provider_reference:providerReference});
   if(logError)problem="Provider accepted the message, but the communication log could not be saved: "+logError.message;
   await db.from("scheduled_messages").update({status:"sent",provider_reference:providerReference,error_message:problem,sent_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",item.id);
   sent++;
  }catch(error){
   problem=error instanceof Error?error.message:"Scheduled message failed.";
   await db.from("scheduled_messages").update({status:"failed",error_message:problem,updated_at:new Date().toISOString()}).eq("id",item.id);
   failed++;
  }
 }
 return json({ok:true,claimed:messages.length,sent,failed});
});
