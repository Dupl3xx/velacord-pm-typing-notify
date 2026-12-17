// Run the compiled core module inside the distributed component against an
// in-memory Phoenix fixture. Import signatures follow the pinned Velacord WIT.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import test from 'node:test';

const file = readFileSync(process.argv[2] ?? new URL('pm-typing-notify.wasm', import.meta.url));
assert.deepEqual([...file.subarray(0,8)], [0,97,115,109,13,0,1,0]);
function findPlugin() {
    for (let i=8; i < file.length;) {
        const id=file[i++];
        let length=0, shift=0, b;
        do {
            b=file[i++];
            length |= (b & 127) << shift;
            shift += 7;
        } while (b & 128);
        if (id===1) {
            const m = new WebAssembly.Module(file.subarray(i,i+length));
            if (WebAssembly.Module.exports(m).some(e=>e.name.endsWith('#on-event'))) return m;
        }
        i += length;
    }
    throw Error('Plugin module not found');
}
const mod = findPlugin();
const key = n => String(n).padStart(20,'0');
const avatar = 'ab'.repeat(16);
const anna = 1234567890123456789n;
function fixture(t,lang='cs') {
    const db = new DatabaseSync(':memory:');
    t.after(()=>db.close());
    for (const table of ['users','relationships','channels'])
        db.exec('CREATE TABLE '+table+' (k TEXT PRIMARY KEY, v BLOB)');
    function put(table, k, obj) {
        db.prepare('INSERT OR REPLACE INTO '+table+' VALUES (?,?)').run(k,Buffer.from(JSON.stringify(obj)));
    }
    put('users',key(anna),{global_name:'Anička',username:'anna',avatar});
    put('users',key(8),{username:'Jirka'});
    put('users',key(9),{username:'Jan'});
    put('users',key(10),{username:'Iva'});
    put('relationships',key(9),{type:2});
    put('relationships',key(10),{type:1,user_ignored:true});
    for (const [id,type] of [[11,1],[12,3],[13,0]]) put('channels',key(0)+':'+key(id),{type});
    const state = {user:anna, channel:11, me:7, guild:null, selected:15, focus:true,
        groups:true, cooldown:60, clock:100000, banners:[], reads:0, put, sound:false, plays:0};
    let wasm, context=0, subscribed, defined, finished;
    const mem=()=>Buffer.from(wasm.memory.buffer);
    const read=(p,n)=>mem().toString('utf8',p,p+n);
    const ptr=(p)=>mem().readUInt32LE(p);
    const word=(p,v)=>mem().writeUInt32LE(v,p);
    const alloc=(n,align=1)=>wasm.cabi_realloc(0,0,align,n);
    function string(s) {
        const bytes=Buffer.from(s), p=alloc(bytes.length);
        bytes.copy(mem(),p);
        return [p,bytes.length];
    }
    function pair(p,[addr,n]) { word(p,addr); word(p+4,n); }
    function id(p,n) {
        mem()[p]=Number(n!=null);
        if(n!=null) mem().writeBigUInt64LE(BigInt(n),p+8);
    }
    function banner(p,n,has,q,z,sticky,url,len) {
        assert.equal(sticky,0);
        state.banners.push([read(p,n),has?read(q,z):null,url?read(url,len):null]);
    }
    function sql(p,n,args,count,out) {
        state.reads++;
        assert.equal(count,2);
        const params = [0,1].map(i=>read(ptr(args+i*8),ptr(args+i*8+4)));
        const query = db.prepare(read(p,n));
        query.setReturnArrays(true);
        const rows=query.all({'1':params[0],'2':params[1]});
        state.duringRead?.();
        if (state.error) {
            mem()[out]=1;
            pair(out+4,string('busy'));
            return 2;
        }
        mem()[out]=0;
        pair(out+4,[4,0]); // columns are not consumed by the plugin
        const base=rows.length?alloc(rows.length*8,4):4;
        pair(out+12,[base,rows.length]);
        for (const [index,row] of rows.entries()) {
            const cells=alloc(row.length*16,8);
            pair(base+index*8,[cells,row.length]);
            row.forEach((value,i)=>{
                const at=cells+i*16;
                if(value===null) mem()[at]=0;
                else if(typeof value==='number') {
                    mem()[at]=1;
                    mem().writeBigInt64LE(BigInt(value),at+8);
                } else {
                    mem()[at]=3;
                    pair(at+8,string(value));
                }
            });
        }
        return 2; // asynchronous import completed immediately
    }
    const host={
        '[context-get-0]':()=>context, '[context-set-0]':v=>{context=v;},
        '[waitable-set-new]':()=>1, '[waitable-set-drop]':()=>{}, '[waitable-set-poll]':()=>0,
        define:(_p,n)=>{defined=n;},
        subscribe:(tag,p,n,...rest)=>{
            subscribed=[tag,read(p,n)];
            const out=rest.at(-1);
            mem()[out]=0;
            word(out+4,42);
        },
        'current-user':p=>id(p,state.me),
        'current-place':p=>{id(p,state.selected);id(p+16,null);},
        'window-focused':p=>{mem()[p]=1;mem()[p+1]=Number(state.focus);},
        '[method]payload.guild':(_,p)=>id(p,state.guild),
        '[method]payload.channel':(_,p)=>id(p,state.channel),
        '[method]payload.json':()=>3,
        '[method]value.get':(_,p,n,out)=>{
            assert.equal(read(p,n),'user_id');
            mem()[out]=Number(state.user!=null);
            word(out+4,4);
        },
        '[method]value.unsigned':(_,p)=>id(p,state.user),
        now:()=>BigInt(state.clock),
        '[async-lower]sql':sql,
        '[async-lower]play':(kind,p,n,volume,out)=>{
            assert.equal(kind,0);
            assert.equal(read(p,4),'RIFF');
            assert.equal(read(p+8,4),'WAVE');
            assert.equal(ptr(p+40),n-44);
            assert.ok(n>9000 && n<12000 && volume>0 && volume<25);
            assert.ok(mem().subarray(p+44,p+n).some(b=>b!==0));
            state.plays++;
            mem()[out]=Number(!!state.audioError);
            mem()[out+1]=1;
            return 2;
        },
        write:()=>{},
        notify:banner,'notify-picture':banner,
        get:(p,n,out)=>{
            switch(read(p,n)){
                case 'language': mem()[out]=1; pair(out+8,string(lang));break;
                case 'includeGroups': mem()[out]=0; mem()[out+8]=Number(state.groups);break;
                case 'backgroundSound': mem()[out]=0; mem()[out+8]=Number(state.sound);break;
                case 'cooldown': mem()[out]=2; mem().writeDoubleLE(state.cooldown,out+8);break;
                default: assert.fail('unknown setting');
            }
        },
    };
    const imports={};
    for (const {module,name} of WebAssembly.Module.imports(mod)){
        assert.match(module,/^(\[export\])?(\$root|velacord:plugin\/(audio|json|stores|host|log|gateway|system|ui|settings|[a-z-]+-handler|lifecycle)@0\.1\.0)$/);
        const fn = name.startsWith('[resource-drop]') ? ()=>{} :
            name.startsWith('[task-return]') ? (err)=>{finished=name;assert.ok(!err,'plugin initialization failed');} :
            host[name] ?? (()=>assert.fail('unexpected import '+name));
        (imports[module]??={})[name]=fn;
    }
    wasm=new WebAssembly.Instance(mod,imports).exports;
    function run(name,...args) {
        finished=null;
        const fn=Object.keys(wasm).find(k=>k.startsWith('[async-lift]')&&k.endsWith('#'+name));
        wasm[fn](...args);
        assert.equal(finished,'[task-return]'+name);
    }
    run('init');
    assert.deepEqual(subscribed,[1,'TYPING_START']);
    assert.equal(defined,5);
    state.type=(extra={})=>{Object.assign(state,extra);run('on-event',1,5);};
    state.press=()=>run('on-press',...string('test'));
    state.switchTo=me=>{state.me=me;run('switched',BigInt(me));};
    return state;
}
test('DM, avatar and Czech text',t=>{
    const f=fixture(t);
    f.type();
    assert.deepEqual(f.banners,[['Anička','právě ti píše zprávu…','https://cdn.discordapp.com/avatars/'+anna+'/'+avatar+'.png?size=128']]);
});
for (const [label,props] of [
    ['own typing',{user:7}], ['no account',{me:null}], ['missing user',{user:null}],
    ['no channel',{channel:null}], ['server',{guild:22}], ['invalid channel',{channel:0}],
    ['focused chat',{selected:11}],
]) test(label+' skipped before cache lookup', t=>{
    const f=fixture(t);
    f.type(props);
    assert.deepEqual([f.banners.length,f.reads],[0,0]);
});

