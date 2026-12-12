import { element } from './api.js';

// A small, text-only Markdown subset. Never parse user HTML or load remote images.
function inline(node, text) {
  const pattern = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/gi;
  let index = 0;
  for (const match of text.matchAll(pattern)) {
    node.append(text.slice(index, match.index));
    const [, code, bold, italic, label, href] = match;
    const part = element(code ? 'code' : bold ? 'strong' : italic ? 'em' : 'a', code || bold || italic || label);
    if (href) {
      part.href = href;
      part.rel = 'nofollow ugc noreferrer';
      part.target = '_blank';
    }
    node.append(part);
    index = match.index + match[0].length;
  }
  node.append(text.slice(index));
}

export function markdown(text) {
  const content = element('div', null, 'message');
  let code;
  for (const line of text.split('\n')) {
    if (line.startsWith('```')) {
      if (code) code = null;
      else {
        code = element('code');
        const pre = element('pre');
        pre.append(code);
        content.append(pre);
      }
    } else if (code) code.append(line + '\n');
    else {
      const quote = line.startsWith('>');
      const block = element(quote ? 'blockquote' : 'div');
      inline(block, (quote ? line.slice(1).trimStart() : line) || '\u00a0');
      content.append(block);
    }
  }
  return content;
}
