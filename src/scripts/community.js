import { api, button, element, photoLink } from './api.js';
import { markdown } from './markdown.js';

const get = selector => document.querySelector('#discussion ' + selector);
const path = location.pathname.replace(/\/?$/, '/');
const link = location.origin + path;
const request = (action, data) => api(action, { path, ...data });
const form = get('form');
const input = get('textarea');
const threads = get('#threads');
const reply = get('#replying');
const notice = text => { get('#notice').textContent = text; };
const save = get('#save');
const savedKey = 'saved:' + path;
function syncSave() {
  const saved = !!localStorage.getItem(savedKey);
  save.setAttribute('aria-pressed', saved);
  save.querySelector('span').textContent = saved ? '已收藏' : '收藏';
}
window.addEventListener('pageshow', syncSave);
window.addEventListener('storage', syncSave);
save.onclick = () => {
  try {
    if (localStorage.getItem(savedKey)) localStorage.removeItem(savedKey);
    else localStorage.setItem(savedKey, '1');
    syncSave();
    notice(localStorage.getItem(savedKey) ? '已保存到「Blog → 我的收藏」' : '已取消收藏');
  } catch { notice('浏览器未允许本地存储'); }
};
async function copy() {
  try {
    await navigator.clipboard.writeText(link);
    notice('文章链接已复制');
  } catch { window.prompt('复制文章链接',link); }
}
get('#copy-post').onclick = copy;
get('#share-post').onclick = async () => {
  if (!navigator.share) return copy();
  try { await navigator.share({ title: document.title, url: link }); }
  catch (error) { if (error.name !== 'AbortError') await copy(); }
};

let state, hot = false, parent = 0, photo, preview;
function setReply(id) {
  parent = id;
  reply.hidden = !id;
  reply.querySelector('span').textContent = '回复 #' + id;
  if (preview) togglePreview();
  input.focus();
}
reply.querySelector('button').onclick = () => setReply(0);
function togglePreview() {
  if (preview) {
    preview.remove();
    preview = null;
  } else {
    preview = markdown(input.value || '还没有内容');
    input.after(preview);
  }
  input.hidden = !!preview;
  get('#preview-toggle').textContent = preview ? '编辑' : '预览';
}
get('#preview-toggle').onclick = togglePreview;
const file = get('[type=file]');
const submit = get('[type=submit]');
get('#attach').onclick = () => file.click();
function clearPhoto() {
  photo = undefined;
  file.value = '';
  get('#attachment').hidden = true;
  get('#attachment img').removeAttribute('src');
}
get('#attachment button').onclick = clearPhoto;
file.onchange = async () => {
  const source = file.files[0];
  if (!source) return;
  clearPhoto();
  submit.disabled = get('#attach').disabled = true;
  try {
    if (source.size>10000000 || !/^image\/(jpeg|webp|png)$/.test(source.type)) throw Error();
    const image = await createImageBitmap(source);
    const canvas = document.createElement('canvas');
    const ratio = Math.min(1,1200/Math.max(image.width,image.height));
    canvas.width = Math.max(1, Math.round(image.width*ratio));
    canvas.height = Math.max(1, Math.round(image.height*ratio));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(image,0,0,canvas.width,canvas.height);
    image.close();
    const src = canvas.toDataURL('image/jpeg',.76);
    if (src.length > 680000) throw Error();
    photo = src.split(',')[1];
    get('#attachment img').src = src;
    get('#attachment').hidden = false;
    notice('');
  } catch { notice('请选用较小的 JPG、PNG 或 WebP 图片（原图最多 10 MB，压缩后最多 500 KB）'); }
  finally { submit.disabled = get('#attach').disabled = false; }
};
form.onsubmit = async event => {
  event.preventDefault();
  if (!input.value.trim() || submit.disabled) return;
  submit.disabled = true;
  try {
    const result = await request('comment', {
      id: parent, body: input.value, photo,
      email: get('#notify').open ? get('[type=email]').value.trim() : ''
    });
    form.reset();
    clearPhoto();
    setReply(0);
    notice(result.notice);
    await load('read','#comment-'+result.created);
  } catch (error) {
    if (preview) togglePreview();
    notice(error.message);
  } finally { submit.disabled = false; }
};

