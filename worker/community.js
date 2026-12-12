const hex = bytes => Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,'0')).join('');
const hash = async text => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
function check(ok, message = 'Invalid request.', status = 400) {
  if (!ok) throw Response.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function mail(env, email, subject, text) {
  const result = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [email], subject, text })
  });
  if (!result.ok) throw new Error('Mail delivery failed: ' + result.status);
}

export async function handle(request, env, ctx, essays) {
  try {
    return await route(request, env, ctx, essays);
  } catch (error) {
    if (error instanceof Response) return error;
    console.error('Community request failed', error.name);
    return Response.json({ error: 'Service temporarily unavailable. Please try again later.' }, { status: 500 });
  }
}

async function route(request, env, ctx, essays) {
  const url = new URL(request.url);
  const action = url.pathname.slice(5);
  const sql = (query, ...params) => {
    const statement = env.DB.prepare(query);
    return params.length ? statement.bind(...params) : statement;
  };
  const rows = async (...args) => (await sql(...args).all()).results;
  const headers = new Headers({ 'Cache-Control': 'private, no-store' });
  const json = data => Response.json(data, { headers });
  const cookie = name => (request.headers.get('Cookie') || '').split(/;\s*/).find(s => s.startsWith(name+'='))?.slice(name.length+1);
  const set = (name, value, age) => headers.append('Set-Cookie',
    name+'='+value+'; Path=/api/; HttpOnly; SameSite=Strict; Max-Age='+age+(url.protocol==='https:'?'; Secure':''));

  if (request.method === 'GET' && /^photo\/\d+$/.test(action)) {
    const photo = await sql('SELECT jpeg FROM photos WHERE id=?', Number(action.split('/')[1])).first();
    check(photo, 'Image not found.', 404);
    headers.set('Content-Type','image/jpeg');
    headers.set('X-Content-Type-Options','nosniff');
    headers.set('Content-Security-Policy',"default-src 'none'; sandbox");
    return new Response(new Uint8Array(photo.jpeg), { headers });
  }

  check(request.method === 'POST' && request.headers.get('Origin') === url.origin &&
    request.headers.get('Content-Type') === 'application/json', 'Invalid request origin.', 403);
  const stream = request.body?.getReader();
  check(stream);
  const decoder = new TextDecoder();
  let size = 0, raw = '';
  while (true) {
    const { done, value } = await stream.read();
    if (done) break;
    size += value.byteLength;
    check(size <= 800000, 'Request too large.', 413);
    raw += decoder.decode(value, {stream:true});
  }
  let data;
  try { data = JSON.parse(raw + decoder.decode()); }
  catch { check(false); }
  check(data && typeof data === 'object');
  const { path, id } = data;
  const now = Math.floor(Date.now()/1000);
  async function limit(key, count, seconds) {
    const bucket = await hash(key + ':' + Math.floor(now/seconds));
    const result = await sql('INSERT INTO limits VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET hits=hits+1 RETURNING hits', bucket, now+seconds).first();
    check(result.hits <= count, 'Too many requests. Please try again later.', 429);
    if (Math.random()<0.05) await sql('DELETE FROM limits WHERE expires<?',now).run();
  }
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const secret = env.ADMIN_SECRET;
  const configured = secret?.length >= 32;
  const expires = Number(cookie('owner')?.split('.')[0]);
  const signature = time => hash('owner:'+time+':'+secret);
  const owner = !!configured && expires > now && cookie('owner') === expires+'.'+await signature(expires);
  if (action === 'login') {
    await limit('login'+ip, 8, 600);
    check(configured && typeof data.key === 'string' && await hash(data.key) === await hash(secret), '管理密钥无效', 403);
    const time = now + 28800;
    set('owner',time+'.'+await signature(time),28800);
    return json({});
  }
  if (action === 'logout') {
    set('owner','',0);
    return json({});
  }
  if (action === 'subscription') {
    check(typeof data.token === 'string' && data.token.length === 36);
    const updated = await sql(data.confirm === true
      ? 'UPDATE comments SET confirmed=1 WHERE token=? RETURNING id'
      : 'UPDATE comments SET email=NULL,token=NULL,confirmed=0 WHERE token=? RETURNING id', data.token).first();
    check(updated,'This link is no longer valid.');
    return json({});
  }
  if (action === 'dashboard' || action === 'moderate') {
    check(owner,'请先登录',401);
    if (action === 'moderate') {
      check(Number.isSafeInteger(id));
      const item = await sql('SELECT visitor,author FROM comments WHERE id=?',id).first();
      check(item);
      switch (data.operation) {
        case 'pin': await sql('UPDATE comments SET pinned=1-pinned WHERE id=? AND deleted=0',id).run(); break;
        case 'ban': check(!item.author); await sql('INSERT OR IGNORE INTO bans VALUES(?)',item.visitor).run(); break;
        case 'allow': await sql('DELETE FROM bans WHERE visitor=?',item.visitor).run(); break;
        case 'delete':
          await env.DB.batch([
            sql("UPDATE comments SET body='',deleted=1,pinned=0,email=NULL,token=NULL,confirmed=0 WHERE id=?",id),
            sql('DELETE FROM photos WHERE id=?',id),
            sql('DELETE FROM votes WHERE target=?',id)
          ]);
          break;
        default: check(false);
      }
      return json({});
    }
    const totals = await sql('SELECT (SELECT coalesce(sum(views),0) FROM visits) pv,(SELECT count(*) FROM visitors) uv,(SELECT count(*) FROM comments WHERE deleted=0) comments').first();
    const stats = await rows(`SELECT path,views,(SELECT count(*) FROM comments c WHERE c.path=v.path AND deleted=0) comments,
      (SELECT count(*) FROM votes WHERE path=v.path AND target=0 AND value=1) likes,
      (SELECT count(*) FROM votes WHERE path=v.path AND target=0 AND value=-1) dislikes FROM visits v ORDER BY views DESC`);
    const comments = await rows(`SELECT id,path,body,author,pinned,deleted,created,b.visitor IS NOT NULL banned,
      EXISTS(SELECT 1 FROM photos WHERE id=c.id) photo FROM comments c LEFT JOIN bans b ON b.visitor=c.visitor
      WHERE deleted=0 OR b.visitor IS NOT NULL ORDER BY id DESC LIMIT 51 OFFSET ?`,Math.max(0,Number(data.offset)||0));
    return json({ totals, stats, comments, essays });
  }

  const essay = essays.find(post => post.path === path);
  check(essay || (action === 'visit' && ['/', '/about/', '/blog/'].includes(path)), 'Page not found.',404);
  let key = cookie('reader');
  if (!/^[a-f0-9-]{36}$/.test(key || '')) {
    check(action === 'visit','Enable cookies and refresh the page.');
    key = crypto.randomUUID();
    set('reader',key,31536000);
  }
  const visitor = await hash(key);
  const site = env.SITE_URL || 'https://blackhong.com';
  const mailing = !!(env.MAIL_FROM && env.RESEND_API_KEY);
  if (action === 'visit') {
    await env.DB.batch([
      sql('INSERT OR IGNORE INTO visitors VALUES(?)',visitor),
      sql('INSERT INTO visits VALUES(?,1) ON CONFLICT(path) DO UPDATE SET views=views+1',path)
    ]);
    if (!essay) return json({});
  }
  if (action === 'vote' || action === 'comment') {
    check(owner || !await sql('SELECT 1 FROM bans WHERE visitor=?',visitor).first(),'This browser is blocked from commenting and voting.',403);
    check(Number.isSafeInteger(id) && id>=0);
    const parent = id && await sql('SELECT visitor,email,confirmed,token FROM comments WHERE path=? AND id=? AND deleted=0',path,id).first();
    check(!id || parent,'This comment has been deleted.',404);
    if (action === 'vote') {
      await limit('vote'+ip,100,60);
      check([-1,0,1].includes(data.value));
      if (!data.value) await sql('DELETE FROM votes WHERE path=? AND target=? AND visitor=?',path,id,visitor).run();
      else await sql('INSERT INTO votes VALUES(?,?,?,?) ON CONFLICT(path,target,visitor) DO UPDATE SET value=excluded.value',path,id,visitor,data.value).run();
      return json({});
    }
    await limit('post'+ip,8,60);
    const { body, photo, email } = data;
    check(typeof body==='string' && body.trim() && body.length<=4000,'Enter a comment between 1 and 4,000 characters.');
    let jpeg;
    if (photo) {
      check(typeof photo==='string' && photo.length<=700000 && /^\/9j\/[A-Za-z0-9+/]+=*$/.test(photo),'Unsupported image format or size.');
      jpeg = Uint8Array.from(atob(photo),char=>char.charCodeAt(0));
      check(jpeg.length<=512000 && jpeg.at(-2)===255 && jpeg.at(-1)===217,'Invalid image.');
      await limit('photo'+ip,15,3600);
    }
    const token = email ? crypto.randomUUID() : null;
    if (email) {
      check(mailing && typeof email==='string' && email.length<=254 && /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email),'Check your email address.');
      await limit('mail'+email.toLowerCase(),3,3600);
    }
    const writes = [sql('INSERT INTO comments(path,visitor,author,parent,body,email,token) VALUES(?,?,?,?,?,?,?) RETURNING id',
      path,visitor,Number(owner),id||null,body.trim(),email||null,token)];
    // D1 executes a batch in one transaction. The new AUTOINCREMENT id is the highest.
    if (jpeg) writes.push(sql('INSERT INTO photos SELECT max(id),? FROM comments',jpeg.buffer));
    const [{results}] = await env.DB.batch(writes);
    const created = results[0].id;
    const link = token => site+'/subscription/#'+token;
    if (mailing && parent?.confirmed && visitor!==parent.visitor) {
      ctx.waitUntil(mail(env,parent.email,'BLACKHONG · Someone replied to your comment',
        'View reply '+site+path+'#comment-'+created+'\n\nUnsubscribe '+link(parent.token))
        .catch(() => console.error('Reply mail failed')));
    }
    let notice = 'Comment posted.';
    if (email) {
      try {
        await mail(env,email,'BLACKHONG · Confirm reply notifications','Follow this link to get email notifications for replies to your comment. If you didn’t request this, ignore this email.\n'+link(token));
        notice = 'Comment posted. Check your email to confirm reply notifications.';
      } catch {
        notice = 'Comment posted, but the confirmation email could not be sent.';
      }
    }
    return json({ created, notice });
  }
  check(['visit','read'].includes(action));
  const comments = await rows(`SELECT id,parent,author,created,pinned,deleted,body,
    EXISTS(SELECT 1 FROM photos WHERE id=c.id) photo FROM comments c WHERE path=? ORDER BY id`,path);
  const votes = await rows(`SELECT target,sum(value=1) likes,sum(value=-1) dislikes,
    sum(CASE WHEN visitor=? THEN value ELSE 0 END) mine FROM votes WHERE path=? GROUP BY target`,visitor,path);
  const views = (await sql('SELECT views FROM visits WHERE path=?',path).first())?.views || 0;
  return json({ views, votes, comments, owner, mailing });
}
