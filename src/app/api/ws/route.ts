import { connection } from 'next/server';
import { upgradeWebSocket, type WebSocketData } from '@vercel/functions';

export async function GET() {
  await connection();
  return upgradeWebSocket((ws) => {
    ws.send(JSON.stringify({ hello: true, t: Date.now() }));
    ws.on('message', (data: WebSocketData) => {
      ws.send(data);
    });
  });
}
