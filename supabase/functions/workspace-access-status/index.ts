import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
 if(!token)return json({error:"Sign in first."},401);
 const url=Deno.env.get("SUPABASE_URL")||"";
 let key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 if(!key){try{key=JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")||"{}").default||""}catch{}}
 if(!url||!key)return json({error:"Workspace status service is unavailable."},503);
 const admin=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
 const {data:auth,error:authError}=await admin.auth.getUser(token);
 if(authError||!auth.user)return json({error:"Your session is invalid."},401);
 const {data:profile,error:profileError}=await admin.from("profiles").select("workspace_id,is_active").eq("id",auth.user.id).maybeSingle();
 if(profileError||!profile?.workspace_id||!profile.is_active)return json({status:"unavailable"});
 const {data:workspace,error}=await admin.from("workspaces").select("name,status,suspension_reason").eq("id",profile.workspace_id).maybeSingle();
 if(error||!workspace)return json({status:"unavailable"});
 return json({status:workspace.status,workspace_name:workspace.name,suspension_reason:workspace.suspension_reason});
});