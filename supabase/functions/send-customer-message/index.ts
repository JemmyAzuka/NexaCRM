import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";
const corsHeaders = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
function escapeHtml(value:string){return value.replace(/[&<>"']/g,(ch)=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]||ch));}
Deno.serve(async(req:Request)=>{
 const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,"Content-Type":"application/json"}});
 if(req.method==="OPTIONS")return new Response("ok",{headers:corsHeaders});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
 if(!token)return json({error:"Sign in to send a customer message."},401);
 const url=Deno.env.get("SUPABASE_URL"),serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!serviceKey)return json({error:"Messaging service is not configured."},503);
 const admin=createClient(url,serviceKey,{auth:{autoRefreshToken:false,persistSession:false}});
 const {data:authData,error:authError}=await admin.auth.getUser(token),caller=authData.user;
 if(authError||!caller)return json({error:"Your session is invalid. Sign in again."},401);
 const {data:profile}=await admin.from("profiles").select("id,workspace_id,is_active").eq("id",caller.id).maybeSingle();
 if(!profile?.workspace_id||!profile.is_active)return json({error:"Your workspace account is inactive or unavailable."},403);
 let body:{customer_id?:string;channel?:string;subject?:string;message?:string};
 try{body=await req.json();}catch{return json({error:"Provide a valid message request."},400);}
 const channel=body.channel,message=(body.message||"").trim(),subject=(body.subject||"").trim();
 if(!body.customer_id||!["email","whatsapp"].includes(channel||"")||!message)return json({error:"Choose a customer, channel and message."},400);
 if(message.length>(channel==="whatsapp"?4096:20000))return json({error:"Message is too long."},400);
 if(channel==="email"&&(!subject||subject.length>180))return json({error:"Email subject is required and must be 180 characters or fewer."},400);
 const {data:customer,error:customerError}=await admin.from("customers").select("id,name,email,phone").eq("id",body.customer_id).eq("workspace_id",profile.workspace_id).maybeSingle();
 if(customerError||!customer)return json({error:"Customer not found in your workspace."},404);
 const recipient=channel==="email"?(customer.email||"").trim():(customer.phone||"").replace(/[^0-9]/g,"");
 if(channel==="email"&&(!recipient||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)))return json({error:"Add a valid email address to this customer record first."},400);
 if(channel==="whatsapp"&&(recipient.length<8||recipient.length>15))return json({error:"Add the customer's phone number with its international country code, such as +234…"},400);
 let providerReference:string|null=null,providerError:string|null=null,delivered=false;
 if(channel==="email"){
  const apiKey=Deno.env.get("RESEND_API_KEY"),from=Deno.env.get("RESEND_FROM_EMAIL");
  if(!apiKey||!from)return json({error:"Email is not configured. Add RESEND_API_KEY and RESEND_FROM_EMAIL in Supabase Edge Function secrets."},503);
  const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+apiKey,"Content-Type":"application/json","Idempotency-Key":crypto.randomUUID()},body:JSON.stringify({from,to:[recipient],subject,text:message,html:"<div style=\"font-family:Arial,sans-serif;white-space:pre-wrap\">"+escapeHtml(message)+"</div>"})});
  const result=await response.json().catch(()=>({}));
  delivered=response.ok&&!!result.id;providerReference=result.id||null;if(!delivered)providerError=result.message||result.name||"Email provider rejected the message.";
 }else{
  const accessToken=Deno.env.get("WHATSAPP_ACCESS_TOKEN"),phoneNumberId=Deno.env.get("WHATSAPP_PHONE_NUMBER_ID"),version=Deno.env.get("WHATSAPP_GRAPH_VERSION")||"v27.0";
  if(!accessToken||!phoneNumberId)return json({error:"WhatsApp is not configured. Add WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID in Supabase Edge Function secrets."},503);
  const response=await fetch("https://graph.facebook.com/"+version+"/"+encodeURIComponent(phoneNumberId)+"/messages",{method:"POST",headers:{Authorization:"Bearer "+accessToken,"Content-Type":"application/json"},body:JSON.stringify({messaging_product:"whatsapp",recipient_type:"individual",to:recipient,type:"text",text:{preview_url:false,body:message}})});
  const result=await response.json().catch(()=>({}));
  delivered=response.ok&&!!result.messages?.[0]?.id;providerReference=result.messages?.[0]?.id||null;if(!delivered)providerError=result.error?.message||"WhatsApp Cloud API rejected the message.";
 }
 const {error:logError}=await admin.from("communication_logs").insert({workspace_id:profile.workspace_id,customer_id:customer.id,sent_by:caller.id,channel,recipient,subject:channel==="email"?subject:null,body:message,status:delivered?"sent":"failed",provider_reference:providerReference,error_message:providerError});
 if(logError)return json({error:"Provider responded, but NexaCRM could not save the message record. Check the provider dashboard before retrying."},500);
 if(!delivered)return json({error:providerError||"Message could not be sent."},502);
 return json({ok:true,message_id:providerReference,channel,recipient});
});