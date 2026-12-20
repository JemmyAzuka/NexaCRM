import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
function escapeHtml(v:string){return v.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]||c));}
Deno.serve(async(req:Request)=>{
 const json=(x:unknown,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{...cors,"Content-Type":"application/json"}});
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
 if(!token)return json({error:"Sign in to send a customer message."},401);
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!key)return json({error:"Messaging service is not configured."},503);
 const db=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
 const {data:auth,error:authError}=await db.auth.getUser(token),caller=auth.user;
 if(authError||!caller)return json({error:"Your session is invalid."},401);
 const {data:profile}=await db.from("profiles").select("id,workspace_id,is_active").eq("id",caller.id).maybeSingle();
 if(!profile?.workspace_id||!profile.is_active)return json({error:"Your workspace account is inactive or unavailable."},403);
 const {data:workspace}=await db.from("workspaces").select("status").eq("id",profile.workspace_id).maybeSingle();
 if(workspace?.status!=="active")return json({error:"This workspace is suspended. Contact NexaCRM support to restore access."},403);
 const monthStart=new Date();monthStart.setUTCDate(1);monthStart.setUTCHours(0,0,0,0);
 const {data:subscription}=await db.from("workspace_subscriptions").select("status,billing_plans(monthly_message_limit)").eq("workspace_id",profile.workspace_id).maybeSingle();
 if(!subscription||!["active","trialing"].includes(subscription.status))return json({error:"Your workspace subscription is inactive. Review Billing to continue."},403);
 const messageLimit=Number((subscription.billing_plans as any)?.monthly_message_limit??0);
 const {count:sentThisMonth}=await db.from("communication_logs").select("id",{count:"exact",head:true}).eq("workspace_id",profile.workspace_id).eq("direction","outbound").eq("status","sent").gte("created_at",monthStart.toISOString());
 if((sentThisMonth||0)>=messageLimit)return json({error:"Your workspace has reached its monthly message allowance. Upgrade your plan to send more."},429);
 let body:{customer_id?:string;channel?:string;subject?:string;message?:string;message_type?:string;template_name?:string;language_code?:string;template_parameters?:string[]};
 try{body=await req.json();}catch{return json({error:"Invalid message request."},400);}
 const channel=body.channel,message=(body.message||"").trim(),subject=(body.subject||"").trim(),messageType=body.message_type||"text";
 if(!body.customer_id||!["email","whatsapp"].includes(channel||""))return json({error:"Choose a customer and channel."},400);
 if(channel==="email"&&(!message||!subject||subject.length>180))return json({error:"Email subject and message are required."},400);
 if(channel==="email"&&message.length>20000)return json({error:"Email message is too long."},400);
 if(channel==="whatsapp"&&!["text","template"].includes(messageType))return json({error:"Choose text or approved template messaging."},400);
 if(channel==="whatsapp"&&messageType==="text"&&(!message||message.length>4096))return json({error:"WhatsApp text must be 1–4,096 characters."},400);
 const templateName=(body.template_name||"").trim(),language=(body.language_code||"en").trim();
 const params=(body.template_parameters||[]).map(x=>String(x).trim());
 if(channel==="whatsapp"&&messageType==="template"&&(!/^[a-z0-9_]{1,512}$/.test(templateName)||! /^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(language)||params.length>10||params.some(x=>x.length>1024)))return json({error:"Enter a valid approved template name, language code and up to 10 body parameters."},400);
 const {data:customer,error:customerError}=await db.from("customers").select("id,name,email,phone,whatsapp_opt_in").eq("id",body.customer_id).eq("workspace_id",profile.workspace_id).maybeSingle();
 if(customerError||!customer)return json({error:"Customer not found in your workspace."},404);
 let recipient="",providerReference:string|null=null,providerError:string|null=null,delivered=false,loggedBody=message;
 if(channel==="email"){
  recipient=(customer.email||"").trim();
  if(!recipient||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient))return json({error:"Add a valid customer email address first."},400);
  const {data:emailConnection,error:emailConnectionError}=await db.rpc("get_workspace_integration_secret",{p_workspace_id:profile.workspace_id,p_provider:"email_resend"});
  const emailProvider=emailConnection?.[0];
  const apiKey=emailProvider?.provider_secret,from=emailProvider?.provider_config?.from_email;
  if(emailConnectionError||!apiKey||!from)return json({error:"Connect this workspace's Resend account in Settings before sending email."},503);
  const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+apiKey,"Content-Type":"application/json","Idempotency-Key":crypto.randomUUID()},body:JSON.stringify({from,to:[recipient],subject,text:message,html:"<div style=\"font-family:Arial,sans-serif;white-space:pre-wrap\">"+escapeHtml(message)+"</div>"})});
  const result=await response.json().catch(()=>({}));delivered=response.ok&&!!result.id;providerReference=result.id||null;if(!delivered)providerError=result.message||result.name||"Email provider rejected the message.";
 }else{
  if(!customer.whatsapp_opt_in)return json({error:"This customer has not been marked as opted in to WhatsApp messages. Record consent before sending."},403);
  recipient=(customer.phone||"").replace(/[^0-9]/g,"");
  if(recipient.length<8||recipient.length>15)return json({error:"Add the customer's phone number in international format, such as +2348012345678."},400);
  const {data:whatsappConnection,error:whatsappConnectionError}=await db.rpc("get_workspace_integration_secret",{p_workspace_id:profile.workspace_id,p_provider:"whatsapp_cloud"});
  const whatsappProvider=whatsappConnection?.[0];
  const accessToken=whatsappProvider?.provider_secret;
  const phoneNumberId=whatsappProvider?.provider_config?.phone_number_id;
  if(whatsappConnectionError||!accessToken||!phoneNumberId)return json({error:"Connect this workspace's WhatsApp Business account in Settings first."},409);
  const payload=messageType==="template"
   ? {messaging_product:"whatsapp",recipient_type:"individual",to:recipient,type:"template",template:{name:templateName,language:{code:language},...(params.length?{components:[{type:"body",parameters:params.map(text=>({type:"text",text}))}]}:{})}}
   : {messaging_product:"whatsapp",recipient_type:"individual",to:recipient,type:"text",text:{preview_url:false,body:message}};
  if(messageType==="template")loggedBody="Template: "+templateName+" ("+language+")"+(params.length?" — "+params.join(" | "):"");
  const version=whatsappProvider.provider_config?.graph_version||"v26.0";
  const response=await fetch("https://graph.facebook.com/"+version+"/"+encodeURIComponent(phoneNumberId)+"/messages",{method:"POST",headers:{Authorization:"Bearer "+accessToken,"Content-Type":"application/json"},body:JSON.stringify(payload)});
  const result=await response.json().catch(()=>({}));delivered=response.ok&&!!result.messages?.[0]?.id;providerReference=result.messages?.[0]?.id||null;if(!delivered)providerError=result.error?.message||"WhatsApp Cloud API rejected the message.";
 }
 const {error:logError}=await db.from("communication_logs").insert({workspace_id:profile.workspace_id,customer_id:customer.id,sent_by:caller.id,channel,recipient,subject:channel==="email"?subject:null,body:loggedBody,status:delivered?"sent":"failed",direction:"outbound",provider_reference:providerReference,error_message:providerError});
 if(logError)return json({error:"Provider response received, but NexaCRM could not save the communication record. Check the provider dashboard before retrying."},500);
 if(!delivered)return json({error:providerError||"Message could not be sent."},502);
 return json({ok:true,message_id:providerReference,channel,recipient});
});