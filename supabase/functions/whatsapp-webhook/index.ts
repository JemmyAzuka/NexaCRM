import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";
function safeEqual(a:string,b:string){if(a.length!==b.length)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0;}
async function signature(secret:string,body:string){const k=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);const s=await crypto.subtle.sign("HMAC",k,new TextEncoder().encode(body));return Array.from(new Uint8Array(s)).map(v=>v.toString(16).padStart(2,"0")).join("");}
Deno.serve(async(req:Request)=>{
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(!url||!key)return new Response("Unavailable",{status:503});
 if(req.method==="GET"){const u=new URL(req.url),token=u.searchParams.get("hub.verify_token")||"",challenge=u.searchParams.get("hub.challenge")||"",expected=Deno.env.get("WHATSAPP_WEBHOOK_VERIFY_TOKEN")||"";if(u.searchParams.get("hub.mode")==="subscribe"&&expected&&safeEqual(token,expected)&&challenge)return new Response(challenge);return new Response("Forbidden",{status:403});}
 if(req.method!=="POST")return new Response("Method not allowed",{status:405});
 const raw=await req.text(),header=req.headers.get("x-hub-signature-256")||"",secret=Deno.env.get("WHATSAPP_APP_SECRET")||"";
 if(!secret||!header.startsWith("sha256=")||!safeEqual(header,"sha256="+await signature(secret,raw)))return new Response("Unauthorized",{status:401});
 let data:any;try{data=JSON.parse(raw);}catch{return new Response("Invalid JSON",{status:400});}
 const db=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
 for(const entry of data.entry||[])for(const change of entry.changes||[]){
  const value=change.value||{},phoneId=String(value.metadata?.phone_number_id||"");if(!phoneId)continue;
  const {data:account}=await db.from("workspace_whatsapp_numbers").select("workspace_id").eq("phone_number_id",phoneId).maybeSingle();if(!account)continue;
  for(const msg of value.messages||[]){
   const sender=String(msg.from||"").replace(/[^0-9]/g,""),id=String(msg.id||"");if(!sender||!id)continue;
   const {data:existing}=await db.from("communication_logs").select("id").eq("channel","whatsapp").eq("provider_reference",id).maybeSingle();if(existing)continue;
   const {data:customer}=await db.from("customers").select("id").eq("workspace_id",account.workspace_id).eq("phone_normalized",sender).maybeSingle();
   const body=msg.type==="text"?(msg.text?.body||""):msg.type==="button"?(msg.button?.text||"[WhatsApp button response]"):msg.type==="interactive"?(msg.interactive?.button_reply?.title||msg.interactive?.list_reply?.title||"[WhatsApp interactive response]"):"[Inbound WhatsApp "+String(msg.type||"message")+"]";
   const {error}=await db.from("communication_logs").insert({workspace_id:account.workspace_id,customer_id:customer?.id||null,channel:"whatsapp",recipient:sender,body,status:"received",direction:"inbound",provider_reference:id});
   if(error&&error.code!=="23505")return new Response("Could not store inbound message",{status:500});
  }
  for(const status of value.statuses||[]){const next=status.status==="read"?"read":status.status==="delivered"?"delivered":status.status==="failed"?"failed":"sent";await db.from("communication_logs").update({status:next}).eq("channel","whatsapp").eq("provider_reference",String(status.id||"")).eq("direction","outbound");}
 }
 return Response.json({received:true});
});