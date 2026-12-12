export async function api(action, data = {}) {
  const response = await fetch('/api/' + action, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
  });
  const result = await response.json().catch(() => null);
  if (!result || !response.ok) {
    const error = new Error(result?.error || 'Comments and reactions are temporarily unavailable.');
    error.status = response.status;
    throw error;
  }
  return result;
}

export function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function button(text, click) {
  const node = element('button', text);
  node.type = 'button';
  node.onclick = click;
  return node;
}

export function photoLink(id) {
  const link = element('a');
  link.href = '/api/photo/' + id;
  link.target = '_blank';
  link.rel = 'noopener';
  const image = element('img');
  image.src = link.href;
  image.alt = 'Comment image';
  image.loading = 'lazy';
  link.append(image);
  return link;
}