for (const [label,props] of [
    ['blocked',{user:9}], ['ignored',{user:10}], ['not a DM',{channel:13}],
    ['missing channel',{channel:19}], ['missing person',{user:33}],
    ['group opted out',{channel:12,groups:false}],
    ['focus changed during read',{duringRead(){this.selected=11;}}],
    ['account changed during read',{duringRead(){this.me=35;}}],
    ['stale result',{duringRead(){this.clock+=10001;}}],
]) test(label,t=>{
    const f=fixture(t);
    f.type(props);
    assert.deepEqual([f.banners.length,f.reads],[0,1]);
});

test('same chat in background',t=>{
    const f=fixture(t);
    f.type({selected:11,focus:false});
    assert.equal(f.banners.length,1);
    assert.equal(f.plays,0);
});
test('optional sound plays only in background, once per cooldown',t=>{
    const f=fixture(t);
    f.type({sound:true});
    assert.equal(f.plays,0);
    f.type({focus:false,user:8});
    f.type();
    f.type({user:9});
    assert.equal(f.plays,1);
});
test('test button can preview the tone in foreground',t=>{
    const f=fixture(t);
    f.sound=true;
    f.press();
    assert.equal(f.plays,1);
    assert.equal(f.banners.length,1);
});
test('audio unavailable does not drop the visual notification',t=>{
    const f=fixture(t);
    f.type({focus:false,sound:true,audioError:true});
    assert.equal(f.plays,1);
    assert.equal(f.banners.length,1);
});
test('group toggles apply immediately',t=>{
    const f=fixture(t);
    f.type({channel:12,groups:false});
    f.type({groups:true});
    assert.equal(f.banners.length,1);
});
test('per person across chats, including the 60 second boundary',t=>{
    const f=fixture(t);
    f.type();
    f.type({channel:12,clock:159999});
    f.type({user:8});
    f.type({user:anna,clock:160000});
    assert.equal(f.reads,3);
    assert.deepEqual(f.banners.map(b=>b[0]),['Anička','Jirka','Anička']);
    assert.equal(f.banners[1][2],null);
});
test('no cooldown when zero',t=>{
    const f=fixture(t);
    f.type({cooldown:0});
    f.type();
    assert.equal(f.banners.length,2);
});
test('changed cooldown, clock rollback and account reset',t=>{
    const f=fixture(t);
    f.type();
    f.type({cooldown:10,clock:110000});
    f.type({clock:80000});
    f.switchTo(42);
    f.type();
    assert.equal(f.banners.length,4);
});
test('invalid delay uses default',t=>{
    const f=fixture(t);
    f.type({cooldown:-1});
    f.type({cooldown:NaN,clock:159999});
    f.type({clock:160000});
    assert.equal(f.banners.length,2);
});
test('unknown user does not burn cooldown, blank display name falls back',t=>{
    const f=fixture(t);
    f.type({user:33});
    f.put('users',key(33),{global_name:'  ',username:'Karel',avatar:'../malformed'});
    f.type();
    assert.deepEqual(f.banners,[['Karel','právě ti píše zprávu…',null]]);
});
test('busy cache fails closed and retries next event',t=>{
    const f=fixture(t);
    f.type({error:true});
    assert.equal(f.banners.length,0);
    f.type({error:false});
    assert.equal(f.banners.length,1);
});
test('string relationship flags, friendship and animated avatar',t=>{
    const f=fixture(t);
    f.put('relationships',key(anna),{type:'2'});
    f.type();
    f.put('relationships',key(anna),{type:1,user_ignored:'true'});
    f.type();
    assert.equal(f.banners.length,0);
    f.put('relationships',key(anna),{type:1,user_ignored:false});
    f.put('users',key(anna),{global_name:'Anna',avatar:'a_'+avatar});
    f.type();
    assert.match(f.banners[0][2],/\/a_ab.*\.png/);
});
test('test button works locally, independently of the notification limit',t=>{
    const f=fixture(t);
    f.press();
    assert.equal(f.reads,0);
    assert.match(f.banners[0][0],/zkouška/);
    f.type();
    assert.equal(f.banners.length,2);
});
test('burst of 500 events for one person does not repeat lookups',t=>{
    const f=fixture(t);
    for(let i=0;i<500;i++)f.type();
    assert.deepEqual([f.reads,f.banners.length],[1,1]);
});


for(const [lang,expected,preview] of [["en","is typing a message…","Preview"],["cs","právě ti píše zprávu…","zkouška"],["sk","práve ti píše správu…","ukážka"],["de","schreibt dir gerade eine Nachricht…","Vorschau"],["pl","właśnie pisze do Ciebie wiadomość…","Podgląd"],["fr","est en train de vous écrire…","Aperçu"],["es","te está escribiendo…","Vista previa"],["pt-BR","está digitando uma mensagem para você…","Prévia"],["uk","пише тобі повідомлення…","Приклад"],["ru","пишет тебе сообщение…","Пример"],["xx","is typing a message…","Preview"]]) test('language '+lang,t=>{
 const f=fixture(t,lang);
 f.type();
 f.press();
 assert.equal(f.banners[0][1],expected);
 assert.equal(f.banners[1][0],'PMTypingNotify · '+preview);
});
