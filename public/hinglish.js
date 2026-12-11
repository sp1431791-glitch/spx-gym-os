// Roman Hinglish layer: swaps known English screen text for Hinglish when the user picked Hinglish. Roman letters only (no Devanagari).
// Only exact known phrases are changed, so member names, plan names and other data are never touched.
(function(){
const P={'Member code':'Member number','Minutes':'Minute','Location check-in (optional)':'Location se check-in (zaruri nahi)','Location is ON, only used when you tap the buttons below. This web app cannot track you in the background.':'Location ON hai, sirf niche ke button dabane par use hoti hai. Yeh web app background me aapko track nahi kar sakta.','I arrived':'Main pahunch gaya','I am leaving':'Main ja raha hoon','Turn location off':'Location band karein','Absence Records':'Gayab hone ka record','Renewal History':'Renewal ka record','inside':'andar hai','qr':'QR se','manual':'Haath se',
'Session ended. Please log in again.':'Session khatam ho gaya. Dobara login karo.',
'No internet or the server is not reachable. Please try again.':'Internet nahi hai ya server tak nahi pahunch pa raha. Dobara try karo.',
'Monthly (this month)':'Mahine bhar (is mahine)','no key':'key nahi','No members away for 14+ days.':'14+ din se gayab koi member nahi.','Account / phone ID (not secret)':'Account / phone ID (gupt nahi)',
'Keys are saved encrypted and never shown again. To be added by the gym owner. This version does not send real WhatsApp messages yet.':'Keys encrypted save hoti hain aur dobara nahi dikhti. Gym malik baad me jodenge. Yeh version abhi asli WhatsApp message nahi bhejta.',
'Location not allowed or unavailable. You can type the numbers instead.':'Location ki ijazat nahi mili ya available nahi. Aap number khud likh sakte hain.',
'The member uses this email and password in the app. Tell them the password in person. They log in at the Member app link (More screen, Member app link).':'Member yahi email aur password app me use karega. Password unhe khud batayein. Woh Member app ke link par login karenge (More screen, Member app ka link).',
'+ Add':'+ Jodein','Add member':'Member jodein','Add plan':'Plan jodein','Address':'Pata','Action':'Kaam','Alerts':'Suchna','All':'Sab','Allow':'Ijazat do','Allow location for attendance':'Haziri ke liye location ki ijazat do','Allow location?':'Location ki ijazat?',
'Amount (₹)':'Rakam (₹)','Attendance':'Haziri','Attendance and QR':'Haziri aur QR','Attendance History':'Haziri ka record','Attendance (This Month)':'Haziri (Is mahine)','Audit log (latest)':'Badlav ka record (naya)',
'Cancel':'Radd karein','Cancelled':'Radd','Cash':'Cash','Check in at the gym':'Gym me check-in karein','Check in now':'Abhi check-in','Check out now':'Abhi check-out','City':'Shehar','Close':'Band karein','Contact support':'Madad ke liye sampark','Copy link':'Link copy karein','Create':'Banayein','Create account':'Account banayein','Create member app login':'Member app login banayein',
'Custom':'Apni date','Custom dates':'Apni dates','Daily (today)':'Rozana (aaj)','Date':'Tareekh','Date of birth':'Janm tareekh','Days':'Din','Delete':'Hatayein','Download CSV':'CSV download karein','Download PDF':'PDF download karein','Edit':'Badlein','Edit member':'Member badlein','Email':'Email',
'Emergency':'Emergency number','Emergency contact (optional)':'Emergency number (zaruri nahi)','English':'English','Expired':'Khatam','Expiring':'Khatam hone wale','Export CSV':'CSV nikalein','Fee (₹)':'Fee (₹)','Full name *':'Poora naam *','Gym name':'Gym ka naam','Gym settings':'Gym ki settings','Go':'Chalo',
'Gym QR code (changes every minute)':'Gym ka QR code (har minute badalta hai)','Home':'Ghar','Message':'Sandesh','Inactive':'Inactive','Joined':'Join hue','Latitude (map pin)':'Latitude (map pin)','Longitude':'Longitude','Log in':'Login karein','Log out':'Logout karein','Manual check-in / out':'Haath se check-in / out',
'Mark cancelled':'Radd mark karein','Member':'Member','Member app link':'Member app ka link','Member app login':'Member app login','Members':'Member','More':'Aur','My plan':'Mera plan','Name':'Naam','New plan':'Naya plan','New Members':'Naye member','No data for this period.':'Is dauran koi data nahi.',
'No members match this search.':'Is khoj se koi member nahi mila.','No members yet. Tap + to add the first one.':'Abhi koi member nahi. Pehla member jodne ke liye + dabayein.','No notifications yet.':'Abhi koi suchna nahi.','No payments recorded.':'Koi payment darj nahi.','No payments yet.':'Abhi koi payment nahi.',
'No plans yet. Add your first plan below.':'Abhi koi plan nahi. Neeche pehla plan jodein.','No visits on this day.':'Is din koi visit nahi.','No visits yet.':'Abhi koi aana darj nahi.','No attendance yet.':'Abhi koi haziri nahi.','No absence records yet.':'Abhi koi absence record nahi.','No AI conversation yet.':'Abhi koi AI baatcheet nahi.',
'No notes.':'Koi note nahi.','No renewals yet.':'Abhi koi renewal nahi.','No runs yet.':'Abhi koi run nahi.','Nothing waiting.':'Kuch baaki nahi.','None':'Koi nahi','Notes':'Note','Online':'Online','Other':'Aur','Paid':'Chuka diya','Password':'Password','Password (8+)':'Password (8 ya zyada akshar)','Pause':'Rokein','Pause all':'Sab rokein','Paused':'Ruka hua',
'Payment':'Payment','Payment History':'Payment ka record','Payment due':'Payment baaki','Payment pending':'Payment baaki','Payments':'Payments','Payments and receipts':'Payments aur raseed','Pending':'Baaki','Pending Payments':'Baaki payment','Period':'Dauran','Personal Details':'Vyaktigat jaankari','Photo (optional)':'Photo (zaruri nahi)','Plan':'Plan','Plan *':'Plan *','Plans':'Plan','Preferences':'Pasand',
'Price (₹)':'Keemat (₹)','Problem':'Samasya','Record payment':'Payment darj karein','Refunded':'Wapas kiya','Renew':'Renew karein','Renewal History':'Renewal ka record','Report':'Report','Reports':'Report','Reports (PDF / CSV)':'Report (PDF / CSV)','Retention (not seen 14+ days)':'Retention (14+ din se nahi aaye)','Revenue (This Month)':'Kamai (Is mahine)',
'Save':'Save karein','Scan gym QR code':'Gym ka QR code scan karein','Send':'Bhejein','Set up your gym':'Apna gym set karein','Share on WhatsApp':'WhatsApp par bhejein','Skip for now':'Abhi chhodein','Start date':'Shuru ki tareekh','Status':'Sthiti','Subject':'Vishay','This Month':'Is mahine','This Week':'Is hafte','Today':'Aaj','Yesterday':'Kal','Total Members':'Kul member','Trainer':'Trainer',
'Active':'Chalu','Expiring Memberships':'Khatam hone wali membership','Expiring Memberships ':'Khatam hone wali membership','Use my current location as the gym pin':'Meri abhi ki location gym ka pin banayein','Weekly (last 7 days)':'Hafte bhar (pichhle 7 din)','WhatsApp number *':'WhatsApp number *','Collected this month':'Is mahine jama','Collected by method (this month)':'Tarike ke hisaab se jama (is mahine)',
'Record payment ':'Payment darj karein','Check-in (IST)':'Aane ka samay (IST)','Check-out (IST)':'Jaane ka samay (IST)','Recent visits':'Haal ke aana','Source':'Kahan se','Notes ':'Note','Trainer Notes':'Trainer ke note','Membership History':'Membership ka record','Payment link (test)':'Payment link (test)','Payment link (TEST MODE)':'Payment link (TEST MODE)',
'Message text':'Message ka text','Save rules':'Niyam save karein','Rules':'Niyam','Run now':'Abhi chalayein','Execution log':'Chalne ka record','Workflows':'Workflows','Reminders':'Yaad dilane wale','Follow-ups':'Follow-up','Sent (mock)':'Bheja (test)','Received':'Mile','Outbox (not sent)':'Outbox (bheje nahi gaye)','Pending approvals':'Manzoori baaki','Needs your review (0)':'Aapki jaanch baaki (0)',
'AI Agent Control Center':'AI Agent control kendra','AI language':'AI ki bhasha','Voice assistant':'Awaaz sahayak','Integration settings':'Integration ki settings','Step 1 of 1: your gym':'Step 1 of 1: aapka gym','Opening time':'Khulne ka samay','Closing time':'Band hone ka samay','GSTIN (optional)':'GSTIN (zaruri nahi)','Geofence radius (metres)':'Geofence radius (meter)','Pause this member?':'Is member ko rokein?','Their membership will be paused.':'Unki membership ruk jayegi.',
'How was it paid?':'Payment kaise hua?','Paid (cash)':'Chuka diya (cash)','UPI':'UPI','UPI (entered by you)':'UPI (aapne darj kiya)','UPI (shown on your phone)':'UPI (aapke phone par dikha)','Monthly fee':'Mahine ki fee','Monthly fee (₹, optional)':'Mahine ki fee (₹, zaruri nahi)','Fee: ':'Fee: ','Expiry date':'Khatam hone ki tareekh','Link copied':'Link copy ho gaya','Saved':'Save ho gaya','Close ':'Band karein',
'PH:Search name, number or ID':'Naam, number ya ID khojein','PH:10 digits or +91...':'10 anko ka number ya +91...','PH:Empty = plan price':'Khali = plan ki keemat','PH:or paste the code shown at the gym':'ya gym me dikha code yahan paste karein',
'Owner app: for the gym owner and staff':'Owner app: gym ke malik aur staff ke liye','Member app: for gym members only':'Member app: sirf gym members ke liye','Admin app: for the platform Super Admin':'Admin app: sirf platform Super Admin ke liye','Wrong app':'Galat app','Log out ':'Logout karein',
'Share this link with your members. They open it on their phone, log in, then Add to Home screen.':'Yeh link apne members ko bhejein. Woh phone par kholkar login karein, phir Home screen par add karein.',
'Expiring = ends within 7 days (or inside your custom dates). New and Pending follow the date filter.':'Khatam hone wali = 7 din ke andar khatam (ya aapki dates ke andar). Naye aur baaki payment date filter ke hisaab se.',
'Only the owner can set this. Empty means the plan price is used. Past payments do not change.':'Sirf malik yeh set kar sakta hai. Khali ka matlab plan ki keemat. Purane payment nahi badalte.',
'Test mode: messages are saved in the outbox and are NOT sent to anyone.':'Test mode: message outbox me save hote hain, kisi ko bheje NAHI jaate.',
'We only use your location to confirm you are at the gym. It is off now. You can use the QR code instead, always.':'Hum location sirf yeh dekhne ke liye lete hain ki aap gym me hain. Abhi band hai. Aap hamesha QR code bhi use kar sakte hain.',
'Your location is used only to confirm attendance at the gym, only when you tap a button. You can turn it off any time on this screen.':'Location sirf gym me haziri pakki karne ke liye use hoti hai, sirf jab aap button dabate hain. Aap ise kabhi bhi is screen par band kar sakte hain.',
'This phone cannot scan inside the app. Paste the code shown at the gym instead.':'Yeh phone app me scan nahi kar sakta. Gym me dikha code yahan paste karein.',
'This QR code is not valid or has expired. Scan the current code at the gym.':'Yeh QR code galat hai ya purana ho gaya. Gym ka abhi ka code scan karein.',
'Members scan this with the SPX app. If it fails, they can paste this code:':'Member ise SPX app se scan karein. Na chale to yeh code paste kar sakte hain:',
'Enter plan name':'Plan ka naam likhein','Enter the member name':'Member ka naam likhein','Questions run directly. Anything that changes data asks you to confirm.':'Sawal seedhe chalte hain. Jo kuch data badalta hai, pehle aapse puchha jaata hai.',
'Makes a pending test payment. Nothing is charged.':'Ek baaki test payment banata hai. Koi paisa nahi katta.','Runs the same reading logic as a real WhatsApp reply. Nothing is sent.':'Asli WhatsApp reply jaisa hi padhta hai. Kuch bheja nahi jaata.','Choose a member and type the reply':'Member chunein aur reply likhein','Try a member reply (test tool)':'Member ka reply try karein (test)','Send test reply':'Test reply bhejein',
'A payment shows as paid only after you record it or a signed Razorpay webhook arrives. Live online payments need the gym owner\'s Razorpay keys (to be added by the gym owner).':'Payment tabhi "chuka diya" dikhta hai jab aap use darj karein ya Razorpay ka sahi webhook aaye. Online payment ke liye gym malik ki Razorpay keys chahiye (malik baad me jodenge).',
'The pin is used for attendance. Stand inside the gym and tap the button, or type the numbers. Location is only read when you tap.':'Yeh pin haziri ke liye use hota hai. Gym ke andar khade hokar button dabayein ya number likhein. Location sirf button dabane par padhi jaati hai.',
'Welcome':'Swagat hai','Hello, ':'Namaste, ','Edit ':'Badlein '
};
const RX=[[/^Hello, (.+)$/,'Namaste, $1'],[/^Monthly until (.+)$/,'Monthly $1 tak'],[/^Trial ends (.+)$/,'Trial $1 ko khatam'],[/^Renews (.+)$/,'Renew: $1'],[/^Fee: (.+) \(plan price\)$/,'Fee: $1 (plan ki keemat)'],[/^Fee: (.+) \(custom\)$/,'Fee: $1 (apni fee)'],[/^until (.+)$/,'$1 tak'],[/^Edit (.+)$/,'Badlein: $1'],[/^Queued (\d+), duplicates (\d+), failed (\d+)$/,'Line me $1, duplicate $2, fail $3'],[/^Step (\d+) of (\d+): your gym$/,'Step $1 of $2: aapka gym'],[/^Step (\d+) of (\d+): (.+)$/,'Step $1 of $2: $3'],[/^Agent: running$/,'Agent: chal raha hai'],[/^Agent: paused$/,'Agent: ruka hua'],[/^Automation: ready \(mock delivery only\)$/,'Automation: taiyaar (sirf test delivery)'],[/^Voice: ready \(test mode, nothing is sent\)$/,'Awaaz: taiyaar (test mode, kuch bheja nahi jaata)'],[/^WhatsApp: not configured \(credentials to be added by the gym owner\)$/,'WhatsApp: set nahi (keys gym malik baad me jodenge)']];
function tr(s){ const k=s.trim(); if(!k) return null; if(P[k]!==undefined) return s.replace(k,P[k]); for(const [r,v] of RX) if(r.test(k)) return s.replace(k,k.replace(r,v)); return null; }

// Added: the paste-import sheet, the door QR card, the member login sheet and the member-app
// reset line were still English in Hinglish mode.
Object.assign(P,{
 'Paste your list':'Apni list paste karein',
 'Paste your list (add many members)':'Apni list paste karein (ek saath kai member)',
 'One member per line, as you have them: name, mobile number, plan, start date, fee. Any order is fine, and numbers can be written with spaces, +91 or a leading 0. Lines that cannot be read are shown below with the reason, and nothing is added until you tap Add.':'Ek line me ek member: naam, mobile number, plan, start date, fee. Koi bhi order chalega, aur number me space, +91 ya shuru me 0 ho to bhi chalega. Jo line padhi nahi ja sakti, uska reason neeche dikhta hai, aur Add dabane tak kuch judta nahi.',
 'Your list':'Aapki list',
 'Gym QR for the door':'Gym ke darwaze ka QR',
 'This one never changes. Print it and put it near the door: members can scan it any time, even when your phone is not open.':'Ye kabhi nahi badalta. Print karke darwaze ke paas lagayein: member kabhi bhi scan kar sakte hain, aapka phone khula ho ya na ho.',
 'Print this QR':'Ye QR print karein',
 'Forgot your password? Ask your gym owner to set a new one.':'Password bhool gaye? Gym owner se naya banwaein.'
});
RX.unshift([/^The member logs in with the WhatsApp number on this profile \((.+?)\), plus the password you set here\. An email is optional\. Tell them the password in person\. They log in at the Member app link \(More screen, Member app link\)\.$/,'Member is profile ke WhatsApp number ($1) aur yahan set kiya password se login karta hai. Email optional hai. Password unhe khud batayein. Login link: More screen par Member app link.']);
// Added: toasts and inline messages that stayed English in Hinglish mode.
Object.assign(P,{
 'Add a member first.':'Pehle member jodein.',
 'Allow pop-ups to print the QR':'QR print karne ke liye pop-up ki anumati dein',
 'Copied':'Copy ho gaya',
 'Copy is not allowed on this phone':'Is phone par copy ki anumati nahi hai',
 'Corrected':'Theek kar diya',
 'Deleted':'Delete ho gaya',
 'Gym added':'Gym jud gaya',
 'Location is blocked on this phone. Use the gym QR code instead.':'Is phone par location band hai. Gym ka QR code use karein.',
 'Location is not available. Use the QR code.':'Location available nahi hai. QR code use karein.',
 'Marked not received':'Nahi mila mark kiya',
 'Marked paid':'Chuka diya mark kiya',
 'Money received? Tap to confirm':'Paisa mila? Confirm karne ke liye dabayein',
 'Number saved':'Number save ho gaya',
 'Password changed':'Password badal gaya',
 'Password set. Tell the owner.':'Password set ho gaya. Owner ko bata dein.',
 'Payment confirmed':'Payment confirm ho gaya',
 'Payment recorded':'Payment darj ho gaya',
 'Refund request sent to the owner':'Refund ki request owner ko chali gayi',
 'Rolled back':'Purani halat me wapas',
 'Select the code and copy it':'Code select karke copy karein',
 'Sent to support':'Support ko bhej diya',
 'The two new passwords are not the same':'Dono naye password ek jaise nahi hain',
 'The two passwords are not the same':'Dono password ek jaise nahi hain',
 'Two-factor login is off':'Two-factor login band hai',
 'Two-factor login is on':'Two-factor login chalu hai',
 'Write a title and a message':'Vishay aur sandesh likhein',
 'Gym not found':'Gym nahi mila',
 'Not an encrypted SPX backup':'Ye encrypted SPX backup nahi hai',
 'One of the values is not valid':'Ek value sahi nahi hai',
 'Something went wrong. Please try again.':'Kuch galat ho gaya. Dobara koshish karein.',
 'Wrong backup key or damaged file':'Backup key galat hai ya file kharab hai',
 'You do not have permission for this':'Aapke paas iski anumati nahi hai',
 'Bad base32':'Code galat hai',
 'Resume':'Chalu karein',
 'Pending amount filled in. You can change it.':'Baaki rakam bhar di hai. Aap badal sakte hain.',
 'Custom monthly fee filled in. You can change it.':'Aapki apni monthly fee bhar di hai. Aap badal sakte hain.',
 'scanned again within 60 seconds, ignored':'Ek minute ke andar dobara scan hua, ignore kiya',
 'already checked in':'Pehle se check-in hai',
 'no open visit':'Koi khula check-in nahi hai',
 'Plan price filled in. You can change it.':'Plan ki keemat bhar di hai. Aap badal sakte hain.'
});
RX.unshift([/^Read as: (.+)$/,'Aise padha: $1'],[/^Renewed until (.+)$/,'$1 tak renew ho gaya'],[/^Saved as version (.+)$/,'Version $1 ke roop me save hua'],[/^Saved\. Receipt (.+)$/,'Save ho gaya. Raseed $1'],[/^Sent to (.+)$/,'$1 ko bhej diya'],[/^Member saved, photo failed: (.+)$/,'Member save ho gaya, photo nahi lagi: $1'],[/^Invoice (.+)$/,'Invoice $1'],[/^Pin set \(lagbhag /,'Pin set (lagbhag ']);
let busy=false;
function apply(root){ if(localStorage.getItem('lang')!=='hi'||busy) return; busy=true;
  try{ const w=document.createTreeWalker(root||document.body,NodeFilter.SHOW_TEXT,{acceptNode:n=>{const e=n.parentElement; return e&&!['SCRIPT','STYLE','TEXTAREA','INPUT'].includes(e.tagName)?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_REJECT}}); const nodes=[]; let n; while(n=w.nextNode()) nodes.push(n);
    for(const t of nodes){ const r=tr(t.nodeValue); if(r!==null&&r!==t.nodeValue) t.nodeValue=r; }
    (root||document).querySelectorAll&&(root||document).querySelectorAll('[placeholder]').forEach(e=>{ const r=P['PH:'+e.placeholder]; if(r) e.placeholder=r; });
    (root||document).querySelectorAll&&(root||document).querySelectorAll('option').forEach(o=>{ const r=tr(o.textContent); if(r!==null&&r!==o.textContent) o.textContent=r; });
  }finally{ busy=false; } }
window.spxHinglish={apply,tr};
new MutationObserver(()=>apply()).observe(document.documentElement,{childList:true,subtree:true,characterData:true});
document.addEventListener('DOMContentLoaded',()=>apply());
})();
