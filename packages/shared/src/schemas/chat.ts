import { z } from 'zod';
import { CHAT_MAX_LENGTH, CHAT_PAGE_SIZE } from '../constants.js';
import { cleanText } from './text.js';

export const CHAT_CHANNELS = ['OFFICE', 'ZONE', 'DM'] as const;
export type ChatChannel = (typeof CHAT_CHANNELS)[number];

export const chatTextSchema = z
  .string()
  .overwrite(cleanText)
  .trim()
  .min(1, 'mensagem vazia')
  .max(CHAT_MAX_LENGTH);

const idSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[\w:-]+$/, 'id inválido');

/** Em `ZONE`, a mensagem vai para a zona onde quem envia está agora. */
export const chatSendInputSchema = z.discriminatedUnion('channel', [
  z.object({ channel: z.literal('OFFICE'), text: chatTextSchema }),
  z.object({ channel: z.literal('ZONE'), text: chatTextSchema }),
  z.object({ channel: z.literal('DM'), toUserId: idSchema, text: chatTextSchema }),
]);
export type ChatSendInput = z.infer<typeof chatSendInputSchema>;

export const chatHistoryQuerySchema = z
  .object({
    channel: z.enum(CHAT_CHANNELS),
    zoneId: idSchema.optional(),
    userId: idSchema.optional(),
    /** Só mensagens anteriores a este instante (ISO 8601). */
    before: z.iso.datetime().optional(),
    limit: z.coerce.number().int().min(1).max(CHAT_PAGE_SIZE).default(CHAT_PAGE_SIZE),
  })
  .superRefine((q, ctx) => {
    if (q.channel === 'ZONE' && !q.zoneId) {
      ctx.addIssue({
        code: 'custom',
        path: ['zoneId'],
        message: 'zoneId é obrigatório no canal ZONE',
      });
    }
    if (q.channel === 'DM' && !q.userId) {
      ctx.addIssue({
        code: 'custom',
        path: ['userId'],
        message: 'userId é obrigatório no canal DM',
      });
    }
  });
export type ChatHistoryQuery = z.infer<typeof chatHistoryQuerySchema>;

export interface ChatMessageDto {
  id: string;
  officeId: string;
  channel: ChatChannel;
  /** Preenchido em `ZONE`. */
  zoneId: string | null;
  /** Preenchido em `DM`. */
  recipientId: string | null;
  senderId: string;
  senderName: string;
  text: string;
  createdAt: string;
}

/** Chave da conversa privada entre dois usuários, independente da ordem. */
export function dmKey(a: string, b: string): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}
