import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { handle } from '../worker/community.js';

const origin = 'https://blog.test';
const path = '/blog/example/';
const essays = [{path}, {path:'/blog/second/'}];
const key = crypto.randomUUID();
function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('migrations/0001_community.sql','utf8'));
  const env = {
    ADMIN_SECRET: key,
    DB: {
      prepare(query) {
        const statement = db.prepare(query);
        return {
          all() { return this.bind().all(); },
          first() { return this.bind().first(); },
          bind(...params) {
            return {
              all: () => ({ results: statement.all(...params) }),
              run: () => statement.run(...params),
              first: () => statement.get(...params)
            };
          }
        };
      },
      batch: statements => statements.map(s=>s.all())
    }
  };
  function browser() {
    const jar = new Map();
    return async (action,data={},status=200,source=origin) => {
      const body = JSON.stringify({path,...data});
      const request = new Request(origin+'/api/'+action,{
        method:'POST', body, headers:{
          Origin: source, 'Content-Type':'application/json', 'Content-Length':String(Buffer.byteLength(body)),
          Cookie: Array.from(jar.values()).join('; ')
        }
      });
      const response = await handle(request,env,{ waitUntil: promise => promise },essays);
      for (const cookie of response.headers.getSetCookie()) jar.set(cookie.split('=')[0],cookie.split(';')[0]);
      const result = await response.json();
      assert.equal(response.status,status,action+': '+JSON.stringify(result));
      return result;
    };
  }
  return { env,browser };
}

test('visits, votes, isolation and permission checks',async () => {
  const {browser} = fixture();
  const a=browser(), b=browser();
  await a('visit',{},403,'https://other.test');
  await a('visit',{path:'/blog/missing/'},404);
  assert.equal((await a('visit')).views,1);
  await a('visit',{path:'/'});
  assert.equal((await b('visit')).views,2);
  await a('vote',{id:0,value:1});
  await a('vote',{id:0,value:1});
  await b('vote',{id:0,value:-1});
  assert.deepEqual((await a('read')).votes,[{target:0,likes:1,dislikes:1,mine:1}]);
  await a('vote',{id:0,value:-1});
  assert.equal((await b('read')).votes[0].dislikes,2);
  await a('vote',{id:0,value:0});
  assert.equal((await a('read')).votes[0].mine,0);
  await a('dashboard',{},401);
  await a('login',{key:'incorrect'},403);
  await a('login',{key});
  const stats = await a('dashboard');
  assert.deepEqual(stats.totals,{pv:3,uv:2,comments:0});
  assert.equal(stats.stats[0].dislikes,1);
  await a('logout');
  await a('dashboard',{},401);
});

test('photos, replies, author badge, pin, ban, delete, unban',async () => {
  const {env,browser}=fixture();
  const a=browser(), b=browser();
  await a('visit');
  await b('visit');
  await b('login',{key});
  const photo = Buffer.from([255,216,255,224,255,217]).toString('base64');
  const image = () => handle(new Request(origin+'/api/photo/1'),env,{},essays);
  await a('comment',{id:0,body:'test',photo:'bad'},400);
  await a('comment',{id:0,body:'**hello**',author:true,photo});
  assert.equal((await image()).headers.get('content-type'),'image/jpeg');
  await b('comment',{id:1,body:'reply',path:'/blog/second/'},404);
  await b('comment',{id:1,body:'reply'});
  await b('vote',{id:1,value:1});
  await a('moderate',{id:1,operation:'pin'},401);
  const moderate = operation=>b('moderate',{id:1,operation});
  await moderate('pin');
  await moderate('ban');
  await a('comment',{id:0,body:'banned'},403);
  await a('vote',{id:0,value:1},403);
  const state = await a('read');
  assert.equal(state.comments[0].author,0);
  assert.equal(state.comments[0].pinned,1);
  assert.equal(state.comments[1].author,1);
  assert.equal(state.comments[1].parent,1);
  assert.equal(state.votes[0].likes,1);
  await moderate('delete');
  assert.equal((await image()).status,404);
  assert.equal((await a('read')).comments[0].body,'');
  assert.equal((await a('read')).comments[1].body,'reply');
  await moderate('allow');
  await a('comment',{id:0,body:'allowed'});
});

test('opt-in and unsubscribe, no private data in public responses',async t => {
  const {env,browser}=fixture();
  const inbox=[];
  t.mock.method(globalThis,'fetch',async (_,options)=>{
    inbox.push(JSON.parse(options.body));
    return new Response('ok');
  });
  Object.assign(env,{SITE_URL:origin,MAIL_FROM:'blog@example.org',RESEND_API_KEY:'test'});
  const a=browser(), b=browser();
  await a('visit');
  await b('visit');
  await a('comment',{id:0,body:'notify',email:'reader@example.org'});
  const token = inbox[0].text.split('#')[1];
  assert.ok(token);
  assert.doesNotMatch(JSON.stringify(await b('read')),/token|email|visitor|example.org/);
  const reply = ()=>b('comment',{id:1,body:'reply'});
  await reply();
  assert.equal(inbox.length,1);
  await a('subscription',{token,confirm:true});
  await reply();
  assert.equal(inbox.length,2);
  assert.match(inbox[1].text,/#comment-3/);
  await a('subscription',{token,confirm:false});
  await reply();
  assert.equal(inbox.length,2);
  await a('subscription',{token,confirm:true},400);
});
