import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import type { Ack, ChatMessageDto } from '@vo/shared';
import { toAck } from '../../common/realtime/ack.js';
import type { TypedSocket } from '../../common/realtime/realtime-emitter.service.js';
import { ChatService } from './chat.service.js';

/** `chat:send` no mesmo namespace (porta e path padrão) do gateway do Multiplayer. */
@WebSocketGateway()
export class ChatGateway {
  constructor(private readonly chat: ChatService) {}

  @SubscribeMessage('chat:send')
  send(
    @ConnectedSocket() socket: TypedSocket,
    @MessageBody() payload: unknown,
  ): Promise<Ack<ChatMessageDto>> {
    return toAck(() =>
      this.chat.send(
        { socketId: socket.id, userId: socket.data.user.userId, officeId: socket.data.officeId },
        payload,
      ),
    );
  }
}
