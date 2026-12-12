import { getCollection } from 'astro:content';

export async function GET() {
  const posts = await getCollection('blog');
  return Response.json(posts.map(({ id, data }) => ({
    path: `/blog/${id}/`, title: data.title
  })));
}
