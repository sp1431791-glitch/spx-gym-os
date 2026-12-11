// Phase 7: reports (JSON for the screen, CSV and PDF for download). Every report runs inside the
// logged-in user's database session, so row-level security keeps each gym's data separate.
const IST=`(now() at time zone 'Asia/Kolkata')::date`;
const D=v=>v?String(v instanceof Date?v.toISOString():v).slice(0,10):'';
const T=v=>v?new Date(new Date(v).getTime()+19800000).toISOString().slice(0,16).replace('T',' '):'';
const R2=p=>p==null?'':(p/100).toFixed(2);
const OWNER_ONLY=new Set(['revenue','automation','cancelled']);
// The export must say what the screen says, so a source reads 'QR se' here exactly as it does in the app.
const SRC={qr:'QR se',manual:'Haath se',gps:'GPS se',whatsapp_self_report:'Member ne bataya'};
export const TYPES={
  attendance:{title:'Haziri',cols:['Tareekh','Member number','Naam','Aane ka samay (IST)','Jaane ka samay (IST)','Minute','Kahan se'],
    sql:`select a.visit_date,m.member_code,m.full_name,a.check_in_at,a.check_out_at,a.seconds_inside,a.source from attendance a join members m on m.id=a.member_id where a.visit_date between $1 and $2 order by a.visit_date,a.check_in_at`,
    map:r=>[D(r.visit_date),r.member_code,r.full_name,T(r.check_in_at),r.check_out_at?T(r.check_out_at):'Check-out nahi',r.seconds_inside!=null?Math.round(r.seconds_inside/60):'',SRC[r.source]||r.source]},
  revenue:{title:'Kamai (sirf chuka hua)',cols:['Dauran','Payment','Cash (INR)','UPI (INR)','Card (INR)','Online (INR)','Other (INR)','Total (INR)'],
    sql:`select to_char((paid_at at time zone 'Asia/Kolkata')::date,$3) period,count(*)::int n,sum(amount_paise) filter (where method='cash')::int cash,sum(amount_paise) filter (where method='upi_manual')::int upi,sum(amount_paise) filter (where method='card')::int card,sum(amount_paise) filter (where method='razorpay')::int online,sum(amount_paise) filter (where method='other')::int other,sum(amount_paise)::int total from payments where status='paid' and (paid_at at time zone 'Asia/Kolkata')::date between $1 and $2 group by 1 order by 1`,
    map:r=>[r.period,r.n,R2(r.cash||0),R2(r.upi||0),R2(r.card||0),R2(r.online||0),R2(r.other||0),R2(r.total)]},
  outstanding:{title:'Baaki payment',cols:['Member number','Naam','Kitna (INR)','Fee kab se'],
    // Money still owed on each member's current membership, not only online payment records that
    // were left pending: the owner sees the same dues here as on the Fees screen.
    sql:`select m.member_code,m.full_name,
      (ms.fee_paise - coalesce((select sum(p.amount_paise) from payments p where p.member_id=m.id and p.status='paid'
        and (p.membership_id=ms.id or (p.membership_id is null and (p.paid_at at time zone 'Asia/Kolkata')::date>=ms.start_date))),0))::int due_paise,
      ms.start_date
      from members m
      join lateral (select * from memberships x where x.member_id=m.id order by x.end_date desc,x.created_at desc limit 1) ms on true
      where m.deleted_at is null and
        (ms.fee_paise - coalesce((select sum(p.amount_paise) from payments p where p.member_id=m.id and p.status='paid'
          and (p.membership_id=ms.id or (p.membership_id is null and (p.paid_at at time zone 'Asia/Kolkata')::date>=ms.start_date))),0))>0
      order by ms.start_date`,
    map:r=>[r.member_code,r.full_name,R2(r.due_paise),D(r.start_date)],noRange:true},
  new_members:{title:'Naye member',cols:['Jude','Member number','Naam','Plan'],
    sql:`select m.joined_on,m.member_code,m.full_name,(select p.name from memberships x join membership_plans p on p.id=x.plan_id where x.member_id=m.id order by x.start_date desc limit 1) plan from members m where m.deleted_at is null and m.joined_on between $1 and $2 order by m.joined_on`,
    map:r=>[D(r.joined_on),r.member_code,r.full_name,r.plan||'']},
  cancelled:{title:'Radd member',cols:['Radd hua (IST)','Member number','Naam'],
    sql:`select a.created_at,m.member_code,m.full_name from audit_logs a join members m on m.id::text=a.row_id where a.table_name='members' and a.after->>'status'='cancelled' and (a.created_at at time zone 'Asia/Kolkata')::date between $1 and $2 order by a.created_at`,
    map:r=>[T(r.created_at),r.member_code,r.full_name]},
  retention:{title:'Gayab member: 14+ din se nahi aaye',cols:['Member number','Naam','Aakhri aana'],
    sql:`select m.member_code,m.full_name,(select max(visit_date) from attendance a where a.member_id=m.id) last_visit from members m where m.deleted_at is null and m.status='active' and m.joined_on<=${IST}-14 and not exists(select 1 from attendance a where a.member_id=m.id and a.visit_date>${IST}-14) order by last_visit nulls first`,
    map:r=>[r.member_code,r.full_name,r.last_visit?D(r.last_visit):'Kabhi nahi'],noRange:true},
  expiry:{title:'Khatam hone wali membership',cols:['Khatam (date)','Member number','Naam','Plan'],
    sql:`select x.end_date,m.member_code,m.full_name,p.name plan from memberships x join members m on m.id=x.member_id join membership_plans p on p.id=x.plan_id where m.deleted_at is null and x.status='active' and x.end_date between $1 and $2 order by x.end_date`,
    map:r=>[D(r.end_date),r.member_code,r.full_name,r.plan],future:true},
  automation:{title:'AI kaam (message test mode me, bheje nahi gaye)',cols:['Kab (IST)','Kaam','Member','Status'],
    sql:`select o.created_at,o.workflow_code,m.full_name,o.status from outbox o left join members m on m.id=o.member_id where (o.created_at at time zone 'Asia/Kolkata')::date between $1 and $2 order by o.created_at`,
    map:r=>[T(r.created_at),r.workflow_code||'',r.full_name||'',r.status]},
};
// A leading quote stops a spreadsheet from running a cell as a formula, but it must not be added to
// ordinary values such as a +91 phone number: that would show as text in the owner's own export.
const esc=v=>{ v=String(v??''); if(/^[=@\t\r]/.test(v)||(/^[+\-]/.test(v)&&!/^[+\-]?\d[\d\s-]*$/.test(v))) v="'"+v; return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v; };
export const toCsv=(cols,rows)=>'\ufeff'+[cols.map(esc).join(',')].concat(rows.map(r=>r.map(esc).join(','))).join('\r\n')+'\r\n';
// Small PDF writer: A4, Helvetica, text only, auto page breaks. No Devanagari (Helvetica cannot draw it).
export function toPdf(title,sub,cols,rows){
  const W=595,H=842,M=36,LH=13; const asc=s=>String(s??'').replace(/[^\x20-\x7e]/g,'?').replace(/[\\()]/g,m=>'\\'+m);
  const n=cols.length;
  // Widths follow the longest text in each column so nothing is cut short on the page.
  const longest=cols.map((c,i)=>Math.max(String(c??'').length,...rows.slice(0,400).map(r=>String(r[i]??'').length)));
  const raw=longest.map(l=>Math.max(6,Math.min(l,44))); const tot=raw.reduce((a,b)=>a+b,0)||1;
  const cw0=raw.map(v=>Math.max(30,(W-2*M)*v/tot)); const cwt=cw0.reduce((a,b)=>a+b,0)||1;
  const cws=cw0.map(w=>w*(W-2*M)/cwt);
  const colx=i=>M+cws.slice(0,i).reduce((a,b)=>a+b,0);
  const clip=(s,w)=>{ s=asc(s); const mx=Math.floor(w/4.6); return s.length>mx?s.slice(0,Math.max(1,mx-1))+'.':s; };
  const pages=[]; let cur=null; const newPage=()=>{ cur=[]; pages.push(cur); let y=H-M; cur.push(`BT /F2 15 Tf ${M} ${y} Td (${asc(title)}) Tj ET`); y-=16; cur.push(`BT /F1 9 Tf ${M} ${y} Td (${asc(sub)}) Tj ET`); y-=18; head(y); return y-LH; };
  const head=y=>{ cols.forEach((c,i)=>cur.push(`BT /F2 8 Tf ${colx(i)} ${y} Td (${clip(c,cws[i]-4)}) Tj ET`)); cur.push(`${M} ${y-3} m ${W-M} ${y-3} l 0.5 w S`); };
  let y=newPage();
  if(!rows.length){ cur.push(`BT /F1 10 Tf ${M} ${y} Td (No data for this period.) Tj ET`); }
  for(const r of rows){ if(y<M+LH){ y=newPage(); } r.forEach((c,i)=>cur.push(`BT /F1 8 Tf ${colx(i)} ${y} Td (${clip(c,cws[i]-4)}) Tj ET`)); y-=LH; }
  pages.forEach((p,i)=>p.push(`BT /F1 8 Tf ${W-M-60} 20 Td (Page ${i+1} of ${pages.length}) Tj ET`));
  const objs=[]; const add=s=>{ objs.push(s); return objs.length; };
  add('<< /Type /Catalog /Pages 2 0 R >>'); add(''); const f1=add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'), f2=add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const kids=[]; for(const p of pages){ const c=p.join('\n'); const cid=add(`<< /Length ${Buffer.byteLength(c)} >>\nstream\n${c}\nendstream`); kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${cid} 0 R >>`)); }
  objs[1]=`<< /Type /Pages /Kids [${kids.map(k=>k+' 0 R').join(' ')}] /Count ${kids.length} >>`;
  let out='%PDF-1.4\n'; const off=[]; objs.forEach((o,i)=>{ off.push(Buffer.byteLength(out)); out+=`${i+1} 0 obj\n${o}\nendobj\n`; });
  const xr=Buffer.byteLength(out); out+=`xref\n0 ${objs.length+1}\n0000000000 65535 f \n`+off.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size ${objs.length+1} /Root 1 0 R >>\nstartxref\n${xr}\n%%EOF`;
  return Buffer.from(out,'latin1');
}
export function register(c){
  const {R,HttpErr,need,todayIST,addDays}=c;
  R('GET','/api/reports/:type',{roles:['owner','staff']},async({u,params,q})=>{
    const def=TYPES[params.type]; if(!def) throw new HttpErr(404,'Unknown report');
    if(OWNER_ONLY.has(params.type)&&u.role!=='owner') throw new HttpErr(403,'Only the owner can open this report');
    const fmt=q.format||'json'; need(['json','csv','pdf'].includes(fmt),'Format must be json, csv or pdf');
    const today=todayIST(); const per=q.period||'daily'; need(['daily','weekly','monthly','custom'].includes(per),'Period must be daily, weekly, monthly or custom');
    let from,to=today;
    if(per==='custom'){ from=q.from; to=q.to; need(/^\d{4}-\d\d-\d\d$/.test(from||'')&&/^\d{4}-\d\d-\d\d$/.test(to||''),'Choose a valid start and end date'); need(from<=to,'Start date must be before end date'); need((Date.parse(to)-Date.parse(from))/864e5<=366,'Choose at most one year'); }
    else if(per==='daily') from=today; else if(per==='weekly') from=addDays(today,-6); else from=today.slice(0,8)+'01';
    if(def.future){ if(per!=='custom'){ to=addDays(today,per==='daily'?7:per==='weekly'?14:30); from=today; } }
    const grp=params.type==='revenue'?(per==='monthly'?'YYYY-MM':'YYYY-MM-DD'):null;
    return {tx:async tx=>{
      const args=def.noRange?[]:grp?[from,to,grp]:[from,to];
      const rows=(await tx.query(def.sql,args)).rows.map(def.map);
      const gym=(await tx.query(`select name from gyms limit 1`)).rows[0]; const sub=`${gym?gym.name:'Gym'} | ${def.noRange?'abhi tak '+today:from+' se '+to} | banaya ${today}`;
      return {title:def.title,from,to,columns:def.cols,rows,sub,type:params.type,fmt};
    },after:()=>{}};
  });
}
