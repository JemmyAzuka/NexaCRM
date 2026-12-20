import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
type Provider="email_resend"|"whatsapp_cloud"|"paystack"|"flutterwave"|"stripe";
type Body={action?:"save"|"status"|"disconnect";provider?:Provider;secret?:string;from_email?:string;phone_number_id?:string;display_phone_number?:string;graph_version?:string;webhook_secret?:string};
Deno.serve(async(req:Request)=>{
 const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors}); if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,""); if(!token)return json({error:"Sign in to manage integrations."},401);
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"); if(!url||!key)return json({error:"Integration service unavailable."},503);
 const admin=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
 const {data:auth,error:authError}=await admin.auth.getUser(token); if(authError||!auth.user)return json({error:"Your session is invalid. Sign in again."},401);
 const {data:profile}=await admin.from("profiles").select("workspace_id,role,is_active").eq("id",auth.user.id).maybeSingle();
 if(!profile?.workspace_id||!profile.is_active||!["admin","super_admin"].includes(profile.role))return json({error:"Only active workspace admins can manage provider connections."},403);
 const {data:workspaceState}=await admin.from("workspaces").select("status").eq("id",profile.workspace_id).maybeSingle();
 if(workspaceState?.status!=="active")return json({error:"This workspace is suspended. Contact NexaCRM support to restore access."},403);
 let body:Body; try{body=await req.json()}catch{return json({error:"Invalid request."},400)}
 const action=body.action||"status";
 if(action==="status"){const {data,error}=await admin.rpc("list_workspace_integrations",{p_workspace_id:profile.workspace_id});if(error)return json({error:"Could not load integration status."},500);return json({ok:true,integrations:data||[]})}
 const provider=body.provider;
 if(!provider||!["email_resend","whatsapp_cloud","paystack","flutterwave","stripe"].includes(provider))return json({error:"Choose a supported provider."},400);
 if(action==="disconnect"){const {error}=await admin.rpc("delete_workspace_integration",{p_workspace_id:profile.workspace_id,p_provider:provider});if(error)return json({error:"Could not disconnect provider."},500);if(provider==="whatsapp_cloud")await admin.from("workspace_whatsapp_numbers").delete().eq("workspace_id",profile.workspace_id);return json({ok:true,disconnected:provider})}
 if(action!=="save")return json({error:"Unsupported action."},400);
 const secret=(body.secret||"").trim();if(secret.length<8||secret.length>8192)return json({error:"Enter a valid provider credential."},400);
 let config:Record<string,string>={};
 if(provider==="email_resend"){const from=(body.from_email||"").trim();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from)||!secret.startsWith("re_"))return json({error:"Enter a valid Resend API key and verified sender email."},400);config={from_email:from}}
 else if(provider==="whatsapp_cloud"){const id=(body.phone_number_id||"").trim(),version=(body.graph_version||"v26.0").trim();if(!/^\d{5,30}$/.test(id)||!/^v\d+\.\d+$/.test(version))return json({error:"Enter a valid WhatsApp Phone Number ID and Graph version."},400);config={phone_number_id:id,display_phone_number:(body.display_phone_number||"").trim(),graph_version:version}}
 else if(provider==="paystack"){if(!/^sk_(test|live)_/.test(secret))return json({error:"Use a Paystack test or live secret key."},400);config={mode:secret.startsWith("sk_live_")?"live":"test"}}
 else if(provider==="flutterwave"){if(!/^FLWSECK_TEST-[A-Za-z0-9]+-X$/.test(secret)&&!/^FLWSECK-[A-Za-z0-9]+-X$/.test(secret))return json({error:"Use a valid Flutterwave secret key from the business dashboard."},400);config={mode:secret.startsWith("FLWSECK_TEST-")?"test":"live"}}
 else {const webhook=(body.webhook_secret||"").trim();if(!/^sk_(test|live)_/.test(secret)||!/^whsec_[A-Za-z0-9]+$/.test(webhook))return json({error:"Enter a Stripe secret key and webhook signing secret."},400);config={mode:secret.startsWith("sk_live_")?"live":"test"};}
 const storedSecret=provider==="stripe"?JSON.stringify({secret_key:secret,webhook_secret:body.webhook_secret?.trim()}):secret;
 const {error}=await admin.rpc("set_workspace_integration_secret",{p_workspace_id:profile.workspace_id,p_provider:provider,p_secret:storedSecret,p_config:config,p_connected_by:auth.user.id});
 if(error)return json({error:"Could not securely save provider connection."},500);
 if(provider==="whatsapp_cloud"){const {error:numberError}=await admin.from("workspace_whatsapp_numbers").upsert({workspace_id:profile.workspace_id,phone_number_id:config.phone_number_id,display_phone_number:config.display_phone_number||null,created_by:auth.user.id},{onConflict:"workspace_id"});if(numberError)return json({error:"Credential saved, but WhatsApp number mapping failed."},500)}
 return json({ok:true,provider,config,secret_saved:true});
});