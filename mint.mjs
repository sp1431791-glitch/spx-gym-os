import pg from 'pg'; import fs from 'fs'; import crypto from 'crypto';
const c=new pg.Client({connectionString:fs.readFileSync('/tmp/dburl.txt','utf8').trim(),ssl:{rejectUnauthorized:false}});
await c.connect();
const g=await c.query("select id,name,created_at from gyms where name='SPX Scratch Gym 2' order by created_at desc limit 1");
if(!g.rows.length){ console.log('gym not found'); process.exit(1) }
const gym=g.rows[0];
const u=await c.query("select id,email,role from users where gym_id=$1 and role='owner' limit 1",[gym.id]);
const token=crypto.randomBytes(32).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
await c.query(`insert into demo_links(token,gym_id,user_id,role,label,expires_at) values($1,$2,$3,'owner','auditor scratch', now() + interval '30 days')`,[token,gym.id,u.rows[0].id]);
console.log(JSON.stringify({gym:gym.name,gym_id:gym.id,owner:u.rows[0].email,token,url:'https://spx-gym-os.onrender.com/demo/'+token},null,1));
await c.end();
