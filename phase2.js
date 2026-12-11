// v2 Phase 2 (part 1): per-gym branding, feature flag overrides and limits, saved with a version history and rollback.
// Only features that really exist and really change behaviour are toggles here.
// voice is enforced in the server (Pro plan). Everything else is always on for every gym.
export const FLAG_KEYS=['voice'];
// Only the member limit is enforced in the server (memberLimitError). Staff, branches and storage limits were
// shown in the admin panel but nothing counted them, so they are gone until they are real.
export const LIMIT_KEYS={members:[1,100000]};
const HEX=/^#[0-9a-fA-F]{6}$/;
export function cleanConfig(b,HttpErr){
  const bad=m=>{ throw new HttpErr(400,m); }; const out={brand:{},flags:{},limits:{}};
  const br=b.brand||{};
  if(br.name!==undefined){ const n=String(br.name).trim(); if(n.length<1||n.length>60) bad('Brand name must be 1 to 60 characters'); out.brand.name=n; }
  if(br.tagline!==undefined){ const n=String(br.tagline).trim(); if(n.length>120) bad('Tagline can be at most 120 characters'); out.brand.tagline=n; }
  for(const k of ['primary','accent']) if(br[k]!==undefined&&br[k]!==''){ if(!HEX.test(br[k])) bad('Colors must look like #1a2b3c'); out.brand[k]=br[k].toLowerCase(); }
  if(br.theme!==undefined){ if(!['dark','light'].includes(br.theme)) bad('Theme must be dark or light'); out.brand.theme=br.theme; }
  for(const [k,v] of Object.entries(b.flags||{})){ if(!FLAG_KEYS.includes(k)) bad('Unknown feature: '+k); if(typeof v!=='boolean') bad('Feature '+k+' must be on or off'); out.flags[k]=v; }
  for(const [k,v] of Object.entries(b.limits||{})){ const r=LIMIT_KEYS[k]; if(!r) bad('Unknown limit: '+k); if(!Number.isInteger(v)||v<r[0]||v>r[1]) bad('Limit '+k+' must be a whole number from '+r[0]+' to '+r[1]); out.limits[k]=v; }
  return out;
}
export function register(c){
  const {R,db,HttpErr,need,audit}=c; const S=['super_admin']; const UUID=/^[0-9a-f-]{36}$/i;
  const load=async gym=>{ const {rows:[r]}=await db.query(`select brand,flags,limits,version,updated_at from gym_config where gym_id=$1`,[gym]); return r||{brand:{},flags:{},limits:{},version:0,updated_at:null}; };
  const save=async(gym,cfg,uid,note)=>{ const cur=await load(gym); const v=cur.version+1;
    await db.query(`insert into gym_config(gym_id,brand,flags,limits,version) values ($1,$2,$3,$4,$5) on conflict (gym_id) do update set brand=$2,flags=$3,limits=$4,version=$5,updated_at=now()`,[gym,cfg.brand,cfg.flags,cfg.limits,v]);
    await db.query(`insert into gym_config_versions(gym_id,version,config,note,changed_by) values ($1,$2,$3,$4,$5)`,[gym,v,cfg,note||null,uid]); return v; };
  const gymOk=async id=>{ need(UUID.test(id),'Gym not found'); const {rows:[g]}=await db.query(`select id,name from gyms where id=$1 and deleted_at is null`,[id]); if(!g) throw new HttpErr(404,'Gym not found'); return g; };
  R('GET','/api/admin/gyms/:id/config',{roles:S},async({params})=>{ await gymOk(params.id); const cfg=await load(params.id);
    const {rows:h}=await db.query(`select version,note,created_at from gym_config_versions where gym_id=$1 order by version desc limit 20`,[params.id]); return {data:{...cfg,history:h,flag_keys:FLAG_KEYS,limit_keys:LIMIT_KEYS}}; });
  R('PUT','/api/admin/gyms/:id/config',{roles:S},async({u,b,params})=>{ await gymOk(params.id); const cur=await load(params.id); const n=cleanConfig(b,HttpErr);
    const next={brand:{...cur.brand,...n.brand},flags:{...cur.flags,...n.flags},limits:{...cur.limits,...n.limits}};
    for(const k of Object.keys(next.brand)) if(next.brand[k]==='') delete next.brand[k];
    const v=await save(params.id,next,u.id,String(b.note||'').slice(0,200)); await audit(params.id,u.id,u.role,'GYM_CONFIG_SAVE','gym_config',params.id); return {data:{version:v}}; });
  R('POST','/api/admin/gyms/:id/config/rollback',{roles:S},async({u,b,params})=>{ await gymOk(params.id); need(b.confirm===true,'Confirm the rollback'); need(Number.isInteger(b.version),'Choose a version');
    const {rows:[r]}=await db.query(`select config from gym_config_versions where gym_id=$1 and version=$2`,[params.id,b.version]); if(!r) throw new HttpErr(404,'That version does not exist');
    const v=await save(params.id,r.config,u.id,'Rolled back to version '+b.version); await audit(params.id,u.id,u.role,'GYM_CONFIG_ROLLBACK','gym_config',params.id); return {data:{version:v}}; });
  // What the apps read: brand plus the effective feature list (plan features, then the admin override on top).
  R('GET','/api/config',{roles:['owner','staff','member']},async({u})=>{ const cfg=await load(u.gym_id); const {rows:[p]}=await db.query(`select p.features from subscriptions s left join platform_plans p on p.code=s.plan where s.gym_id=$1`,[u.gym_id]);
    const base=p?.features||{}; const flags={}; for(const k of FLAG_KEYS) flags[k]=k in cfg.flags?cfg.flags[k]:!!base[k];
    const {rows:[g]}=await db.query(`select name from gyms where id=$1`,[u.gym_id]); return {data:{brand:{name:g.name,...cfg.brand},flags,limits:{...(base.members?{members:base.members}:{}),...cfg.limits},version:cfg.version}}; });
}
