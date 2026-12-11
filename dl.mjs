import pg from 'pg'; import fs from 'fs';
const c=new pg.Client({connectionString:fs.readFileSync('/tmp/dburl.txt','utf8').trim(),ssl:{rejectUnauthorized:false}});
await c.connect();
const r=await c.query(`select dl.token, dl.role, u.role as user_role, u.email, g.name, dl.expires_at, dl.revoked_at
 from demo_links dl join users u on u.id=dl.user_id join gyms g on g.id=dl.gym_id order by dl.created_at`);
for(const x of r.rows) console.log(x.name,'|',x.role,'|user_role',x.user_role,'|',x.email,'|tok',x.token.slice(0,12)+'...','|revoked',x.revoked_at);
await c.end();
