import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";
const encoder=new TextEncoder();
function hex(bytes:Uint8Array){return [...bytes].map(x=>x.toString(16).padStart(2,"0")).join("")}
function safeEqual(a:string,b:string){if(a.length!==b.length)return false;let v=0;for(let i=0;i<a.length;i++)v|=a.charCodeAt(i)^b.charCodeAt(i);return v===0}
async function sign(secret:string,payload:string){const key=await crypto.subtle.importKey("raw",encoder.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);return hex(new Uint8Array(await crypto.subtle.sign("HMAC",key,encoder.encode(payload))))}
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return new Response("Method not allowed",{status:405});
 const signature=req.headers.get("stripe-signature")||"",raw=await req.text();
 const parts=signature.split(",").map(x=>x.split("="));const timestamp=parts.find(x=>x[0]==="t")?.[1]||"",v1=parts.filter(x=>x[0]==="v1").map(x=>x[1]);
 if(!/^\d+$/.test(timestamp)||!v1.length||Math.abs(Date.now()/1000-Number(timestamp))>300)return new Response("Invalid signature",{status:400});
 let event:any;try{event=JSON.parse(raw)}catch{return new Response("Invalid JSON",{status:400})}
 if(event.type!=="checkout.session.completed"&&event.type!=="checkout.session.async_payment_succeeded")return new Response(JSON.stringify({received:true}),{headers:{"Content-Type":"application/json"}});
 const session=event.data?.object,meta=session?.metadata||{},workspaceId=meta.workspace_id,invoiceId=meta.invoice_id,actorId=meta.actor_id;
 if(!workspaceId||!invoiceId||!actorId||session.payment_status!=="paid")return new Response("Missing payment metadata",{status:400});
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(!url||!key)return new Response("Service unavailable",{status:503});
 const admin=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
 const {data:connection,error:connError}=await admin.rpc("get_workspace_integration_secret",{p_workspace_id:workspaceId,p_provider:"stripe"});
 let creds:{secret_key:string;webhook_secret:string};try{creds=JSON.parse(connection?.[0]?.provider_secret||"")}catch{return new Response("Stripe integration unavailable",{status:503})}
 if(connError||!creds.webhook_secret)return new Response("Stripe webhook is not configured",{status:503});
 const expected=await sign(creds.webhook_secret,timestamp+"."+raw);
 if(!v1.some(x=>safeEqual(x,expected)))return new Response("Invalid signature",{status:400});
 const {data:profile}=await admin.from("profiles").select("workspace_id,role,is_active").eq("id",actorId).maybeSingle();
 if(!profile?.is_active||profile.workspace_id!==workspaceId||!["admin","super_admin","accountant"].includes(profile.role))return new Response("Invalid payment actor",{status:400});
 if(Number(meta.amount_cents)!==Number(session.amount_total))return new Response("Invoice amount mismatch",{status:400});
 const amount=Number(session.amount_total)/100,sessionCurrency=String(session.currency||"").toUpperCase();
 if(!Number.isFinite(amount)||amount<=0||!session.id)return new Response("Invalid amount",{status:400});
 const {data:invoice}=await admin.from("invoices").select("id,currency").eq("id",invoiceId).eq("workspace_id",workspaceId).maybeSingle();
 if(!invoice||String(invoice.currency).toUpperCase()!==sessionCurrency)return new Response("Invoice mismatch",{status:400});
 const reference=String(session.payment_intent||session.id);
 const {error}=await admin.rpc("record_verified_invoice_payment",{p_actor_id:actorId,p_workspace_id:workspaceId,target_invoice_id:invoiceId,payment_amount:amount,payment_reference:reference,payment_provider:"stripe"});
 if(error)return new Response(JSON.stringify({error:error.message}),{status:400,headers:{"Content-Type":"application/json"}});
 return new Response(JSON.stringify({received:true}),{headers:{"Content-Type":"application/json"}});
});