let voting = false;
function votesFor(id) {
  const row = element('div',null,'bar');
  const vote = state.votes.get(id);
  for (const value of [1,-1]) {
    const up = value===1;
    const active = vote?.mine === value;
    const control = button('',async () => {
      if (voting) return;
      voting = true;
      try {
        await request('vote',{ id, value: active ? 0 : value });
        await load();
      } catch (error) { window.alert(error.message); }
      finally { voting = false; }
    });
    control.title = up ? '点赞' : '点踩';
    control.setAttribute('aria-label',control.title);
    control.setAttribute('aria-pressed',active);
    control.innerHTML = '<svg aria-hidden="true"><use href="#thumb"/></svg>';
    if (!up) control.className = 'down';
    control.append(String((up ? vote?.likes : vote?.dislikes) || 0));
    row.append(control);
  }
  return row;
}

function render() {
  get('#reads').textContent = state.views.toLocaleString()+' 阅读';
  get('#post-votes').replaceChildren(votesFor(0));
  get('#count').textContent = state.comments.filter(c=>!c.deleted).length;
  form.hidden = false;
  submit.textContent = state.owner ? '以博主身份发布' : '匿名发布';
  get('#notify').hidden = !state.mailing;
  get('#hot').setAttribute('aria-pressed', hot);
  get('#new').setAttribute('aria-pressed', !hot);
  const score = id => {
    const v = state.votes.get(id);
    return v ? v.likes-v.dislikes : 0;
  };
  const items = state.comments.filter(item=>!item.deleted);
  items.sort((a,b) => b.pinned-a.pinned || (hot && score(b.id)-score(a.id)) || b.id-a.id);
  const fragment = document.createDocumentFragment();
  const byId = new Map(state.comments.map(item=>[item.id,item]));
  for (const item of items) {
    const card = element('div',null,'comment');
    card.id = 'comment-'+item.id;
    const meta = element('div',null,'bar');
    meta.append(element('strong', item.author ? 'Black · 博主' : '匿名读者'), '#'+item.id);
    if (item.pinned) meta.append(element('b','置顶'));
    meta.append(element('time',new Date(item.created*1000).toLocaleString('zh-CN',{dateStyle:'medium',timeStyle:'short'})));
    card.append(meta);
    if (item.parent) {
      const original = byId.get(item.parent);
      if (original && !original.deleted) {
        const anchor = element('a','回复 #'+original.id+' · '+original.body.slice(0,60),'context');
        anchor.href = '#comment-'+original.id;
        card.append(anchor);
      } else card.append(element('div','原评论已删除','context'));
    }
    card.append(markdown(item.body));
    if (item.photo) card.append(photoLink(item.id));
    const tools = votesFor(item.id);
    tools.append(button('回复',()=>setReply(item.id)));
    card.append(tools);
    fragment.append(card);
  }
  threads.replaceChildren(fragment);
  if (!items.length) threads.textContent = '还没有评论，来聊聊你的看法吧。';
}
get('#hot').onclick = () => { if (state) { hot = true; render(); } };
get('#new').onclick = () => { if (state) { hot = false; render(); } };
async function load(action='read', anchor='') {
  try {
    state = await request(action);
    state.votes = new Map(state.votes.map(v=>[v.target,v]));
    render();
    if (/^#comment-\d+$/.test(anchor)) document.querySelector(anchor)?.scrollIntoView({block:'center'});
  } catch (error) {
    threads.replaceChildren(error.message+' ',button('重试',()=>load(action,anchor)));
  }
}
load('visit',location.hash);
