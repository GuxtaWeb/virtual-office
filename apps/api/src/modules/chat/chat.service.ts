import { Injectable } from '@nestjs/common';
import {
  chatSendInputSchema,
  dmKey,
  type ChatChannel,
  type ChatHistoryQuery,
  type ChatMessageDto,
  type ChatSendInput,
} from '@vo/shared';
import { OfficeAccessService } from '../../common/access/office-access.service.js';
import { AppException } from '../../common/errors/app-exception.js';
import { RealtimeEmitter } from '../../common/realtime/realtime-emitter.service.js';
import { parseOrThrow } from '../../common/validation/zod.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { PresenceReader } from '../realtime/presence.reader.js';
import { ChatRateLimiter } from './chat-rate-limiter.js';

/** Quem está enviando, lido do socket. */
export interface ChatSender {
  socketId: string;
  userId: string;
  /** `socket.data.officeId`: preenchido pelo `office:join`. */
  officeId: string | null;
}

/** Só o nome do remetente: nunca o resto do `User` (e-mail, hash). */
const WITH_SENDER = { sender: { select: { displayName: true } } } as const;

interface MessageRow {
  id: string;
  officeId: string;
  channel: ChatChannel;
  zoneId: string | null;
  recipientId: string | null;
  senderId: string;
  text: string;
  createdAt: Date;
  sender: { displayName: string };
}

function toDto(row: MessageRow): ChatMessageDto {
  return {
    id: row.id,
    officeId: row.officeId,
    channel: row.channel,
    zoneId: row.zoneId,
    recipientId: row.recipientId,
    senderId: row.senderId,
    senderName: row.sender.displayName,
    text: row.text,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Chat do escritório: envio (`chat:send`) e histórico (docs/EVENTS.md §13.4 e §13.5). */
@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: OfficeAccessService,
    private readonly presence: PresenceReader,
    private readonly emitter: RealtimeEmitter,
    private readonly limiter: ChatRateLimiter,
  ) {}

  /** Valida, persiste, entrega `chat:message` aos destinatários e devolve a mensagem (ack). */
  async send(from: ChatSender, payload: unknown): Promise<ChatMessageDto> {
    if (!(await this.limiter.consume(from.socketId))) {
      throw new AppException(
        'RATE_LIMITED',
        'Você está enviando mensagens rápido demais. Aguarde um instante.',
      );
    }
    const input = parseOrThrow<ChatSendInput>(chatSendInputSchema, payload);
    const { officeId, userId } = from;
    if (!officeId) throw new AppException('NOT_IN_OFFICE');

    switch (input.channel) {
      case 'OFFICE': {
        const message = await this.save(officeId, userId, {
          channel: 'OFFICE',
          text: input.text,
        });
        this.emitter.toOffice(officeId).emit('chat:message', message);
        return message;
      }
      case 'ZONE': {
        // O mesmo instante para escolher a zona e quem está nela.
        const now = Date.now();
        const zoneId = await this.presence.getCurrentZoneId(officeId, userId, now);
        if (!zoneId) throw new AppException('NOT_IN_ZONE');
        const message = await this.save(officeId, userId, {
          channel: 'ZONE',
          zoneId,
          text: input.text,
        });
        const listeners = await this.presence.listUsersInZone(officeId, zoneId, now);
        this.emitter.toUsers(listeners).emit('chat:message', message);
        return message;
      }
      case 'DM': {
        const recipientId = input.toUserId;
        if ((await this.access.getRole(officeId, recipientId)) === null) {
          throw new AppException('NOT_FOUND', 'Essa pessoa não faz parte deste escritório.');
        }
        const message = await this.save(officeId, userId, {
          channel: 'DM',
          recipientId,
          dmKey: dmKey(userId, recipientId),
          text: input.text,
        });
        this.emitter.toUsers([userId, recipientId]).emit('chat:message', message);
        return message;
      }
    }
  }

  /**
   * Histórico de um canal, mais novas primeiro. Só membro (`NOT_FOUND`); em `ZONE`,
   * exige estar na zona agora ou ser `OWNER`/`ADMIN` (`NOT_IN_ZONE`); em `DM`, a
   * chave inclui quem pede, então ninguém lê a conversa de outros.
   */
  async history(
    officeId: string,
    userId: string,
    query: ChatHistoryQuery,
  ): Promise<ChatMessageDto[]> {
    const role = await this.access.requireRole(officeId, userId);
    const { channel, before, limit } = query;

    if (channel === 'ZONE' && role === 'MEMBER') {
      const current = await this.presence.getCurrentZoneId(officeId, userId);
      if (current !== query.zoneId) throw new AppException('NOT_IN_ZONE');
    }

    const rows = await this.prisma.chatMessage.findMany({
      where: {
        officeId,
        channel,
        ...(channel === 'ZONE' ? { zoneId: query.zoneId! } : {}),
        ...(channel === 'DM' ? { dmKey: dmKey(userId, query.userId!) } : {}),
        ...(before ? { createdAt: { lt: new Date(before) } } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
      include: WITH_SENDER,
    });
    return rows.map(toDto);
  }

  private async save(
    officeId: string,
    senderId: string,
    data: {
      channel: ChatChannel;
      text: string;
      zoneId?: string;
      recipientId?: string;
      dmKey?: string;
    },
  ): Promise<ChatMessageDto> {
    const row = await this.prisma.chatMessage.create({
      data: { officeId, senderId, ...data },
      include: WITH_SENDER,
    });
    return toDto(row);
  }
}
