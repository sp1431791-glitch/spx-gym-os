import {parse,skeleton} from '../voice.js'; import assert from 'assert'; let n=0; const ok=(a,b,m)=>{assert.deepEqual(a,b,m);n++};
ok(parse('आज कितने मेंबर आए?').intent,'members_today'); ok(parse('आज का कलेक्शन बताओ').intent,'collection');
ok(parse('राहुल की प्रोफाइल खोलो').intent,'open_profile'); ok(skeleton(parse('राहुल की प्रोफाइल खोलो').name),skeleton('Rahul'));
ok(parse('नए मेंबर अमित को जोड़ने का फॉर्म खोलो').intent,'add_member_form'); ok(skeleton(parse('नए मेंबर अमित को जोड़ने का फॉर्म खोलो').name),skeleton('Amit'));
ok(parse('इस महीने कितने लोगों ने जिम छोड़ी?').intent,'left_this_month'); ok(parse('जिन लोगों की फीस बाकी है उनकी लिस्ट दिखाओ').intent,'pending_list');
ok(parse('how many members came today').intent,'members_today'); ok(parse("today's collection").intent,'collection'); ok(parse('open Rahul profile').name,'rahul');
ok(parse('राहुल को पॉज़ करो').kind,'write'); ok(parse('hello there').intent,'unknown'); ok(parse('').intent,'none');
ok(skeleton('Rahul')===skeleton('Rohit'),false);
console.log(n+' passed, 0 failed');
// Roman (Hinglish) commands, as the user will type/speak them
import {parse as P,skeleton as K} from '../voice.js'; import assert2 from 'assert'; let m=0; const eq=(a,b)=>{assert2.equal(a,b);m++};
eq(P('aaj kitne member aaye').intent,'members_today'); eq(P('aaj ka collection batao').intent,'collection');
eq(P('rahul ki profile kholo').intent,'open_profile'); eq(K(P('rahul ki profile kholo').name),K('Rahul'));
eq(P('naye member amit ko jodne ka form kholo').intent,'add_member_form'); eq(K(P('naye member amit ko jodne ka form kholo').name),K('Amit'));
eq(P('is mahine kitne logon ne gym chhodi').intent,'left_this_month'); eq(P('jin logon ki fees baki hai unki list dikhao').intent,'pending_list');
eq(P('rahul ko pause karo').kind,'write'); eq(K(P('rahul ko pause karo').name),K('Rahul'));
console.log(m+' Roman passed');
