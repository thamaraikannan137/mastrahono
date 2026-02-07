import 'dotenv/config';

import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import {
  type HonoBindings,
  type HonoVariables,
  MastraServer
} from '@mastra/hono';
import { mastra } from './mastra/index.js';
import { PostgresService } from './mastra/services/postgres-service.js';



const app = new Hono<{ Bindings: HonoBindings; Variables: HonoVariables }>();

// Middleware before init
app.use('*', async (c, next) => {
  console.log(`test:${c.req.method} ${c.req.url}`);
  await next();
}); 

const server = new MastraServer({ app, mastra });

await server.init();

app.get('/', (c) => {
  return c.text('Hello Hono!')
})

app.post("/api/:index_id/documents", async (c) => {
  const index_id = c.req.param('index_id');
  const postgresService = new PostgresService();
  await postgresService.initialize();
  const documents = await postgresService.getDocuments(index_id);
  return c.json({ documents }, 200);
})

serve({
  fetch: app.fetch,
  port: 3000
}, (info) => {
  console.log(`Server is running on http://localhost:${info.port}`)
})