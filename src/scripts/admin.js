import { api, button, element, photoLink } from './api.js';

const get = selector => document.querySelector(selector);
let offset = 0;
function showError(error) {
  get('#status').textContent = error.message;
  if (error.status === 401) {
    get('#dashboard').hidden = true;
    get('#login').hidden = false;
    get('#list').replaceChildren();
    get('#metrics').textContent = '';
    get('#stats').replaceChildren();
  }
}
async function refresh() {
  try {
    const { totals, stats, comments, essays } = await api('dashboard',{ offset });
    const title = path => essays.find(post=>post.path===path)?.title || path;
    get('#login').hidden = true;
    get('#dashboard').hidden = false;
    get('#status').textContent = '';
    get('#metrics').textContent = totals.pv+' 次浏览　'+totals.uv+' 位独立访客（按浏览器）　'+totals.comments+' 条评论';
    const statsList = get('#stats');
    statsList.replaceChildren();
    for (const row of stats) {
      const line = element('div', null,'bar');
      const link = element('a',title(row.path));
      link.href = row.path;
      line.append(link, element('span',null,'grow'), row.views+' 浏览');
      if (row.path.startsWith('/blog/') && row.path!=='/blog/') {
        line.append(row.likes+' 赞',row.dislikes+' 踩',row.comments+' 评论');
      }
      statsList.append(line);
    }
    get('#prev').disabled = !offset;
    get('#next').disabled = comments.length<=50;
    const list = get('#list');
    list.replaceChildren();
    for (const item of comments.slice(0,50)) {
      const card = element('div',null,'comment');
      const link = element('a',title(item.path)+' · #'+item.id);
      link.href = item.path+'#comment-'+item.id;
      card.append(link,item.author?' · 博主':' · 匿名读者', ' · '+new Date(item.created*1000).toLocaleString('zh-CN'),
        element('div',item.deleted?'已删除':item.body,'message'));
      if (item.photo) card.append(photoLink(item.id));
      const bar = element('div',null,'bar');
      function action(label,operation) {
        bar.append(button(label,async () => {
          if (['delete','ban'].includes(operation) && !confirm('确定'+label+'？')) return;
          try {
            await api('moderate',{ id:item.id, operation });
            await refresh();
          } catch (error) { showError(error); }
        }));
      }
      if (!item.deleted) {
        action(item.pinned?'取消置顶':'置顶','pin');
        action('删除评论及配图','delete');
      }
      if (!item.author) action(item.banned?'解除封禁':'封禁此浏览器',item.banned?'allow':'ban');
      card.append(bar);
      list.append(card);
    }
  } catch (error) { showError(error); }
}
get('#login').onsubmit = async event => {
  event.preventDefault();
  const input = get('#login input');
  try {
    await api('login',{ key: input.value });
    input.value = '';
    await refresh();
  } catch (error) { showError(error); }
};
get('#logout').onclick = async () => {
  try { await api('logout'); location.reload(); } catch (error) { showError(error); }
};
get('#refresh').onclick = refresh;
get('#prev').onclick = () => { offset = Math.max(0,offset-50); refresh(); };
get('#next').onclick = () => { offset += 50; refresh(); };
refresh();
