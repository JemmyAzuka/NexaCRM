import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
Deno.serve(async(req:Request)=>{
 const json=(x:unknown,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{...cors,"Content-Type":"application/json"}});
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");if(!token)return json({error:"Sign in first."},401);
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(!url||!key)return json({error:"Server is not configured."},503);
 const db=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
 const {data:{user},error:authError}=await db.auth.getUser(token);if(authError||!user)return json({error:"Invalid session."},401);
 const {data:p}=await db.from("profiles").select("workspace_id,role,is_active").eq("id",user.id).maybeSingle();
 if(!p?.workspace_id||!p.is_active||!["admin","super_admin"].includes(p.role))return json({error:"Only active workspace admins can connect a WhatsApp number."},403);
 let body:{phone_number_id?:string;display_phone_number?:string};try{body=await req.json();}catch{return json({error:"Invalid request body."},400);}
 const id=(body.phone_number_id||"").trim(),display=(body.display_phone_number||"").trim();if(!/^\d{5,30}$/.test(id))return json({error:"Enter the numeric WhatsApp Phone Number ID from Meta."},400);
 if(!Deno.env.get("WHATSAPP_ACCESS_TOKEN"))return json({error:"Add WHATSAPP_ACCESS_TOKEN in Supabase Function Secrets first."},503);
 const {data,error}=await db.from("workspace_whatsapp_numbers").upsert({workspace_id:p.workspace_id,phone_number_id:id,display_phone_number:display||null,created_by:user.id},{onConflict:"workspace_id"}).select("phone_number_id,display_phone_number").single();
 if(error)return json({error:"Could not save WhatsApp number: "+error.message},400);return json({ok:true,...data});
});