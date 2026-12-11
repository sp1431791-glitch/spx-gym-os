import pg from 'pg'; import fs from 'fs';
const c=new pg.Client({connectionString:fs.readFileSync('/tmp/dburl.txt','utf8').trim(),ssl:{rejectUnauthorized:false}});
await c.connect();
const r=await c.query(`select dl.token, dl.role, dl.created_at, u.email, g.name from demo_links dl join users u on u.id=dl.user_id join gyms g on g.id=dl.gym_id order by dl.created_at desc limit 4`);
for(const x of r.rows) console.log(x.name,'|',x.role,'|',x.email,'|',x.token,'|',x.created_at);
await c.end();
