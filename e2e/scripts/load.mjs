// Carga: muita gente andando e escrevendo num escritório só. Mede quanto um passo e uma mensagem
// levam para chegar aos outros. Cria contas de verdade: use só num banco descartável.
//   node e2e/scripts/load.mjs <endereço> [pessoas=30] [segundos=30]
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { buildWalkGrid, isWalkable } from '@vo/shared';
import { io } from 'socket.io-client';

const [base, peopleArg = '30', secondsArg = '30'] = process.argv.slice(2);
const count = Number(peopleArg);
const seconds = Number(secondsArg);
if (!base || !(count >= 2 && count <= 50) || !(seconds > 0)) {
  console.error('Uso: node e2e/scripts/load.mjs <endereço> [pessoas, de 2 a 50] [segundos]');
  process.exit(1);
}

async function request(method, path, token, body) {
  const response = await fetch(new URL(`/api${path}`, base), {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body && JSON.stringify(body),
  });
  if (!response.ok)
    throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  return response.json();
}

const run = randomUUID().slice(0, 8);
const people = await Promise.all(
  Array.from({ length: count }, async (_, i) => {
    const { accessToken, user } = await request('POST', '/auth/register', null, {
      email: `carga-${run}-${i}@e2e.local`,
      password: randomUUID(),
      displayName: `Pessoa ${i + 1}`,
    });
    return { token: accessToken, id: user.id, sentAt: 0 };
  }),
);
const [owner] = people;
const [office] = await request('GET', '/offices', owner.token);
const invite = await request('POST', `/offices/${office.id}/invites`, owner.token, {
  maxUses: 100,
});
await Promise.all(
  people.slice(1).map((p) => request('POST', `/invites/${invite.token}/accept`, p.token)),
);

const byId = new Map(people.map((p) => [p.id, p]));
const times = { join: [], moveAck: [], moveSeen: [], chatSeen: [] };
const refused = new Map();
const chats = new Map();
const since = (start) => performance.now() - start;

async function emit(person, event, payload) {
  const ack = await person.socket.timeout(10_000).emitWithAck(event, payload);
  if (!ack.ok)
    refused.set(`${event} ${ack.error.code}`, (refused.get(`${event} ${ack.error.code}`) ?? 0) + 1);
  return ack;
}

let tiles = [];
await Promise.all(
  people.map(async (person) => {
    person.socket = io(base, { transports: ['websocket'], auth: { token: person.token } });
    person.socket.on('player:moved', ({ userId }) => {
      const mover = byId.get(userId);
      if (mover?.sentAt) times.moveSeen.push(since(mover.sentAt));
    });
    person.socket.on('chat:message', ({ text }) => {
      if (chats.has(text)) times.chatSeen.push(since(chats.get(text)));
    });
    await new Promise((resolve, reject) => {
      person.socket.once('connect', resolve);
      person.socket.once('connect_error', reject);
    });
    const start = performance.now();
    const { ok, data, error } = await emit(person, 'office:join', { officeId: office.id });
    if (!ok) throw new Error(`office:join: ${error.message}`);
    times.join.push(since(start));
    const { map } = data;
    const grid = buildWalkGrid(map);
    tiles = Array.from({ length: map.width * map.height }, (_, i) => ({
      x: i % map.width,
      y: Math.floor(i / map.width),
    })).filter((tile) => isWalkable(grid, tile));
  }),
);
console.log(`${count} pessoas no escritório. Andando por ${seconds} s…`);

const end = performance.now() + seconds * 1000;
await Promise.all(
  people.map(async (person, i) => {
    await sleep(Math.random() * 1000);
    for (let step = 0; performance.now() < end; step++) {
      person.sentAt = performance.now();
      const start = person.sentAt;
      const ack = await emit(person, 'player:move', {
        to: tiles[Math.floor(Math.random() * tiles.length)],
      });
      if (ack.ok) times.moveAck.push(since(start));
      if (step % 5 === 0) {
        const text = `oi ${i}-${step}`;
        chats.set(text, performance.now());
        await emit(person, 'chat:send', { channel: 'OFFICE', text });
      }
      await sleep(700 + Math.random() * 600);
    }
  }),
);
await sleep(500);
for (const person of people) person.socket.disconnect();

const at = (sorted, q) =>
  Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]);
for (const [label, list] of [
  ['entrar', times.join],
  ['resposta ao próprio passo', times.moveAck],
  ['passo visto pelos outros', times.moveSeen],
  ['mensagem vista por todos', times.chatSeen],
]) {
  const sorted = list.sort((a, b) => a - b);
  console.log(
    `${label}: ${sorted.length} medidas, mediana ${at(sorted, 0.5)} ms, 95% até ${at(sorted, 0.95)} ms, pior ${at(sorted, 1)} ms`,
  );
}
const deliveries = times.moveAck.length * (count - 1);
console.log(`passos entregues: ${times.moveSeen.length} de ${deliveries}`);
console.log('recusas:', refused.size ? Object.fromEntries(refused) : 'nenhuma');
process.exit(times.moveSeen.length < deliveries ? 1 : 0);
